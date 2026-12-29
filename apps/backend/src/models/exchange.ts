import { properties, property, type Properties } from './properties';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { edge } from './edge';
import type { Graph } from './graph';
import { RecordErrors } from './records';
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

const localId = z.string().min(1);
const uuid = z.uuid();
const reference = z.union([z.strictObject({ node: localId }), z.strictObject({ edge: localId })]);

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

type Document = z.infer<typeof document>;

// Index all records before visiting any reference, including forward references.
function indexIds(input: Document) {
  const issues: RecordErrors['issues'] = [];
  const nodes = new Map<string, string>();
  const edges = new Map<string, string>();

  function add(map: Map<string, string>, id: string, path: string) {
    if (map.has(id)) issues.push({ path, message: 'Duplicate ID ' + id });
    const target = uuid.safeParse(id).success ? id.toLowerCase() : randomUUID();
    map.set(id, target);
  }

  input.nodes.forEach(({ id }, i) => add(nodes, id, `nodes[${i}].id`));
  input.edges.forEach(({ id, from, to }, i) => {
    if (id !== undefined) add(edges, id, `edges[${i}].id`);
    for (const [field, value] of Object.entries({ from, to })) {
      if (!nodes.has(value)) issues.push({ path: `edges[${i}].${field}`, message: 'Invalid edge endpoint ' + value });
    }
  });
  if (issues.length) throw new RecordErrors(issues);

  function resolve(kind: 'node' | 'edge', id: string, path: string) {
    const target = (kind === 'node' ? nodes : edges).get(id);
    if (!target) throw new RecordErrors([{ path, message: `Unknown ${kind} ID ${id}` }]);
    return target;
  }

  function rewrite(value: Properties[string], path: string): Properties[string] {
    if (Array.isArray(value)) return value.map((v, i) => rewrite(v, `${path}[${i}]`));
    if (value === null || typeof value !== 'object') return value;

    if ('$kgRef' in value && Object.keys(value).length === 1) {
      const ref = reference.safeParse(value.$kgRef);
      if (!ref.success) throw new RecordErrors([{ path, message: 'Expected $kgRef with one node or edge ID' }]);
      return 'node' in ref.data
        ? { $kgRef: { node: resolve('node', ref.data.node, path) } }
        : { $kgRef: { edge: resolve('edge', ref.data.edge, path) } };
    }
    return scan(value, path);
  }

  function scan(data: Properties, path: string): Properties {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, rewrite(value, path + '.' + key)]));
  }
  function scanNode(data: Properties, path: string) {
    const result = scan(data, path);
    // The local skill uses a nonempty parent ID to build its tree.
    if (typeof data.parent === 'string' && data.parent) {
      result.parent = resolve('node', data.parent, path + '.parent');
    }
    return result;
  }

  return { nodes, edges, scan, scanNode };
}

export function fromDocument(graphId: string, input: Document): Graph {
  const { nodes, edges, scan, scanNode } = indexIds(input);
  const { title, description = '', schema, $kgProperties, ...properties } = input.meta;
  return {
    graphId, title, description, properties: scan({ ...properties, ...$kgProperties }, 'meta'),
    nodes: input.nodes.map(({ id, kind, label, desc, $kgProperties, ...properties }, i) => ({
      nodeId: nodes.get(id)!, kind, label, description: desc,
      properties: scanNode({ ...properties, ...$kgProperties }, `nodes[${i}]`),
    })),
    edges: input.edges.map(({ id, from, to, type, label = '', dir, $kgProperties, ...properties }, i) => ({
      edgeId: id === undefined ? randomUUID() : edges.get(id)!,
      fromNodeId: nodes.get(from)!, toNodeId: nodes.get(to)!,
      type: type ?? (edge.shape.type.safeParse(label).data ?? 'related'), label, direction: dir ?? 'none',
      properties: scan({ ...properties, ...$kgProperties }, `edges[${i}]`),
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
