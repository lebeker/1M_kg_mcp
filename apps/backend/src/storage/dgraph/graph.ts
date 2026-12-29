import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Graph } from '../../models/graph';
import type { Edge } from '../../models/edge';
import type { GraphNode, NodeRecord } from '../../models/node';
import { query, request } from './client';
import { predicate } from './predicates';
import { scope, user } from './access';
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

export async function insertGraph(userId: string, graph: Graph) {
  const { graphId, nodes, edges, title, description, properties } = graph;
  const types = [...new Set(edges.map(e => e.type))];
  const hash = creationHash(userId, graph);
  const root = {
    uid: '_:root', 'dgraph.type': 'Graph', 'kg.graphId': graphId, 'kg.title': title,
    'kg.description': description, 'kg.creationHash': hash, 'kg.edgeTypes': types,
    ...encode(properties, graphFields),
  };
  const records = new Map<string, Record<string, unknown>>();
  for (const n of nodes) {
    records.set(n.nodeId, {
      uid: blank(n.nodeId), 'dgraph.type': 'Node', 'kg.memberOf': { uid: root.uid },
      'kg.nodeId': n.nodeId, 'kg.externalId': n.externalId, 'kg.label': n.label,
      'kg.kind': n.kind, 'kg.description': n.description, ...encode(n.properties, nodeFields),
    });
  }
  for (const e of edges) {
    const source = records.get(e.fromNodeId)!;
    const key = predicate(e.type);
    const targets = (source[key] ??= []) as object[];
    targets.push({ uid: blank(e.toNodeId), [key + '|edgeId']: e.edgeId,
      [key + '|label']: facetText(e.label), [key + '|direction']: e.direction, ...facets(key, e.properties) });
  }
  const owner = user('uid(u)', userId, root.uid, 'owner');
  const result = await request<{queries: {existing: {hash: string}[]}}>('/mutate?commitNow=true', {
    query: `{
      u as var(func: eq(kg.userId, "${userId}"))
      existing(func: eq(kg.graphId, "${graphId}")) { g as uid hash: kg.creationHash }
    }`,
    mutations: [{ cond: '@if(eq(len(g), 0))', set: [owner, root, ...records.values()] }],
  });
  const previous = result.queries.existing[0];
  if (previous && previous.hash !== hash) throw new Error('Graph ID already in use');
}

type Row = Omit<NodeRecord, 'properties'> & Record<string, unknown>;
type Root = Pick<Graph, 'title'|'description'> & Record<string, unknown>;
type Target = {nodeId: string} & Record<string, string>;

function relations(types: string[], includeFacets: boolean) {
  return types.map(type => `${predicate(type)} @filter(uid_in(kg.memberOf, uid(g)))
    ${includeFacets ? '@facets' : ''} { nodeId: kg.nodeId }`).join('\n');
}

const uuid = z.uuid().lowercase();

async function edgeTypes(access: string) {
  const { roots } = await query<{roots: {types?: string[]}[]}>(`{
    ${access}
    roots(func: uid(g)) { uid types: kg.edgeTypes }
  }`);
  if (!roots.length) return;
  return roots[0].types ?? [];
}

// Lookup needs the outbound IDs only. Avoid loading the graph's extra properties,
// every edge facet and the node's arbitrary fields into the widget response.
export async function readNode(userId: string, graphId: string, id: string): Promise<GraphNode | undefined> {
  if (!uuid.safeParse(graphId).success || !uuid.safeParse(id).success) return;
  const access = scope(userId, graphId, 'read');
  const types = await edgeTypes(access);
  if (!types) return;
  const { rows } = await query<{rows: Row[]}>(`query lookup($id: string) {
    ${access}
    rows(func: eq(kg.nodeId, $id)) @filter(uid_in(kg.memberOf, uid(g))) {
      nodeId: kg.nodeId kind: kg.kind label: kg.label description: kg.description
      ${relations(types, false)}
    }
  }`, { $id: id });
  const row = rows[0];
  if (!row) return;
  const links = types.flatMap(type => (row[predicate(type)] as Target[] ?? []).map(t => t.nodeId));
  return { graphId, id: row.nodeId, type: row.kind, title: row.label,
    summary: row.description ?? '', links: [...new Set(links)] };
}

export async function readGraph(userId: string, graphId: string): Promise<Graph | undefined> {
  if (!uuid.safeParse(graphId).success) return;
  const access = scope(userId, graphId, 'read');
  const types = await edgeTypes(access);
  if (!types) return;
  const { graphs } = await query<{graphs: (Root & {members?: Row[]})[]}>(`{
    ${access}
    graphs(func: uid(g)) {
      title: kg.title description: kg.description ${selection(graphFields)}
      members: ~kg.memberOf {
        nodeId: kg.nodeId externalId: kg.externalId kind: kg.kind label: kg.label
        description: kg.description ${selection(nodeFields)} ${relations(types, true)}
      }
    }
  }`);
  const root = graphs[0];
  if (!root) return;
  const rows = root.members ?? [];
  const edges: Edge[] = [];
  const nodes = rows.map(row => {
    for (const type of types) {
      const key = predicate(type);
      for (const target of (row[key] as Target[] ?? [])) {
        edges.push({ fromNodeId: row.nodeId, toNodeId: target.nodeId, type,
          edgeId: target[key + '|edgeId'], label: readText(target[key + '|label']),
          direction: target[key + '|direction'] as Edge['direction'], properties: edgeProperties(key, target) });
      }
    }
    const { nodeId, label, kind, description, externalId } = row;
    return { nodeId, label, kind, ...(externalId && { externalId }),
      ...(description !== undefined && { description }), properties: decode(row, nodeFields) };
  });
  return { graphId, title: root.title, description: root.description,
    properties: decode(root, graphFields), nodes, edges };
}

export async function rename(userId: string, graphId: string, nodeId: string, label: string) {
  const result = await request<{queries: {allowed: unknown[]; found: unknown[]}}>('/mutate?commitNow=true', {
    query: `{
      ${scope(userId, graphId, 'edit')}
      allowed(func: uid(g)) { uid }
      found(func: eq(kg.nodeId, "${z.uuid().parse(nodeId)}")) @filter(uid_in(kg.memberOf, uid(g))) { n as uid }
    }`,
    mutations: [{ cond: '@if(eq(len(n), 1))', set: [{ uid: 'uid(n)', 'kg.label': label }] }],
  });
  if (!result.queries.allowed.length) throw new Error('Access denied');
  if (!result.queries.found.length) throw new Error('Node not found');
}
