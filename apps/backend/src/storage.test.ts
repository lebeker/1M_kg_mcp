import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start } from './main';
import { localCaller } from './config';
import { lookup } from './client';
import { Storage } from './storage/storage';
import { Postgres } from './storage/postgres/client';
import { query, request } from './storage/dgraph/client';
import type { Graph } from './models/graph';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { yeast, biology, T1, P1 } from './testing/fixtures/graphs';

const widget = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));
const owner = localCaller.userId;
const viewer = randomUUID(), editor = randomUUID();
const graph: Graph = {
  ...yeast, properties: { ...yeast.properties, schema: 'kg/1', app: 'viewer' },
  nodes: yeast.nodes.filter(n => n.nodeId === T1 || n.nodeId === P1).map(n => n.nodeId === T1
    ? { ...n, properties: { ...n.properties, level: 2, size: 4, link: 'https://example.com', verified: false } }
    : n),
  edges: [...yeast.edges, { ...yeast.edges[0], edgeId: randomUUID(), type: 'related to / η',
    direction: 'both', label: 'other', properties: { detail: { tags: ['a', 'b'] } } }],
};
function ordered(g: Graph) {
  return { ...g, nodes: [...g.nodes].sort((a,b) => a.nodeId.localeCompare(b.nodeId)),
    edges: [...g.edges].sort((a,b) => a.edgeId.localeCompare(b.edgeId)) };
}

test('empty stack, persistent graph, roles, widget, interrupted creation and full restart', async t => {
  const project = process.env.KG_TEST_PROJECT!;
  const first = await start(false, 0);
  let closed = false;
  t.after(async () => { if (!closed) await first.close(); });
  const sql = first.get(Postgres);
  assert.equal((await sql.query('SELECT * FROM widgets')).rowCount, 0);
  assert.deepEqual((await sql.query(
    "SELECT to_regclass('graphs') AS graphs, to_regclass('graph_members') AS memberships"
  )).rows, [{ graphs: null, memberships: null }]);
  assert.deepEqual(await query('{ roots(func: has(kg.graphId)) { uid } }'), { roots: [] });
  assert.equal((await sql.query("SELECT '[1,2]'::vector <-> '[4,6]'::vector AS d")).rows[0].d, 5);
  const store = first.get(Storage);
  await store.registerUser(viewer);
  await store.registerUser(editor);
  await store.createGraph(owner, graph);
  await store.grant(owner, { userId: viewer, graphId: biology, role: 'viewer' });
  await store.grant(owner, { userId: editor, graphId: biology, role: 'editor' });
  const widgetId = await store.createWidget(owner, widget);
  const interrupted = { ...graph, graphId: randomUUID(), nodes: [], edges: [] };
  const send = globalThis.fetch;
  const lostResponse = t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    const response = await send(...args);
    await response.text();
    throw Error('interrupted');
  });
  await assert.rejects(store.createGraph(owner, interrupted), /interrupted/);
  lostResponse.mock.restore();
  await store.createGraph(owner, interrupted);
  assert.deepEqual(await store.findGraph(owner, interrupted.graphId), interrupted);
  const raw = await query(`query check($u: string, $g: string) {
    users(func: eq(kg.userId, $u)) {
      dgraph.type
      kg.access @filter(eq(kg.graphId, $g)) @facets(role) {
        dgraph.type kg.title kg.schema
        contents: ~kg.memberOf @filter(eq(kg.level, 2)) { dgraph.type kg.level kg.link kg.size }
      }
    }
    misplaced(func: type(Node)) @filter(has(kg.title) OR has(kg.graphId)) { uid }
    roots(func: type(Graph)) { count(uid) }
  }`, { $u: owner, $g: biology });
  assert.deepEqual(raw, {
    users: [{ 'dgraph.type': ['User'], 'kg.access': [{
      'dgraph.type': ['Graph'], 'kg.title': graph.title, 'kg.schema': 'kg/1', 'kg.access|role': 'owner',
      contents: [{ 'dgraph.type': ['Node'], 'kg.level': 2, 'kg.link': 'https://example.com', 'kg.size': 4 }],
    }] }],
    misplaced: [], roots: [{ count: 2 }],
  });
  await first.close();
  closed = true;

  const compose = (...args: string[]) => execFileSync('docker', ['compose', '-p', project, ...args], {
    encoding: 'utf8', env: { ...process.env, KG_PG_PORT: '0', KG_DGRAPH_PORT: '0' },
  });
  compose('down', '--timeout', '5');
  compose('up', '-d', '--wait');
  process.env.KG_PG_PORT = compose('port', 'postgres', '5432').trim().split(':').at(-1)!;
  process.env.KG_DGRAPH_PORT = compose('port', 'alpha', '8080').trim().split(':').at(-1)!;
  const app = await start(false, 0);
  t.after(() => app.close());
  const restored = app.get(Storage);
  assert.deepEqual(await restored.findGraph(owner, interrupted.graphId), interrupted);
  assert.deepEqual(ordered((await restored.findGraph(owner, biology))!), ordered(graph));
  assert.equal(await restored.role(owner, biology), 'owner');
  assert.equal(await restored.role(viewer, biology), 'viewer');
  assert.equal(await restored.role(editor, biology), 'editor');
  assert.deepEqual(await restored.findWidget(owner, widgetId), { ...widget, widgetId });
  assert.equal(await restored.findWidget(editor, widgetId), undefined);
  const base = await app.getUrl();
  const record = await lookup(base, biology, T1);
  assert.deepEqual(record, await (await fetch(base + '/api/graphs/' + biology + '/nodes/' + T1)).json());
  const client = new Client({ name: 'restart-test', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
    const shown = CallToolResultSchema.parse(await client.callTool({ name: 'displayWidget',
      arguments: { widgetId, graphId: biology, bindings: { papers: [P1] } } }));
    assert.deepEqual(shown.structuredContent?.props, { papers: [(await lookup(base, biology, P1))?.node] });
  } finally { await client.close(); }
});

