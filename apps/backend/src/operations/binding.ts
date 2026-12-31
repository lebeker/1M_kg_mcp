import { Injectable } from '@nestjs/common';
import type { User } from '../models/user';
import type { DisplayRequest, Selection, Widget } from '../models/widget';
import { Graphs } from '../storage/dgraph/graphs';
import { SearchIndex } from '../storage/dgraph/search';
import { LookupError, required } from './errors';
import { NodeOperations } from './node';

type Inputs = Widget['inputs'];
type Nodes = Awaited<ReturnType<NodeOperations['getNodes']>>;
type Hit = { graphId: string; id: string; score: number };
type Ranking = { name: string; spec: Inputs[string]; results: Hit[] };

// Single-valued roles with different descriptions compete for the same node.
// A tie supplies no evidence for choosing either role. Identical descriptions
// (including a single and a list view of the same data) can share results.
function separateRoles(groups: Ranking[]) {
  const strongest = new Map<string, { score: number; description?: string }>();
  for (const { spec, results } of groups) {
    if ('graph' in spec || spec.many) continue;
    for (const { graphId, id, score } of results) {
      const key = graphId + id;
      const best = strongest.get(key);
      if (!best || score > best.score) strongest.set(key, { score, description: spec.description });
      else if (score === best.score && spec.description !== best.description) best.description = undefined;
    }
  }
  for (const group of groups) {
    if ('graph' in group.spec || group.spec.many) continue;
    group.results = group.results.filter(hit =>
      strongest.get(hit.graphId + hit.id)?.description === group.spec.description);
  }
}

export class MissingInputs extends LookupError {
  constructor(readonly missingInputs: string[]) {
    super('Missing inputs: ' + missingInputs.join(', '));
  }
}

function selected(inputs: Inputs, nodes: Nodes) {
  return Object.entries(inputs).map(([name, spec]) => {
    if ('graph' in spec) return { name, values: null };
    return { name, values: nodes.filter(n => n.kind === spec.nodeType) };
  });
}

// Prefer a single graph covering more named inputs, then its best evidence per input.
function bestGraph(rankings: Hit[][]) {
  const candidates = new Map<string, { count: number; score: number }>();
  for (const hits of rankings) {
    const seen = new Set<string>();
    for (const { graphId, score } of hits) {
      if (seen.has(graphId)) continue;
      seen.add(graphId);
      const entry = candidates.get(graphId) ?? { count: 0, score: 0 };
      entry.count++;
      entry.score += score;
      candidates.set(graphId, entry);
    }
  }
  return [...candidates].sort(([a,x], [b,y]) =>
    y.count - x.count || y.score - x.score || a.localeCompare(b))[0]?.[0];
}

@Injectable()
export class InputResolver {
  constructor(private readonly lookup: NodeOperations, private readonly graphs: Graphs,
    private readonly search: SearchIndex) {}

  async compatible(caller: User, { graphId, nodeIds }: Selection) {
    if (!graphId) return () => true;
    const nodes = nodeIds ? await this.lookup.getNodes(caller, graphId, nodeIds) : [];
    if (!nodeIds) required(await this.graphs.overview(caller.userId, graphId, 0), 'Graph');
    return ({ inputs }: Pick<Widget, 'inputs'>) => {
      const groups = selected(inputs, nodes);
      return groups.every(g => g.values === null || g.values.length > 0) &&
        (!nodeIds || groups.some(g => g.values !== null));
    };
  }

