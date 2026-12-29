import { randomUUID } from 'node:crypto';
import { Memberships } from './storage/dgraph/memberships';
import { localCaller } from './config';
import { test, TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { start } from './main';

async function connect(t: TestContext) {
  const app = await start(false, 0);
  const base = await app.getUrl();
  const client = new Client({ name: 'exchange-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const call = async (name: string, args: Record<string, unknown>, error = false) => {
    const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
    assert.equal(!!result.isError, error, JSON.stringify(result.content));
    return result.structuredContent!;
  };
  return { app, base, call };
}

test('populate an empty store via MCP, edit via HTTP, traverse and exchange kg/1', async t => {
  const { base, call } = await connect(t);
  const http = async (path: string, method = 'GET', body?: unknown, status = 200) => {
    const response = await fetch(base + '/api/graphs' + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  };
  assert.deepEqual(await call('listGraphs', {}), { graphs: [] });
  const { graphId } = await call('createGraph', { title: 'Test' });
  const path = '/' + graphId;
  const nodes = ['lab', 'gene', 'paper'].map(nodeId => ({
    nodeId, label: nodeId, kind: 'item', properties: { id: 'legacy', published: { $date: '2024-02-29' }, tags: [1, null], active: false },
  }));
  const edge = { edgeId: 'ref', fromNodeId: 'lab', toNodeId: 'gene', type: 'studies',
    label: 'Studies', direction: 'in', properties: { dir: 'custom', reviewed: { $date: '2024-02-29' }, time: '2024', data: { x: 2 } } };
  await call('addBatch', { graphId, nodes: nodes.slice(0, 2), edges: [edge] });
  const next = { ...edge, edgeId: '2024', fromNodeId: 'gene', toNodeId: 'paper', direction: 'both' };
  const batch = { nodes: nodes.slice(2), edges: [next, { ...edge, edgeId: 'bad', toNodeId: 'missing' }] };
  const rejection = await call('addBatch', { graphId, ...batch }, true);
  assert.match(JSON.stringify(rejection), /edges\[1\].*missing/);
  assert.deepEqual(await http(path + '/batch', 'POST', batch, 400), rejection);
  assert.equal((await http(path)).nodes.length, 2);
  await http(path + '/batch', 'POST', { nodes: nodes.slice(2), edges: [next] }, 201);
  await http(path + '/nodes/gene', 'PUT', { ...nodes[1], label: 'Updated' });
  const neighborhood = await http(path + '/nodes/paper/neighborhood');
  assert.equal(neighborhood.nodes.length, 2);
  assert.ok(neighborhood.nodes.some((n: { label: string }) => n.label === 'Updated'));
  assert.deepEqual(neighborhood.edges, [next]);
  const full = await call('getNeighborhood', { graphId, id: 'paper', depth: 2 });
  assert.equal((full.nodes as unknown[]).length, 3);
  assert.equal((await call('getNeighborhood', { graphId, id: 'gene', limit: 1 })).truncated, true);
  await http(path + '/nodes/gene/neighborhood?depth=4', 'GET', undefined, 400);
  const doc = await call('exportGraph', { graphId });
  const invalidDate = { ...doc, meta: { schema: 'kg/1', title: 'Bad date', when: { $date: '2023-02-29' } } };
  const error = await http('/import', 'POST', invalidDate, 400);
  assert.match(JSON.stringify(error), /meta.when/);
  const copy = await http('/import', 'POST', doc, 201);
  const sorted = (d: Record<string, unknown>) => {
    for (const key of ['nodes', 'edges']) (d[key] as { id: string }[]).sort((a,b) => a.id.localeCompare(b.id));
    return d;
  };
  assert.deepEqual(sorted(await http('/' + copy.graphId + '/export')), sorted(doc));
  assert.deepEqual(await call('getEdge', { graphId, id: next.edgeId }), { edge: next });
  const copied = await call('getGraph', copy);
  assert.deepEqual((copied.nodes as typeof nodes).find(n => n.nodeId === 'lab'), nodes[0]);
  assert.deepEqual((copied.edges as typeof edge[]).find(e => e.edgeId === 'ref'), edge);
  await call('deleteGraph', copy);
  await http(path, 'DELETE');
  assert.deepEqual(await call('listGraphs', {}), { graphs: [] });
});

test('hand-authored kg/1, isolated roles, duplicate writes and cleanup', async t => {
  const { app, base, call } = await connect(t);
  const doc = {
    meta: { schema: 'kg/1', title: 'Topic', colors: { item: '#123456' } },
    nodes: ['α', 'b'].map(id => ({ id, label: id, kind: 'item', desc: 'notes', size: 2 })),
    edges: [{ from: 'α', to: 'b', label: 'link', time: '0001' }],
  };
  const invalid = { ...doc, edges: [{ from: 'x', to: 'y' }] };
  const result = await call('importGraph', { document: invalid }, true);
  assert.equal((result.issues as unknown[]).length, 2);
  assert.deepEqual(await call('listGraphs', {}), { graphs: [] });
  const { graphId } = await call('importGraph', { document: doc });
  const exported = await call('exportGraph', { graphId });
  assert.deepEqual(exported.meta, doc.meta);
  const [link] = exported.edges as Record<string, unknown>[];
  assert.deepEqual(link, { ...doc.edges[0], type: 'link', id: link.id });
  assert.deepEqual(await call('getEdge', { graphId, id: link.id }), { edge: {
    fromNodeId: 'α', toNodeId: 'b', label: 'link', edgeId: link.id,
    type: 'link', properties: { time: '0001' }, direction: 'none',
  } });
  const path = '/api/graphs/' + graphId;
  const viewer = { userId: randomUUID() };
  const other = await start(false, 0, viewer);
  t.after(() => other.close());
  const url = await other.getUrl();
  const list = async () => (await fetch(url + '/api/graphs')).json();
  assert.deepEqual(await list(), { graphs: [] });
  assert.equal((await fetch(url + path + '/export')).status, 404);
  await app.get(Memberships).grant(localCaller.userId, { ...viewer, graphId: String(graphId), role: 'viewer' });
  assert.deepEqual(await list(), { graphs: [{ graphId, title: 'Topic', description: '' }] });
  const node = { nodeId: 'c', label: 'C', kind: 'item', properties: {} };
  const batch = { nodes: [node], edges: [] };
  assert.equal((await fetch(url + path + '/batch', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) })).status, 403);
  const attempts = await Promise.all([1, 2].map(() => fetch(base + path + '/batch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch),
  })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 400]);
  await call('deleteNode', { graphId, id: 'α' });
  assert.deepEqual((await call('getGraph', { graphId })).edges, []);
  await call('deleteGraph', { graphId });
});

