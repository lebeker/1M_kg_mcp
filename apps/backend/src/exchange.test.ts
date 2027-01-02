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
  return { app, base, call, client };
}

test('MCP advertises every graph, widget and template tool', async t => {
  const { client } = await connect(t);
  const names = (await client.listTools()).tools.map(tool => tool.name).sort();
  const crud = ['Graph', 'Node', 'Edge', 'Widget'].flatMap(model =>
    ['create', 'get', 'update', 'delete'].map(verb => verb + model));
  assert.deepEqual(names, [...crud, 'search', 'listGraphs', 'getGraphOverview', 'getNeighborhood', 'addBatch',
    'importGraph', 'exportGraph', 'listWidgets', 'findWidgetInputs', 'displayWidget',
    'createTemplate', 'getTemplate', 'listTemplates', 'launchTemplate'].sort());
});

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
  const [lab, gene, paper] = [randomUUID(), randomUUID(), randomUUID()];
  const nodes = [lab, gene, paper].map(nodeId => ({
    nodeId, label: nodeId, kind: 'item', properties: { id: 'legacy', published: { $date: '2024-02-29' }, tags: [1, null], active: false },
  }));
  const edge = { edgeId: randomUUID(), fromNodeId: lab, toNodeId: gene, type: 'studies',
    label: 'Studies', direction: 'in', properties: { dir: 'custom', reviewed: { $date: '2024-02-29' }, time: '2024', data: { x: 2 } } };
  await call('addBatch', { graphId, nodes: nodes.slice(0, 2), edges: [edge] });
  const next = { ...edge, edgeId: randomUUID(), fromNodeId: gene, toNodeId: paper, direction: 'both' };
  const batch = { nodes: nodes.slice(2), edges: [next, { ...edge, edgeId: randomUUID(), toNodeId: randomUUID() }] };
  const rejection = await call('addBatch', { graphId, ...batch }, true);
  assert.match(JSON.stringify(rejection), /edges\[1\].*Invalid edge endpoint/);
  assert.deepEqual(await http(path + '/batch', 'POST', batch, 400), rejection);
  assert.equal((await http(path)).nodes.length, 2);
  await http(path + '/batch', 'POST', { nodes: nodes.slice(2), edges: [next] }, 201);
  await http(path + `/nodes/${gene}`, 'PUT', { ...nodes[1], label: 'Updated' });
  const neighborhood = await http(path + `/nodes/${paper}/neighborhood?depth=1`);
  assert.equal(neighborhood.nodes.length, 2);
  assert.ok(neighborhood.nodes.some((n: { label: string }) => n.label === 'Updated'));
  assert.deepEqual(neighborhood.edges, [next]);
  const full = await call('getNeighborhood', { graphId, id: paper, depth: 2 });
  assert.equal((full.nodes as unknown[]).length, 3);
  assert.ok((await call('getNeighborhood', { graphId, id: gene, pageSize: 1 })).nextCursor);
  await http(path + `/nodes/${gene}/neighborhood?depth=-1`, 'GET', undefined, 400);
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
  assert.deepEqual((copied.nodes as typeof nodes).find(n => n.nodeId === lab), nodes[0]);
  assert.deepEqual((copied.edges as typeof edge[]).find(e => e.edgeId === edge.edgeId), edge);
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
  const ids = new Map((exported.nodes as { label: string; id: string }[]).map(n => [n.label, n.id]));
  const from = ids.get('α'), to = ids.get('b');
  assert.deepEqual(link, { ...doc.edges[0], from, to, type: 'link', id: link.id });
  assert.deepEqual(await call('getEdge', { graphId, id: link.id }), { edge: {
    fromNodeId: from, toNodeId: to, label: 'link', edgeId: link.id,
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
  const node = { nodeId: randomUUID(), label: 'C', kind: 'item', properties: {} };
  const batch = { nodes: [node], edges: [] };
  assert.equal((await fetch(url + path + '/batch', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) })).status, 403);
  const attempts = await Promise.all([1, 2].map(() => fetch(base + path + '/batch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch),
  })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 400]);
  await call('deleteNode', { graphId, id: from });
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
  const id = randomUUID(), loop = randomUUID();
  const node = { nodeId: id, label: 'N', kind: 'test', properties: {} };
  await call('createNode', { graphId, node });
  await api(path + `/nodes/${id}`, 'DELETE');
  await api(path + '/nodes', 'POST', node, 201);
  await call('updateNode', { graphId, node: { ...node, properties: { n: 1 } } });
  assert.deepEqual((await api(path + `/nodes/${id}`, 'GET')).node.properties, { n: 1 });
  const edge = { edgeId: loop, type: 'self', label: '', direction: 'out',
    fromNodeId: id, toNodeId: id, properties: {} };
  await call('createEdge', { graphId, edge });
  await api(path + `/edges/${loop}`, 'PUT', { ...edge, label: 'new' });
  assert.deepEqual(await call('getEdge', { graphId, id: loop }), { edge: { ...edge, label: 'new' } });
  await call('deleteEdge', { graphId, id: loop });
  await api(path + `/edges/${loop}`, 'GET', undefined, 404);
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

