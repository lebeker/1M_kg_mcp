import { properties, property } from './properties';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { edge } from './edge';
import type { Graph } from './graph';
import { localId } from './local-id';
import { node } from './node';

// Native property bags can contain names that are structural in flat kg/1.
const extras = properties.optional();
function flatten(properties: Graph['properties'], fields: string[]) {
  const entries = Object.entries(properties);
  const reserved = new Set([...fields, '$kgProperties']);
  const collisions = entries.filter(([key]) => reserved.has(key));
  const flat = Object.fromEntries(entries.filter(([key]) => !reserved.has(key)));
  if (collisions.length) flat.$kgProperties = Object.fromEntries(collisions);
  return flat;
}

export const document = z.strictObject({
  meta: z.object({
    $kgProperties: extras, schema: z.literal('kg/1'), title: z.string().min(1), description: z.string().optional(),
  }).catchall(property),
  nodes: z.array(z.object({
    $kgProperties: extras, id: localId, kind: node.shape.kind, label: node.shape.label, desc: z.string().optional(),
  }).catchall(property)),
  edges: z.array(z.object({
    $kgProperties: extras, id: localId.optional(), from: localId, to: localId,
    type: edge.shape.type.optional(), label: z.string().optional(), dir: edge.shape.direction.optional(),
  }).catchall(property)),
});

export function fromDocument(graphId: string, input: z.infer<typeof document>): Graph {
  const { title, description = '', schema, $kgProperties, ...properties } = input.meta;
  return {
    graphId, title, description, properties: { ...properties, ...$kgProperties },
    nodes: input.nodes.map(({ id, kind, label, desc, $kgProperties, ...properties }) => ({
      nodeId: id, kind, label, description: desc, properties: { ...properties, ...$kgProperties },
    })),
    edges: input.edges.map(({ id, from, to, type, label = '', dir, $kgProperties, ...properties }) => ({
      edgeId: id ?? randomUUID(), fromNodeId: from, toNodeId: to,
      type: type ?? (edge.shape.type.safeParse(label).data ?? 'related'), label, direction: dir ?? 'none',
      properties: { ...properties, ...$kgProperties },
    })),
  };
}

export function toDocument(graph: Graph) {
  return {
    meta: { ...flatten(graph.properties, ['schema', 'title', 'description']), schema: 'kg/1', title: graph.title,
      ...(graph.description && { description: graph.description }) },
    nodes: graph.nodes.map(({ nodeId, label, kind, description, properties }) => ({
      ...flatten(properties, ['id', 'label', 'kind', 'desc']), id: nodeId, label, kind, ...(description !== undefined && { desc: description }),
    })),
    edges: graph.edges.map(({ edgeId, fromNodeId, toNodeId, type, label, direction, properties }) => ({
      ...flatten(properties, ['id', 'from', 'to', 'type', 'label', 'dir']),
      id: edgeId, from: fromNodeId, to: toNodeId, type, label,
      ...(direction !== 'none' && { dir: direction }),
    })),
  };
}
