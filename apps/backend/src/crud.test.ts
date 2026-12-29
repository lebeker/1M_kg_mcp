import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { start } from './main';
import { localCaller } from './config';
import { Storage } from './storage/storage';
import { query } from './storage/dgraph/client';
import { predicate } from './storage/dgraph/predicates';
import { yeast } from './testing/fixtures/graphs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const owner = localCaller.userId;

test('graph, node and edge writes enforce roles, replace properties and clean up incident edges', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  const graphId = randomUUID(), editor = randomUUID();
  await store.registerUser(editor);
  await store.createGraph(owner, { ...yeast, graphId, nodes: [], edges: [] });
  await store.grant(owner, { graphId, userId: editor, role: 'editor' });
  await assert.rejects(store.revoke(owner, graphId, owner), /Cannot revoke owner/);
  await assert.rejects(store.grant(owner, { graphId, userId: owner, role: 'viewer' }), /Cannot demote owner/);
  const details = { graphId, title: 'Edited', description: '', properties: { note: 'new' } };
  await store.updateGraph(editor, details);
  assert.deepEqual(await store.findGraph(owner, graphId), { ...details, nodes: [], edges: [] });
  const [a, b, c] = yeast.nodes;
  for (const n of yeast.nodes) await store.createNode(editor, graphId, n);
  const changed = { nodeId: a.nodeId, kind: 'source', label: 'New', properties: { level: 2, other: true } };
  await store.updateNode(editor, graphId, changed);
  assert.deepEqual(await store.findNode(owner, graphId, a.nodeId), changed);
  await assert.rejects(store.updateNode(owner, graphId, { ...changed, externalId: b.externalId }), /Ambiguous/);
  assert.deepEqual(await store.findNode(owner, graphId, a.nodeId), changed);

  const edge = { ...yeast.edges[0], type: 'ref', edgeId: randomUUID(), fromNodeId: a.nodeId, toNodeId: b.nodeId };
  await store.createEdge(editor, graphId, edge);
  assert.deepEqual(await store.findEdge(owner, graphId, edge.edgeId), edge);
  await assert.rejects(store.createEdge(editor, graphId, edge), /Duplicate edge ID/);
  const next = { ...edge, label: 'new', properties: { note: '0001' } };
  await store.updateEdge(editor, graphId, next);
  assert.deepEqual(await store.findEdge(owner, graphId, edge.edgeId), next);
  const moved = { ...next, type: 'review', toNodeId: c.nodeId };
  await store.updateEdge(editor, graphId, moved);
  assert.deepEqual((await store.findGraph(owner, graphId))?.edges, [moved]);
  const incoming = { ...edge, edgeId: randomUUID(), fromNodeId: b.nodeId, toNodeId: a.nodeId };
  await store.createEdge(owner, graphId, incoming);
  await assert.rejects(store.updateEdge(editor, graphId, { ...incoming, toNodeId: randomUUID() }), /endpoint/);
  await assert.rejects(store.updateEdge(editor, graphId, { ...moved, edgeId: incoming.edgeId }), /Duplicate/);
  assert.deepEqual(await store.findEdge(owner, graphId, incoming.edgeId), incoming);
  const unaffected = { ...edge, edgeId: randomUUID(), fromNodeId: c.nodeId };
  await store.createEdge(editor, graphId, unaffected);
  await store.deleteNode(editor, graphId, a.nodeId);
  assert.equal(await store.findNode(owner, graphId, a.nodeId), undefined);
  assert.deepEqual((await store.findGraph(owner, graphId))?.edges, [unaffected]);
  await store.deleteEdge(editor, graphId, unaffected.edgeId);
  assert.equal(await store.findEdge(owner, graphId, unaffected.edgeId), undefined);
  await assert.rejects(store.deleteGraph(editor, graphId), /denied/);
  await assert.rejects(store.revoke(editor, graphId, owner), /denied/);
  await store.revoke(owner, graphId, editor);
  assert.equal(await store.role(editor, graphId), undefined);
  assert.equal(await store.findGraph(editor, graphId), undefined);
  await assert.rejects(store.createNode(editor, graphId, a), /denied/);
  await store.grant(owner, { graphId, userId: editor, role: 'viewer' });
  await store.createEdge(owner, graphId, unaffected);
  await assert.rejects(store.deleteEdge(editor, graphId, unaffected.edgeId), /denied/);
  await assert.rejects(store.deleteNode(editor, graphId, b.nodeId), /denied/);
  await assert.rejects(store.updateGraph(editor, details), /denied/);

  const before = await query<{roots: {uid: string; members: {uid: string}[]; extras: {uid: string}[]}[]}>(`{
    roots(func: eq(kg.graphId, "${graphId}")) { uid members: ~kg.memberOf { uid } extras: kg.extra { uid } }
  }`);
  const { uid: root, members, extras } = before.roots[0];
  const deleted = [...members, ...extras].map(record => record.uid).join(',');
  await store.deleteGraph(owner, graphId);
  assert.equal(await store.findGraph(owner, graphId), undefined);
  const raw = await query(`{
    grants(func: has(kg.access)) @filter(uid_in(kg.access, ${root})) { uid }
    nodes(func: has(kg.memberOf)) @filter(uid_in(kg.memberOf, ${root})) { uid }
    remaining(func: uid(${deleted})) @filter(has(dgraph.type) OR has(${predicate('ref')})) { uid }
  }`);
  assert.deepEqual(raw, { grants: [], nodes: [], remaining: [] });
});

test('private widget updates and deletes require ownership', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  const widget = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));
  const stranger = randomUUID();
  await store.registerUser(stranger);
  const widgetId = await store.createWidget(owner, widget);
  const updated = { ...widget, name: 'Updated' };
  await assert.rejects(store.updateWidget(stranger, widgetId, updated), /not found/);
  await assert.rejects(store.deleteWidget(stranger, widgetId), /not found/);
  assert.deepEqual(await store.findWidget(owner, widgetId), { ...widget, widgetId });
  await store.updateWidget(owner, widgetId, updated);
  assert.deepEqual(await store.findWidget(owner, widgetId), { ...updated, widgetId });
  await store.deleteWidget(owner, widgetId);
  assert.equal(await store.findWidget(owner, widgetId), undefined);
});

test('concurrent creates cannot claim the same graph-local ID twice', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const store = app.get(Storage);
  const graphId = randomUUID();
  await store.createGraph(owner, { ...yeast, graphId, nodes: [], edges: [] });
  const results = await Promise.allSettled([0, 1].map(() =>
    store.createNode(owner, graphId, { ...yeast.nodes[0], nodeId: randomUUID() })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await store.findGraph(owner, graphId))?.nodes.length, 1);
});