test('individual writes across transports, including a graph with no relationships', async t => {
  const { base, call } = await connect(t);
  const api = async (path: string, method: string, body?: unknown, expected = 200) => {
    const response = await fetch(base + '/api' + path, { method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' } });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  };
  const { graphId } = await api('/graphs', 'POST', { title: 'Before' }, 201);
  const path = '/graphs/' + graphId;
  await call('updateGraph', { graphId, title: 'After' });
  assert.equal((await api(path, 'GET')).title, 'After');
  const node = { nodeId: 'n', label: 'N', kind: 'test', properties: {} };
  await call('createNode', { graphId, node });
  await api(path + '/nodes/n', 'DELETE');
  await api(path + '/nodes', 'POST', node, 201);
  await call('updateNode', { graphId, node: { ...node, properties: { n: 1 } } });
  assert.deepEqual((await api(path + '/nodes/n', 'GET')).node.properties, { n: 1 });
  const edge = { edgeId: 'loop', type: 'self', label: '', direction: 'out',
    fromNodeId: 'n', toNodeId: 'n', properties: {} };
  await call('createEdge', { graphId, edge });
  await api(path + '/edges/loop', 'PUT', { ...edge, label: 'new' });
  assert.deepEqual(await call('getEdge', { graphId, id: 'loop' }), { edge: { ...edge, label: 'new' } });
  await call('deleteEdge', { graphId, id: 'loop' });
  await api(path + '/edges/loop', 'GET', undefined, 404);
  await call('deleteGraph', { graphId });

  const definition = { name: 'Test', code: 'export default function Test() {}',
    inputs: { item: { nodeType: 'test', description: 'item', many: false } },
    dependencies: { react: '19.2.0' } };
  const { widgetId } = await api('/widgets', 'POST', definition, 201);
  await call('updateWidget', { widgetId, definition: { ...definition, name: 'Edited' } });
  assert.equal((await api('/widgets/' + widgetId, 'GET')).name, 'Edited');
  await call('deleteWidget', { widgetId });
  await api('/widgets/' + widgetId, 'GET', undefined, 404);
});
