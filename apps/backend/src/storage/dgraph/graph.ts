import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Graph } from '../../models/graph';
import type { Edge } from '../../models/edge';
import type { NodeRecord } from '../../models/node';
import { query, request } from './client';
import { ensureRelations, predicate, uuidLiteral } from './predicates';
import { readScope, revision, scoped, user } from './access';
import { decode, encode, edgeProperties, facets, facetText, readText, graphFields, nodeFields, selection } from './properties';

const blank = (id: string) => '_:n' + id.replaceAll('-', '');

// Property insertion order is irrelevant when the caller retries a creation.
function creationHash(userId: string, graph: Graph) {
  const serialized = JSON.stringify([userId, graph], (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  return createHash('sha256').update(serialized).digest('hex');
}

export function nodeFieldsFor(n: NodeRecord) {
  return { 'kg.nodeId': n.nodeId, 'kg.label': n.label,
    'kg.kind': n.kind, 'kg.description': n.description, ...encode(n.properties, nodeFields) };
}

export function edgeTarget(e: Edge, uid: string) {
  const key = predicate(e.type);
  return { uid, [key + '|edgeId']: e.edgeId, [key + '|label']: facetText(e.label),
    [key + '|direction']: e.direction, ...facets(key, e.properties) };
}

export function buildRecords(rootUid: string, nodes: NodeRecord[], edges: Edge[], existing = new Map<string, string>()) {
  const records = new Map<string, Record<string, unknown>>();
  for (const n of nodes) {
    records.set(n.nodeId, {
      uid: blank(n.nodeId), 'dgraph.type': 'Node', 'kg.memberOf': { uid: rootUid },
      ...nodeFieldsFor(n),
    });
  }
  for (const e of edges) {
    if (!records.has(e.fromNodeId)) records.set(e.fromNodeId, { uid: existing.get(e.fromNodeId)! });
    const source = records.get(e.fromNodeId)!;
    const key = predicate(e.type);
    const targets = (source[key] ??= []) as object[];
    targets.push(edgeTarget(e, existing.get(e.toNodeId) ?? blank(e.toNodeId)));
  }
  return records;
}

export async function insertGraph(userId: string, graph: Graph) {
  const { graphId, nodes, edges, title, description, properties } = graph;
  const types = [...new Set(edges.map(e => e.type))];
  await ensureRelations(types);
  const hash = creationHash(userId, graph);
  const root = {
    ...revision('_:root'), 'dgraph.type': 'Graph', 'kg.graphId': graphId, 'kg.title': title,
    'kg.description': description, 'kg.creationHash': hash, 'kg.edgeTypes': types,
    ...encode(properties, graphFields),
  };
  const records = buildRecords(root.uid, nodes, edges);
  const owner = user('uid(u)', userId, root.uid, 'owner');
  const result = await request<{queries: {existing: {hash: string}[]}}>('/mutate?commitNow=true', {
    query: `{
      u as var(func: eq(kg.userId, ${uuidLiteral(userId)}))
      existing(func: eq(kg.graphId, ${uuidLiteral(graphId)})) { g as uid hash: kg.creationHash }
    }`,
    mutations: [{ cond: '@if(eq(len(g), 0))', set: [owner, root, ...records.values()] }],
  });
  const previous = result.queries.existing[0];
  if (previous && previous.hash !== hash) throw new Error('Graph ID already in use');
}

export type Row = Omit<NodeRecord, 'properties'> & Record<string, unknown>;
type Root = Pick<Graph, 'title'|'description'> & Record<string, unknown>;
export type Target = {nodeId: string} & Record<string, string>;

export function decodeEdge(fromNodeId: string, type: string, target: Target): Edge {
  const key = predicate(type);
  return { fromNodeId, toNodeId: target.nodeId, type,
    edgeId: target[key + '|edgeId'], label: readText(target[key + '|label']),
    direction: target[key + '|direction'] as Edge['direction'], properties: edgeProperties(key, target) };
}

export function relations(types: string[], includeFacets: boolean) {
  return types.map(type => `${predicate(type)} @filter(uid_in(kg.memberOf, uid(g)))
    ${includeFacets ? '@facets' : ''} { nodeId: kg.nodeId }`).join('\n');
}

const uuid = z.uuid().lowercase();

export async function readNodes(userId: string, graphId: string, ids: string[]) {
  const nodes = new Map<string, NodeRecord & { links: string[] }>();
  const unique = [...new Set(ids)];
  if (!unique.length || !uuid.safeParse(graphId).success || unique.some(id => !uuid.safeParse(id).success))
    return nodes;
  await scoped(userId, graphId, 'read', async ({ types = [] }, read) => {
    const { rows } = await read<{rows: Row[]}>(`
      rows(func: eq(kg.nodeId, ${JSON.stringify(unique)})) @filter(uid_in(kg.memberOf, uid(g))) {
        nodeId: kg.nodeId kind: kg.kind label: kg.label description: kg.description ${selection(nodeFields)}
        ${relations(types, false)}
      }
    `);
    for (const row of rows) {
      const links = types.flatMap(type => (row[predicate(type)] as Target[] ?? []).map(t => t.nodeId));
      nodes.set(row.nodeId, { ...decodeNode(row), links: [...new Set(links)] });
    }
  });
  return nodes;
}

export async function overview(userId: string, graphId: string, offset: number) {
  const pageSize = 30;
  type Page = Pick<Graph, 'title'|'description'> & { nodes?: Pick<Row, 'nodeId'|'kind'|'label'>[] };
  const { pages: [page] } = await query<{ pages: Page[] }>(`{
    ${readScope(userId, graphId)}
    pages(func: uid(g)) {
      title: kg.title description: kg.description
      nodes: ~kg.memberOf(first: ${pageSize + 1}, offset: ${offset}) {
        nodeId: kg.nodeId kind: kg.kind label: kg.label
      }
    }
  }`);
  if (!page) return;
  const { nodes = [], ...metadata } = page;
  return { ...metadata, nodes: nodes.slice(0, pageSize), nextOffset: nodes.length > pageSize ? offset + pageSize : null };
}

export async function readGraph(userId: string, graphId: string): Promise<Graph | undefined> {
  if (!uuid.safeParse(graphId).success) return;
  return scoped(userId, graphId, 'read', async ({ types = [] }, read) => {
    const { graphs } = await read<{graphs: (Root & {members?: Row[]})[]}>(`
      graphs(func: uid(g)) {
        title: kg.title description: kg.description ${selection(graphFields)}
        members: ~kg.memberOf {
          nodeId: kg.nodeId kind: kg.kind label: kg.label
          description: kg.description ${selection(nodeFields)} ${relations(types, true)}
        }
      }
    `);
    const root = graphs[0];
    if (!root) return;
    const rows = root.members ?? [];
    const edges: Edge[] = [];
    const nodes = rows.map(row => {
      for (const type of types) {
        const key = predicate(type);
        for (const target of (row[key] as Target[] ?? [])) {
          edges.push(decodeEdge(row.nodeId, type, target));
        }
      }
      return decodeNode(row);
    });
    return { graphId, title: root.title, description: root.description,
      properties: decode(root, graphFields), nodes, edges };
  });
}

export function decodeNode(row: Row): NodeRecord {
  const { nodeId, label, kind, description } = row;
  return { nodeId, label, kind,
    ...(description !== undefined && { description }), properties: decode(row, nodeFields) };
}

export async function readNode(userId: string, graphId: string, nodeId: string) {
  if (!uuid.safeParse(graphId).success || !uuid.safeParse(nodeId).success) return;
  return scoped(userId, graphId, 'read', async (_, read) => {
    const { rows } = await read<{rows: Row[]}>(`
      rows(func: eq(kg.nodeId, ${uuidLiteral(nodeId)})) @filter(uid_in(kg.memberOf, uid(g))) {
        nodeId: kg.nodeId kind: kg.kind label: kg.label
        description: kg.description ${selection(nodeFields)}
      }`);
    return rows[0] && decodeNode(rows[0]);
  });
}

export async function listGraphs(userId: string) {
  const { users } = await query<{ users: { graphs?: { graphId: string; title: string; description: string }[] }[] }>(`
    query list($user: string) {
      users(func: eq(kg.userId, $user)) {
        graphs: kg.access @facets(eq(role,"owner") OR eq(role,"editor") OR eq(role,"viewer")) {
          graphId: kg.graphId title: kg.title description: kg.description
        }
      }
    }`, { $user: uuid.parse(userId) });
  return users[0]?.graphs ?? [];
}
