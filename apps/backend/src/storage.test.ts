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
import { Registry } from './storage/postgres/registry';
import { query, request } from './storage/dgraph/client';
import type { Graph } from './models/graph';
import { WidgetOperations } from './operations/widgets';
import { yeast, biology, T1, P1 } from './testing/fixtures/graphs';

const widget = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));
const owner = localCaller.userId;
const viewer = randomUUID(), editor = randomUUID();
const graph: Graph = {
  ...yeast, nodes: yeast.nodes.filter(n => n.nodeId === T1 || n.nodeId === P1),
  edges: [...yeast.edges, { ...yeast.edges[0], edgeId: randomUUID(), type: 'related to / η',
    direction: 'both', label: 'other', properties: { detail: { tags: ['a', 'b'] } } }],
};
function ordered(g: Graph) {
  return { ...g, nodes: [...g.nodes].sort((a,b) => a.nodeId.localeCompare(b.nodeId)),
    edges: [...g.edges].sort((a,b) => a.edgeId.localeCompare(b.edgeId)) };
}

test('empty stack, persistent graph, roles, widget, interrupted creation and full restart', async t => {
  const project = process.env.KG_TEST_PROJECT;
  assert.match(project ?? '', /^kgtest-[a-f0-9-]{36}$/);
  const first = await start(false, 0);
  let closed = false;
  t.after(async () => { if (!closed) await first.close(); });
  const sql = first.get(Postgres);
  for (const table of ['graphs', 'graph_members', 'widgets'])
    assert.equal((await sql.query('SELECT * FROM ' + table)).rowCount, 0);
  assert.deepEqual(await query('{ roots(func: has(kg.graphId)) { uid } }'), { roots: [] });
  assert.equal((await sql.query("SELECT '[1,2]'::vector <-> '[4,6]'::vector AS d")).rows[0].d, 5);
  const store = first.get(Storage);
  await store.createGraph(owner, graph);
  await store.grant(owner, { userId: viewer, graphId: biology, role: 'viewer' });
  await store.grant(owner, { userId: editor, graphId: biology, role: 'editor' });
  const widgetId = await store.createWidget(owner, widget);
  const interrupted = { ...graph, graphId: randomUUID(), nodes: [], edges: [] };
  const activation = t.mock.method(Registry.prototype, 'activate', async () => { throw Error('interrupted'); });
  await assert.rejects(store.createGraph(owner, interrupted), /interrupted/);
  activation.mock.restore();
  assert.equal(await store.findGraph(owner, interrupted.graphId), undefined);
  await first.close();
  closed = true;

  const compose = (...args: string[]) => execFileSync('docker', ['compose', '-p', project!, ...args], {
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
  const shown = await app.get(WidgetOperations).resolve(localCaller,
    { widgetId, graphId: biology, bindings: { papers: [P1] } });
  assert.deepEqual(shown.props.papers, [await restored.findNode(owner, biology, P1)]);
});

test('roles, graph boundaries, retries, invalid edges and native facet collision', async t => {
  assert.match(process.env.KG_TEST_PROJECT ?? '', /^kgtest-[a-f0-9-]{36}$/);
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  await store.createGraph(owner, graph);
  await store.grant(owner, { userId: viewer, graphId: biology, role: 'viewer' });
  await store.grant(owner, { userId: editor, graphId: biology, role: 'editor' });
  await assert.rejects(store.createGraph(viewer, graph), /in use/);
  await assert.rejects(store.createGraph(owner, { ...graph, title: 'changed' }), /in use/);
  assert.equal((await store.findNode(viewer, biology, T1))?.id, T1);
  assert.equal(await store.findGraph(randomUUID(), biology), undefined);
  await assert.rejects(store.renameNode(viewer, biology, T1, 'bad'), /denied/);
  await assert.rejects(store.grant(editor, { graphId: biology, userId: viewer, role: 'editor' }), /denied/);
  await assert.rejects(store.grant(owner, { graphId: biology, userId: owner, role: 'viewer' }), /demote/);
  await store.renameNode(editor, biology, T1, 'changed');
  assert.equal((await store.findNode(viewer, biology, T1))?.title, 'changed');
  const other = { ...graph, graphId: randomUUID(), nodes: [], edges: [] };
  const offline = t.mock.method(globalThis, 'fetch', async () => { throw Error('offline'); });
  await assert.rejects(store.createGraph(owner, other), /offline/);
  offline.mock.restore();
  assert.equal(await store.findGraph(owner, other.graphId), undefined);
  await store.createGraph(owner, other);
  assert.deepEqual(await store.findGraph(owner, other.graphId), other);
  assert.equal(await store.findNode(owner, other.graphId, T1), undefined);
  await assert.rejects(store.renameNode(owner, other.graphId, T1, 'bad'), /not found/);
  const edge = graph.edges[0];
  await assert.rejects(store.createGraph(owner, { ...other, edges: [edge] }), /endpoint/);
  await assert.rejects(store.createGraph(owner, { ...graph, graphId: randomUUID(),
    edges: [edge, { ...edge, edgeId: randomUUID() }] }), /Duplicate source/);
  await request('/mutate?commitNow=true', { set: [{ uid: '_:x', probe: [
    { uid: '_:y', 'probe|name': 'A' }, { uid: '_:y', 'probe|name': 'B' },
  ] }] });
  const result = await query<{rows: {probe: unknown[]}[]}>('{rows(func: has(probe)){probe @facets {uid}}}');
  assert.equal(result.rows[0].probe.length, 1);
});
