import type { Graph } from '../../models/graph';
import type { Edge } from '../../models/edge';
import type { NodeRecord } from '../../models/node';
import { query, request } from './client';
import { predicate } from './predicates';

const blank = (id: string) => '_:n' + id.replaceAll('-', '');

export async function insertGraph(graph: Graph, creationHash: string) {
  const { graphId, nodes, edges, ...metadata } = graph;
  const types = [...new Set(edges.map(e => e.type))];
  const root = {
    uid: '_:root', 'kg.graphId': graphId, 'kg.metadata': JSON.stringify({ metadata, creationHash }),
    'kg.types': JSON.stringify(types),
  };
  const records = new Map<string, Record<string, unknown>>();
  for (const n of nodes) {
    records.set(n.nodeId, {
      uid: blank(n.nodeId), 'kg.memberOf': { uid: root.uid }, 'kg.nodeId': n.nodeId,
      'kg.externalId': n.externalId, 'kg.label': n.label, 'kg.kind': n.kind,
      'kg.description': n.description, 'kg.properties': JSON.stringify(n.properties),
    });
  }
  for (const { fromNodeId, toNodeId, type, ...attributes } of edges) {
    const source = records.get(fromNodeId)!;
    const key = predicate(type);
    const targets = (source[key] ??= []) as object[];
    targets.push({ uid: blank(toNodeId), [key + '|attributes']: JSON.stringify(attributes) });
  }
  // graphId is a validated UUID. The indexed upsert also guards ambiguous network retries.
  await request('/mutate?commitNow=true', {
    query: '{ existing as var(func: eq(kg.graphId, "' + graphId + '")) }',
    mutations: [{ cond: '@if(eq(len(existing), 0))', set: [root, ...records.values()] }],
  });
}

export async function rootInfo(graphId: string) {
  const { roots } = await query<{ roots: {metadata: string; types: string}[] }>(
    'query root($g: string) { roots(func: eq(kg.graphId, $g)) { metadata: kg.metadata types: kg.types } }',
    { $g: graphId });
  if (!roots.length) return;
  return {
    ...JSON.parse(roots[0].metadata) as {
      metadata: Pick<Graph, 'title' | 'description' | 'properties'>;
      creationHash: string;
    },
    types: JSON.parse(roots[0].types) as string[],
  };
}

type Row = Omit<NodeRecord, 'properties'> & {properties: string} & Record<string, unknown>;
type Target = {nodeId: string} & Record<string, string>;

export async function readGraph(graphId: string, id?: string): Promise<Graph> {
  const root = await rootInfo(graphId);
  if (!root) throw new Error('Missing Dgraph root for active graph');
  const relations = root.types.map(type =>
    predicate(type) + ' @filter(uid_in(kg.memberOf, uid(g))) @facets(attributes) { nodeId: kg.nodeId }');
  const single = id !== undefined;
  const result = await query<{ rows: Row[] }>(`
    query read($g: string${single ? ', $id: string' : ''}) {
      g as var(func: eq(kg.graphId, $g))
      rows(func: ${single ? 'eq(kg.nodeId, $id)' : 'uid(g)'}) ${single ? '@filter(uid_in(kg.memberOf, uid(g)))' : ''} {
        ${single ? '' : 'members: ~kg.memberOf {'}
        nodeId: kg.nodeId externalId: kg.externalId kind: kg.kind label: kg.label
        description: kg.description properties: kg.properties
        ${relations.join('\n')}
        ${single ? '' : '}'}
      }
    }`, single ? { $g: graphId, $id: id } : { $g: graphId });
  const rows = single ? result.rows : (result.rows[0]?.members as Row[] ?? []);
  const edges: Edge[] = [];
  const nodes = rows.map(row => {
    for (const type of root.types) {
      const key = predicate(type);
      for (const target of (row[key] as Target[] ?? [])) {
        edges.push({ fromNodeId: row.nodeId, toNodeId: target.nodeId, type,
          ...JSON.parse(target[key + '|attributes']) });
      }
      delete row[key];
    }
    return { ...row, properties: JSON.parse(row.properties) };
  });
  return { graphId, ...root.metadata, nodes, edges };
}

export async function rename(graphId: string, nodeId: string, label: string) {
  const result = await request<{queries: {found: unknown[]}}>('/mutate?commitNow=true', {
    query: `{
      g as var(func: eq(kg.graphId, "${graphId}"))
      found(func: eq(kg.nodeId, "${nodeId}")) @filter(uid_in(kg.memberOf, uid(g))) { n as uid }
    }`,
    mutations: [{ cond: '@if(eq(len(n), 1))', set: [{ uid: 'uid(n)', 'kg.label': label }] }],
  });
  if (!result.queries.found.length) throw new Error('Node not found');
}
