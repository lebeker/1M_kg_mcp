import { z } from 'zod';
import { edge, Edge } from './edge';
import { node } from './node';

export const records = z.strictObject({ nodes: z.array(node), edges: z.array(edge) });
export type Records = z.infer<typeof records>;
type Link = Pick<Edge, 'edgeId' | 'fromNodeId' | 'toNodeId' | 'type'>;

export class RecordErrors extends Error {
  constructor(readonly issues: { path: string; message: string }[]) {
    super(issues.map(issue => issue.path + ' ' + issue.message).join(', '));
  }
}

export function checkRecords(data: Records, existingIds: Iterable<string> = [], existingEdges: Link[] = []) {
  const ids = new Set(existingIds);
  const triple = (e: Link) => JSON.stringify([e.fromNodeId, e.type, e.toNodeId]);
  const edges = new Set(existingEdges.map(e => e.edgeId));
  const triples = new Set(existingEdges.map(triple));
  const issues: RecordErrors['issues'] = [];
  data.nodes.forEach(({ nodeId }, i) => {
    if (ids.has(nodeId)) issues.push({ path: `nodes[${i}]`, message: 'Duplicate node ID' });
    ids.add(nodeId);
  });
  data.edges.forEach((e, i) => {
    const path = `edges[${i}]`;
    for (const id of [e.fromNodeId, e.toNodeId]) {
      if (!ids.has(id)) issues.push({ path, message: 'Invalid edge endpoint ' + id });
    }
    if (edges.has(e.edgeId)) issues.push({ path, message: 'Duplicate edge ID' });
    if (triples.has(triple(e))) issues.push({ path, message: 'Duplicate source, type and target' });
    edges.add(e.edgeId);
    triples.add(triple(e));
  });
  if (issues.length) throw new RecordErrors(issues);
}
