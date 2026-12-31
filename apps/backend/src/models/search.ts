import { z } from 'zod';
import type { Graph } from './graph';

export const searchRequest = z.strictObject({
  query: z.string().trim().min(1).max(512),
  graphId: z.uuid().lowercase().optional(),
  category: z.enum(['graph', 'node', 'fragment']).optional(),
  kind: z.string().min(1).optional(),
  offset: z.int().nonnegative().max(2147483647).default(0),
  pageSize: z.int().positive().max(50).default(10),
});
export type SearchRequest = z.infer<typeof searchRequest>;

type NodeText = Pick<Graph['nodes'][number], 'nodeId'|'kind'|'label'|'description'>;
type Link = Pick<Graph['edges'][number], 'edgeId'|'type'|'direction'|'label'>;

export function graphDocument(g: Pick<Graph, 'graphId'|'title'|'description'>) {
  return { category: 'graph', id: g.graphId, kinds: [],
    evidence: { title: g.title, excerpt: g.description.slice(0, 600) } };
}

export function nodeDocument(n: NodeText) {
  return { category: 'node', id: n.nodeId, kinds: [n.kind],
    evidence: { title: n.label, excerpt: n.description?.slice(0, 600) ?? '', nodeId: n.nodeId } };
}

export function fragmentDocument(edge: Link, from: NodeText, to: NodeText) {
  return { category: 'fragment', id: edge.edgeId, kinds: [...new Set([from.kind, to.kind])],
    evidence: { title: [from.label, edge.label || edge.type, to.label].join(' · '),
      excerpt: [from.description?.slice(0, 300), to.description?.slice(0, 300)].filter(Boolean).join(' — '),
      nodeId: from.nodeId, targetId: to.nodeId, relation: edge.type, direction: edge.direction } };
}