test('first export preserves local app and capability names that match IDs', async t => {
  const { call, base } = await connect(t);
  const document = {
    meta: { schema: 'kg/1', title: 'Smoke', app: 'viewer', requires: { tools: ['viewer'] },
      recommends: { skills: ['viewer'] }, colors: { tool: '#445566' } },
    nodes: [
      { id: 'viewer', kind: 'tool', label: 'Viewer', details: ['viewer', { name: 'viewer' }] },
      { id: 'other', kind: 'tool', label: 'Other', parent: 'viewer' },
    ],
    edges: [{ id: 'viewer', from: 'viewer', to: 'other', label: 'uses', name: 'viewer' }],
  };
  const result = await call('importGraph', { document });
  const response = await fetch(base + '/api/graphs/' + result.graphId + '/export');
  assert.equal(response.status, 200);
  const output = await response.json();
  assert.deepEqual(output.meta, document.meta);
  const [edge] = output.edges;
  assert.match(edge.from, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.notEqual(edge.id, edge.from);
  assert.equal(edge.name, document.edges[0].name);
  assert.deepEqual(output.nodes.find((n: { id: string }) => n.id === edge.from), { ...document.nodes[0], id: edge.from });
  assert.deepEqual(output.nodes.find((n: { id: string }) => n.id === edge.to), { ...document.nodes[1], id: edge.to, parent: edge.from });
  await call('deleteGraph', result);
});

test('import normalizes IDs once and resolves references across the entire graph', async t => {
  const { call, base } = await connect(t);
  const fixed = randomUUID(), edgeId = randomUUID();
  const original = 'node / "α"', target = '2024-02-29', link = 'ref';
  const node = (id: string) => ({ $kgRef: { node: id } });
  const edge = (id: string) => ({ $kgRef: { edge: id } });
  const date = { $date: target };
  const doc = {
    meta: { schema: 'kg/1', title: original, root: node(original), route: [edge(link), { next: node(target) }], date },
    nodes: [
      { id: original, label: original, kind: 'source', desc: target, refs: [node(target), edge(link), node(fixed), node(original)] },
      { id: target, label: 'Target', kind: 'target', text: 'see ' + original, $kgProperties: { id: edge(link) } },
      { id: fixed, label: 'Existing', kind: 'item', nested: { path: [[node(original)], edge(link)] } },
    ],
    edges: [
      { id: link, from: original, to: target, label: 'connects', dir: 'both', other: edge(edgeId), date },
      { id: edgeId, from: target, to: original, label: 'returns', dir: 'out', via: { node: node(fixed), edge: edge(link) } },
      { from: original, to: original, label: 'self', related: [node(target), edge(link)] },
    ],
  };
  const rejected = [
    { ...doc, nodes: [...doc.nodes, doc.nodes[0]] },
    { ...doc, edges: [...doc.edges, doc.edges[0]] },
    { ...doc, nodes: [{ ...doc.nodes[0], parent: link }, ...doc.nodes.slice(1)] },
    { ...doc, meta: { ...doc.meta, root: { $kgRef: { node: original, edge: link } } } },
    { ...doc, meta: { ...doc.meta, root: node(link) } },
    { ...doc, meta: { ...doc.meta, root: edge(original) } },
  ];
  for (const document of rejected) {
    assert.equal((await call('importGraph', { document }, true)).status, 400);
  }
  assert.deepEqual(await call('listGraphs', {}), { graphs: [] });
  const result = await call('importGraph', { document: doc });
  const path = base + '/api/graphs/' + result.graphId;
  const output = await (await fetch(path + '/export')).json();
  const byLabel = (label: string) => [...output.nodes, ...output.edges].find(row => row.label === label);
  const a = byLabel(original).id, b = byLabel('Target').id, e = byLabel('connects').id;
  assert.equal(new Set([a, b, e, fixed, edgeId, byLabel('self').id]).size, 6);
  assert.equal(byLabel('Existing').id, fixed);
  assert.equal(byLabel('returns').id, edgeId);
  assert.deepEqual(output.meta, { ...doc.meta, root: node(a), route: [edge(e), { next: node(b) }] });
  assert.deepEqual(byLabel(original), { ...doc.nodes[0], id: a, refs: [node(b), edge(e), node(fixed), node(a)] });
  assert.deepEqual(byLabel('Target'), { ...doc.nodes[1], id: b, $kgProperties: { id: edge(e) } });
  assert.deepEqual(byLabel('Existing').nested, { path: [[node(a)], edge(e)] });
  assert.deepEqual(byLabel('connects'), { ...doc.edges[0], id: e, from: a, to: b, type: 'connects' });
  assert.deepEqual(byLabel('returns').via, { node: node(fixed), edge: edge(e) });
  assert.deepEqual(byLabel('self'), { id: byLabel('self').id, from: a, to: a, label: 'self', type: 'self', related: [node(b), edge(e)] });
  assert.equal((await fetch(path + '/nodes/not-a-uuid')).status, 400);
  const copy = await call('importGraph', { document: output });
  const exported = await call('exportGraph', copy);
  for (const key of ['nodes', 'edges']) {
    const ordered = (rows: { id: string }[]) => rows.sort((a,b) => a.id.localeCompare(b.id));
    assert.deepEqual(ordered(exported[key] as { id: string }[]), ordered(output[key]));
  }
  assert.deepEqual(exported.meta, output.meta);
  await call('deleteGraph', copy);
  await call('deleteGraph', result);
});
