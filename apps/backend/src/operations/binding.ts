import { Injectable } from '@nestjs/common';
import type { User } from '../models/user';
import type { DisplayRequest, Selection, Widget } from '../models/widget';
import { Graphs } from '../storage/dgraph/graphs';
import { SearchIndex } from '../storage/dgraph/search';
import { LookupError, required } from './errors';
import { NodeOperations } from './node';

type Inputs = Widget['inputs'];
type Nodes = Awaited<ReturnType<NodeOperations['getNodes']>>;
type Hit = Awaited<ReturnType<SearchIndex['search']>>['results'][number];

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

    const groups = [];
    for (const [name, spec] of Object.entries(inputs)) {
      const { results } = await this.search.search(caller.userId, {
        query: subject ?? spec.description.slice(0, 512), graphId, offset: 0, pageSize: 50,
        ...('nodeType' in spec && { kind: spec.nodeType }),
      });
      groups.push({ name, spec, results });
    }
    const scope = graphId ?? bestGraph(groups.map(g => g.results));
    if (!scope) throw new MissingInputs(Object.keys(inputs));

    // A fragment can outrank a node. Hydrate both endpoints, then enforce kind
    // against current records, preserving the first occurrence of each ID.
    const ranked = groups.map(({ name, spec, results }) => {
      if ('graph' in spec) return { name, ids: null };
      const ids = new Set<string>();
      for (const hit of results) {
        if (hit.graphId !== scope) continue;
        if ('nodeId' in hit.evidence) ids.add(hit.evidence.nodeId);
        if ('targetId' in hit.evidence && typeof hit.evidence.targetId === 'string') ids.add(hit.evidence.targetId);
      }
      return { name, ids: [...ids] };
    });
    const ids = [...new Set(ranked.flatMap(g => g.ids ?? []))];
    const nodes = ids.length ? await this.lookup.getNodes(caller, scope, ids) : [];
    const byId = new Map(nodes.map(n => [n.id, n]));
    return this.props(caller, inputs, scope, ranked.map(({ name, ids }) => {
      const spec = inputs[name];
      return { name, values: ids && 'nodeType' in spec
        ? ids.map(id => byId.get(id)!).filter(n => n.kind === spec.nodeType) : null };
    }));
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