  async bind(caller: User, inputs: Inputs, request: DisplayRequest) {
    const { graphId, bindings, nodeIds, subject } = request;
    if (bindings && graphId) return this.explicit(caller, inputs, graphId, bindings);
    if (graphId && !subject) {
      const nodes = nodeIds ? await this.lookup.getNodes(caller, graphId, nodeIds) : [];
      return this.props(caller, inputs, graphId, selected(inputs, nodes));
    }

    // A fragment score belongs to the relationship as a whole. For typed
    // inputs use M5's node ranking, which scores each endpoint's own passages.
    const cache = new Map<string, Hit[]>();
    const rank = async (query: string, kind?: string) => {
      const key = JSON.stringify([kind, query]);
      const cached = cache.get(key);
      if (cached) return cached;
      const { results } = await this.search.search(caller.userId, {
        query, graphId, offset: 0, pageSize: 50, ...(kind && { kind, category: 'node' }),
      });
      const hits = results.filter(hit => !kind || hit.category === 'node');
      cache.set(key, hits);
      return hits;
    };

    const groups: Ranking[] = [];
    for (const [name, spec] of Object.entries(inputs)) {
      const kind = 'nodeType' in spec ? spec.nodeType : undefined;
      const description = spec.description.slice(0, 512);
      // A graph may contain subject and description evidence in different
      // records. For nodes, contextualize the role and require a subject hit
      // on that same record, even when the description alone is a strong match.
      const query = subject && kind ? subject + ' ' + description : description;
      let results = await rank(query, kind);
      if (subject) {
        const key = (h: Hit) => kind ? h.graphId + h.id : h.graphId;
        const relevant = new Set((await rank(subject, kind)).map(key));
        results = results.filter(hit => relevant.has(key(hit)));
      }
      groups.push({ name, spec, results });
    }
    separateRoles(groups);
    const scope = graphId ?? bestGraph(groups.map(g => g.results));
    if (!scope) throw new MissingInputs(Object.keys(inputs));

    const ranked = groups.map(({ name, spec, results }) => ({
      name, spec, hits: results.filter(hit => hit.graphId === scope),
    }));
    const missing = ranked.filter(g => !g.hits.length).map(g => g.name);
    if (missing.length) throw new MissingInputs(missing);

    const ids = new Set(ranked.flatMap(g => 'graph' in g.spec ? [] : g.hits.map(h => h.id)));
    const nodes = ids.size ? await this.lookup.getNodes(caller, scope, [...ids]) : [];
    const byId = new Map(nodes.map(n => [n.id, n]));
    return this.props(caller, inputs, scope, ranked.map(({ name, spec, hits }) => ({
      name, values: 'graph' in spec ? null : hits.map(h => byId.get(h.id)!).filter(n => n.kind === spec.nodeType),
    })));
  }

  private async props(caller: User, inputs: Inputs, graphId: string, groups: ReturnType<typeof selected>) {
    const missing = groups.filter(g => g.values?.length === 0).map(g => g.name);
    if (missing.length) throw new MissingInputs(missing);
    const graph = groups.some(g => g.values === null)
      ? required(await this.graphs.find(caller.userId, graphId), 'Graph') : undefined;
    return Object.fromEntries(groups.map(({ name, values }) => {
      const spec = inputs[name];
      return [name, values && 'many' in spec ? (spec.many ? values : values[0]) : graph];
    }));
  }

  private async explicit(caller: User, inputs: Inputs, graphId: string, bindings: NonNullable<DisplayRequest['bindings']>) {
    if (Object.keys(bindings).some(key => !Object.hasOwn(inputs, key)))
      throw new LookupError('Input names do not match');
    const groups = Object.entries(inputs).map(([name, spec]) => {
      if (!Object.hasOwn(bindings, name)) return { name, spec, ids: [] };
      const value = bindings[name];
      if ('graph' in spec || Array.isArray(value) !== spec.many)
        throw new LookupError('Invalid binding for ' + name);
      return { name, spec, ids: Array.isArray(value) ? value : [value] };
    });
    const ids = groups.flatMap(group => group.ids);
    const nodes = ids.length ? await this.lookup.getNodes(caller, graphId, ids) : [];
    let offset = 0;
    return this.props(caller, inputs, graphId, groups.map(({ name, spec, ids }) => {
      if ('graph' in spec) return { name, values: null };
      const values = nodes.slice(offset, offset + ids.length);
      offset += ids.length;
      if (values.some(node => node.type !== spec.nodeType))
        throw new LookupError('Wrong node type for ' + name);
      return { name, values };
    }));
  }
}
