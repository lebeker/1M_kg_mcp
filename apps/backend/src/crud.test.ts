import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { start } from './main';
import { localCaller } from './config';
import { Users } from './storage/postgres/users';
import { Widgets } from './storage/postgres/widgets';
import { Graphs } from './storage/dgraph/graphs';
import { Memberships } from './storage/dgraph/memberships';
import { Nodes } from './storage/dgraph/nodes';
import { Edges } from './storage/dgraph/edges';
import { query } from './storage/dgraph/client';
import { predicate } from './storage/dgraph/predicates';
import { yeast } from './testing/fixtures/graphs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const owner = localCaller.userId;

test('graph, node and edge writes enforce roles, replace properties and clean up incident edges', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const graphId = randomUUID(), editor = randomUUID();
  await app.get(Users).register(editor);
  await app.get(Graphs).create(owner, { ...yeast, graphId, nodes: [], edges: [] });
  await app.get(Memberships).grant(owner, { graphId, userId: editor, role: 'editor' });
  await assert.rejects(app.get(Memberships).revoke(owner, graphId, owner), /Cannot revoke owner/);
  await assert.rejects(app.get(Memberships).grant(owner, { graphId, userId: owner, role: 'viewer' }), /Cannot demote owner/);
  const details = { graphId, title: 'Edited', description: '', properties: { note: 'new' } };
  await app.get(Graphs).update(editor, details);
  assert.deepEqual(await app.get(Graphs).find(owner, graphId), { ...details, nodes: [], edges: [] });
  const [a, b, c] = yeast.nodes;
  for (const n of yeast.nodes) await app.get(Nodes).create(editor, graphId, n);
  const changed = { nodeId: a.nodeId, kind: 'source', label: 'New', properties: { level: 2, other: true } };
  await app.get(Nodes).update(editor, graphId, changed);
  assert.deepEqual(await app.get(Nodes).find(owner, graphId, a.nodeId), changed);
  await assert.rejects(app.get(Nodes).create(owner, graphId, a), /Duplicate node ID/);
  assert.deepEqual(await app.get(Nodes).find(owner, graphId, a.nodeId), changed);

  const edge = { ...yeast.edges[0], type: 'ref', edgeId: randomUUID(), fromNodeId: a.nodeId, toNodeId: b.nodeId };
  await app.get(Edges).create(editor, graphId, edge);
  assert.deepEqual(await app.get(Edges).find(owner, graphId, edge.edgeId), edge);
  await assert.rejects(app.get(Edges).create(editor, graphId, edge), /Duplicate edge ID/);
  const next = { ...edge, label: 'new', properties: { note: '0001' } };
  await app.get(Edges).update(editor, graphId, next);
  assert.deepEqual(await app.get(Edges).find(owner, graphId, edge.edgeId), next);
  const moved = { ...next, type: 'review', toNodeId: c.nodeId };
  await app.get(Edges).update(editor, graphId, moved);
  assert.deepEqual((await app.get(Graphs).find(owner, graphId))?.edges, [moved]);
  const incoming = { ...edge, edgeId: randomUUID(), fromNodeId: b.nodeId, toNodeId: a.nodeId };
  await app.get(Edges).create(owner, graphId, incoming);
  await assert.rejects(app.get(Edges).update(editor, graphId, { ...incoming, toNodeId: randomUUID() }), /endpoint/);
  await assert.rejects(app.get(Edges).update(editor, graphId, { ...moved, edgeId: incoming.edgeId }), /Duplicate/);
  assert.deepEqual(await app.get(Edges).find(owner, graphId, incoming.edgeId), incoming);
  const unaffected = { ...edge, edgeId: randomUUID(), fromNodeId: c.nodeId };
  await app.get(Edges).create(editor, graphId, unaffected);
  await app.get(Nodes).delete(editor, graphId, a.nodeId);
  assert.equal(await app.get(Nodes).find(owner, graphId, a.nodeId), undefined);
  assert.deepEqual((await app.get(Graphs).find(owner, graphId))?.edges, [unaffected]);
  await app.get(Edges).delete(editor, graphId, unaffected.edgeId);
  assert.equal(await app.get(Edges).find(owner, graphId, unaffected.edgeId), undefined);
  await assert.rejects(app.get(Graphs).delete(editor, graphId), /denied/);
  await assert.rejects(app.get(Memberships).revoke(editor, graphId, owner), /denied/);
  await app.get(Memberships).revoke(owner, graphId, editor);
  assert.equal(await app.get(Memberships).role(editor, graphId), undefined);
  assert.equal(await app.get(Graphs).find(editor, graphId), undefined);
  await assert.rejects(app.get(Nodes).create(editor, graphId, a), /denied/);
  await app.get(Memberships).grant(owner, { graphId, userId: editor, role: 'viewer' });
  await app.get(Edges).create(owner, graphId, unaffected);
  await assert.rejects(app.get(Edges).delete(editor, graphId, unaffected.edgeId), /denied/);
  await assert.rejects(app.get(Nodes).delete(editor, graphId, b.nodeId), /denied/);
  await assert.rejects(app.get(Graphs).update(editor, details), /denied/);

  const before = await query<{roots: {uid: string; members: {uid: string}[]; extras: {uid: string}[]}[]}>(`{
    roots(func: eq(kg.graphId, "${graphId}")) { uid members: ~kg.memberOf { uid } extras: kg.extra { uid } }
  }`);
  const { uid: root, members, extras } = before.roots[0];
  const deleted = [...members, ...extras].map(record => record.uid).join(',');
  await app.get(Graphs).delete(owner, graphId);
  assert.equal(await app.get(Graphs).find(owner, graphId), undefined);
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
  const widget = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));
  const stranger = randomUUID();
  await app.get(Users).register(stranger);
  const widgetId = await app.get(Widgets).create(owner, widget);
  const updated = { ...widget, name: 'Updated' };
  await assert.rejects(app.get(Widgets).update(stranger, widgetId, updated), /not found/);
  await assert.rejects(app.get(Widgets).delete(stranger, widgetId), /not found/);
  assert.deepEqual(await app.get(Widgets).find(owner, widgetId), { ...widget, widgetId });
  await app.get(Widgets).update(owner, widgetId, updated);
  assert.deepEqual(await app.get(Widgets).find(owner, widgetId), { ...updated, widgetId });
  await app.get(Widgets).delete(owner, widgetId);
  assert.equal(await app.get(Widgets).find(owner, widgetId), undefined);
});

