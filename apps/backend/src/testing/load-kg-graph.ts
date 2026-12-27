import { z } from 'zod';
import { edge, Graph, GraphNode, identifier } from '../models/graph';

const document = z.object({
  meta: z.object({ schema: z.literal('kg/1'), title: identifier }),
  nodes: z.array(z.object({
    id: identifier, label: identifier, kind: identifier, desc: z.string().default(''),
  })),
  edges: z.array(edge),
});

export function loadKgGraph(graphId: string, source: unknown): Graph {
  const { meta, nodes, edges } = document.parse(source);
  const records = new Map<string, GraphNode>();
  for (const { id, kind, label, desc } of nodes) {
    if (records.has(id)) throw new Error('Duplicate node ' + id);
    records.set(id, { graphId, id, type: kind, title: label, summary: desc, links: [] });
  }
  for (const { from, to, dir } of edges) {
    const a = records.get(from);
    const b = records.get(to);
    if (!a || !b) throw new Error('Unknown edge endpoint: ' + from + ' / ' + to);
    if (dir !== 'out') a.links.push(to);
    if (dir !== 'in') b.links.push(from);
  }
  return { graphId, title: meta.title, nodes: [...records.values()], edges };
}