test('roles, graph boundaries, retries, invalid edges and native facet collision', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  await store.registerUser(viewer);
  await store.registerUser(editor);
  await store.createGraph(owner, graph);
  await store.grant(owner, { userId: viewer, graphId: biology, role: 'viewer' });
  await store.grant(owner, { userId: editor, graphId: biology, role: 'editor' });
  await assert.rejects(store.createGraph(viewer, graph), /in use/);
  await assert.rejects(store.createGraph(owner, { ...graph, title: 'changed' }), /in use/);
  assert.equal((await store.findNode(viewer, biology, T1))?.nodeId, T1);
  const topic = graph.nodes.find(n => n.nodeId === T1)!;
  const stranger = randomUUID();
  await assert.rejects(store.grant(owner, { graphId: biology, userId: stranger, role: 'viewer' }), /Unknown user/);
  await assert.rejects(store.createGraph(stranger, { ...graph, graphId: randomUUID() }), /Unknown user/);
  assert.equal((await app.get(Postgres).query('SELECT 1 FROM users WHERE user_id=$1', [stranger])).rowCount, 0);
  assert.equal(await store.findGraph(stranger, biology), undefined);
  await assert.rejects(store.updateNode(stranger, biology, { ...topic, label: 'bad' }), /denied/);
  await assert.rejects(store.grant(owner, { graphId: biology, userId: viewer, role: 'owner' }), /denied/);
  await assert.rejects(store.updateNode(viewer, biology, { ...topic, label: 'bad' }), /denied/);
  await assert.rejects(store.grant(editor, { graphId: biology, userId: viewer, role: 'editor' }), /denied/);
  await assert.rejects(store.grant(owner, { graphId: biology, userId: owner, role: 'viewer' }), /demote/);
  await store.updateNode(editor, biology, { ...topic, label: 'changed' });
  assert.equal((await store.findNode(viewer, biology, T1))?.label, 'changed');
  await store.grant(owner, { userId: editor, graphId: biology, role: 'viewer' });
  assert.equal(await store.role(editor, biology), 'viewer');
  await assert.rejects(store.updateNode(editor, biology, { ...topic, label: 'bad' }), /denied/);
  assert.equal((await store.findNode(owner, biology, T1))?.label, 'changed');
  const other = { ...graph, graphId: randomUUID(), nodes: [], edges: [] };
  const offline = t.mock.method(globalThis, 'fetch', async () => { throw Error('offline'); });
  await assert.rejects(store.createGraph(owner, other), /offline/);
  offline.mock.restore();
  assert.equal(await store.findGraph(owner, other.graphId), undefined);
  await store.createGraph(owner, other);
  assert.deepEqual(await store.findGraph(owner, other.graphId), other);
  assert.equal(await store.findNode(owner, other.graphId, T1), undefined);
  await assert.rejects(store.updateNode(owner, other.graphId, { ...topic, label: 'bad' }), /not found/);
  const edge = graph.edges[0];
  const repeated = { ...graph, graphId: randomUUID(), nodes: graph.nodes.map(n => ({...n, label: 'separate'})) };
  await store.createGraph(owner, repeated);
  assert.equal((await store.findNode(owner, repeated.graphId, T1))?.label, 'separate');
  assert.equal(await store.findNode(viewer, repeated.graphId, T1), undefined);
  assert.equal((await store.findNode(viewer, biology, T1))?.label, 'changed');
  await assert.rejects(store.createGraph(owner, { ...other, edges: [edge] }), /endpoint/);
  await assert.rejects(store.createGraph(owner, { ...graph, graphId: randomUUID(),
    edges: [edge, { ...edge, edgeId: randomUUID() }] }), /Duplicate source/);
  await request('/mutate?commitNow=true', { set: [{ uid: '_:x', probe: [
    { uid: '_:y', 'probe|name': 'A' }, { uid: '_:y', 'probe|name': 'B' },
  ] }] });
  const result = await query<{rows: {probe: unknown[]}[]}>('{rows(func: has(probe)){probe @facets {uid}}}');
  assert.equal(result.rows[0].probe.length, 1);
});

test('facet text, nested properties and distinct edge types survive graph reads and retries', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  const props = { code: '0001', date: '2020-12-01', escaped: '~2020', 'x.y': false,
    count: 0, 'η': null, details: { values: [1, 'a'] } };
  const data = { ...graph, graphId: randomUUID(), edges: graph.edges.map(e =>
    ({ ...e, label: '2024-01-02', properties: props })) };
  await store.createGraph(owner, data);
  await store.createGraph(owner, { ...data, edges: data.edges.map(e =>
    ({ ...e, properties: Object.fromEntries(Object.entries(props).reverse()) })) });
  assert.deepEqual(ordered((await store.findGraph(owner, data.graphId))!), ordered(data));
  assert.deepEqual((await store.findNodes(owner, data.graphId, [T1])).get(T1)?.links, [P1]);
});

test('concurrent creates preserve a single user root and one owner per graph', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  const creator = randomUUID();
  await store.registerUser(creator);
  const graphs = Array.from({ length: 4 }, () => ({ ...graph, graphId: randomUUID() }));
  await Promise.all([...graphs, graphs[0]].map(g => store.createGraph(creator, g)));
  const raw = await query(`query check($u: string) {
    users(func: eq(kg.userId, $u)) { count(kg.access) }
  }`, { $u: creator });
  assert.deepEqual(raw, { users: [{ 'count(kg.access)': 4 }] });
  for (const g of graphs) assert.equal(await store.role(creator, g.graphId), 'owner');
});
