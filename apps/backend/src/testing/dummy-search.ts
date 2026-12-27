import { Injectable } from '@nestjs/common';
import { Storage } from '../storage/storage';
import { SearchProvider, SearchQuery, SearchResults } from '../operations/search';
import type { Graph, GraphNode } from '../models/graph';

// Test double only. The fixture vocabulary simulates matches for transport tests.
// Do not add domain rules here. Evaluate semantic quality on a real provider.
@Injectable()
export class DummySearch extends SearchProvider {
  constructor(private readonly store: Storage) { super(); }

  async search({ graphIds, query, nodeType, purpose }: SearchQuery): Promise<SearchResults> {
    const graphs = await Promise.all(graphIds.map(id => this.store.findGraph(id)));
    const hits = search(graphs.filter(g => g !== undefined), query, nodeType);
    if (purpose === 'discovery') return hits;
    return {
      graphs: hits.graphs.filter(hit => fits(query, hit)),
      nodes: hits.nodes.filter(hit => fits(query, hit)),
      fragments: [],
    };
  }
}

const aliases = new Map<string, string>();
for (const group of [
  'age ageing aging aged ages senescence senescent longevity lifespan lifetime',
  'cell cells cellular', 'divide division divisions replicative replication',
  'yeast yeasts saccharomyces', 'temperature temperatures thermal heat heating',
  'ferment fermentation fermenting', 'change changes changing',
  'component components parts', 'biology biological', 'materials material',
]) {
  const words = group.split(' ');
  for (const word of words) aliases.set(word, words[0]);
}

const ignored = new Set([
  'a', 'an', 'the', 'in', 'of', 'for', 'on', 'at', 'to', 'as', 'by', 'and', 'or', 'with',
  'how', 'what', 'do', 'we', 'have', 'is', 'are', 'they', 'their', 'over', 'after',
  'about', 'show', 'find', 'me', 'papers', 'studies', 'publications', 'research',
]);

function terms(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter(w => !ignored.has(w)).map(w => aliases.get(w) ?? w));
}

interface Evidence {
  nodeId?: string;
  field: 'title' | 'summary' | 'graph' | 'edge';
  term: string;
  weight: number;
}

function rank<T>(items: T[], evidence: (item: T) => Evidence[]) {
  return items.map(item => {
    const matches = evidence(item);
    const weights = new Map<string, number>();
    for (const { term, weight } of matches)
      weights.set(term, Math.max(weight, weights.get(term) ?? 0));
    const score = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
    return { item, score, evidence: matches };
  }).filter(hit => hit.score > 0).sort((a, b) => b.score - a.score);
}

// Discovery keeps partial matches. Binding needs at least half the subject terms.
function fits(description: string, hit: { evidence: Evidence[] }) {
  return new Set(hit.evidence.map(e => e.term)).size * 2 >= terms(description).size;
}

function search(graphs: Graph[], query: string, nodeType?: string) {
  const wanted = terms(query);
  function match(text: string, field: Evidence['field'], weight: number, nodeId?: string) {
    return [...terms(text)].filter(term => wanted.has(term))
      .map(term => ({ field, term, weight, nodeId }));
  }
  const candidates: GraphNode[] = [];
  const fragments: { graphId: string; edge: Graph['edges'][number]; nodes: GraphNode[] }[] = [];
  const direct = new Map<GraphNode, Evidence[]>();
  const context = new Map<GraphNode, Evidence[]>();
  const eligible = (node: GraphNode) => !nodeType || node.type === nodeType;
  const scoped = graphs.filter(g => !nodeType || g.nodes.some(eligible));
  for (const graph of scoped) {
    const byId = new Map(graph.nodes.map(node => [node.id, node]));
    for (const node of graph.nodes) {
      if (eligible(node)) candidates.push(node);
      direct.set(node, [
        ...match(node.title, 'title', 3, node.id),
        ...match(node.summary, 'summary', 2, node.id),
      ]);
      context.set(node, []);
    }
    for (const edge of graph.edges) {
      const from = byId.get(edge.from)!;
      const to = byId.get(edge.to)!;
      const nodes = [from, to];
      if (!nodes.some(eligible)) continue;
      fragments.push({ graphId: graph.graphId, edge, nodes });
      // Either endpoint can explain the other, regardless of traversal direction.
      for (const [node, other] of [[from, to], [to, from]]) {
        if (eligible(node))
          context.get(node)!.push(...direct.get(other)!.map(e => ({ ...e, weight: 1 })));
      }
    }
  }

  return {
    graphs: rank(scoped, g => [
      ...match(g.title, 'graph', 3),
      ...g.nodes.filter(eligible).flatMap(n => [
        ...direct.get(n)!, ...(nodeType ? context.get(n)! : []),
      ]),
    ]).map(({ item: { graphId, title }, ...hit }) => ({ graphId, title, ...hit })),
    fragments: rank(fragments, f => [
      ...f.nodes.flatMap(n => direct.get(n)!), ...match(f.edge.label ?? '', 'edge', 2),
    ]).map(({ item, ...hit }) => ({ ...item, ...hit })),
    nodes: rank(candidates, n => [...direct.get(n)!, ...context.get(n)!])
      .map(({ item, ...hit }) => ({ node: item, ...hit })),
  };
}
