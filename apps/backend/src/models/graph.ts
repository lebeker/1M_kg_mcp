import { z } from 'zod';
import { node, properties } from './node';
import { edge } from './edge';

export const graphDetails = z.strictObject({
  graphId: z.uuid().lowercase(),
  title: z.string().min(1),
  description: z.string(),
  properties,
});
export type GraphDetails = z.infer<typeof graphDetails>;

const graph = graphDetails.extend({
  nodes: z.array(node),
  edges: z.array(edge),
});
export type Graph = z.infer<typeof graph>;

export function validateGraph(input: Graph) {
  const data = graph.parse(input);
  const endpoints = new Set(data.nodes.map(n => n.nodeId));
  const ids = new Set(endpoints);
  if (ids.size !== data.nodes.length) throw new Error('Duplicate node ID');
  for (const { externalId } of data.nodes) {
    if (!externalId) continue;
    if (ids.has(externalId)) throw new Error('Ambiguous external ID');
    ids.add(externalId);
  }
  const edges = new Set<string>();
  const triples = new Set<string>();
  for (const { edgeId, fromNodeId, toNodeId, type } of data.edges) {
    if (!endpoints.has(fromNodeId) || !endpoints.has(toNodeId)) throw new Error('Invalid edge endpoint');
    if (edges.has(edgeId)) throw new Error('Duplicate edge ID');
    const key = JSON.stringify([fromNodeId, type, toNodeId]);
    if (triples.has(key)) throw new Error('Duplicate source, type and target');
    triples.add(key);
    edges.add(edgeId);
  }
  return data;
}