test('concurrent creates cannot claim the same node ID twice', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const graphId = randomUUID();
  await app.get(Graphs).create(owner, { ...yeast, graphId, nodes: [], edges: [] });
  const results = await Promise.allSettled([0, 1].map(() =>
    app.get(Nodes).create(owner, graphId, yeast.nodes[0])));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await app.get(Graphs).find(owner, graphId))?.nodes.length, 1);
});

test('IDs are validated and quoted content round-trips through both databases', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const text = `O'Brien "notes" (β) / {draft}`;
  const graphId = randomUUID();
  const nodes = app.get(Nodes);
  const graphs = app.get(Graphs);
  const widgets = app.get(Widgets);
  const widget = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));
  const widgetId = await widgets.create(owner, { ...widget, name: text });
  assert.equal((await widgets.find(owner, widgetId))?.name, text);
  assert.equal(await widgets.find(owner, text), undefined);
  await assert.rejects(widgets.delete(text, widgetId), { name: 'ZodError' });
  assert.equal((await widgets.find(owner, widgetId))?.name, text);

  const edge = { ...yeast.edges[0], type: text, label: text, properties: { [text]: text } };
  await graphs.create(owner, { ...yeast, graphId, title: text, edges: [edge] });
  assert.deepEqual(await app.get(Edges).find(owner, graphId, edge.edgeId), edge);
  assert.equal(await graphs.find(owner, text), undefined);
  assert.equal((await nodes.findMany(owner, graphId, [text])).size, 0);
  await assert.rejects(nodes.delete(owner, graphId, text), { name: 'ZodError' });
  await assert.rejects(graphs.delete(text, graphId), { name: 'ZodError' });
  const result = await graphs.find(owner, graphId);
  assert.equal(result?.title, text);
  assert.equal(result?.nodes.length, yeast.nodes.length);
  await graphs.delete(owner, graphId);
  await widgets.delete(owner, widgetId);
});
