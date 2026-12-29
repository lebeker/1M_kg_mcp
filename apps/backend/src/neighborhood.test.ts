import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { start } from './main';
import { localCaller } from './config';
import { Graphs } from './storage/dgraph/graphs';
import { Memberships } from './storage/dgraph/memberships';
import type { Graph } from './models/graph';
import type { Edge } from './models/edge';

function fixture(size: number) {
  const nodes = Array.from({ length: size }, (_, i) => ({
    nodeId: randomUUID(), label: 'Topic ' + i, kind: 'topic', properties: { group: i },
  }));
  const edges: Edge[] = [];
  function link(a: number, b: number, type = 'ref') {
    edges.push({ edgeId: randomUUID(), type, label: type, direction: 'in', properties: { weight: a + b },
      fromNodeId: nodes[a].nodeId, toNodeId: nodes[b].nodeId });
  }
  const graph: Graph = { graphId: randomUUID(), title: 'Graph', description: '', properties: {}, nodes, edges };
  return { graph, link, nodes, edges, graphId: graph.graphId, id: nodes[0].nodeId };
}

function check(actual: Pick<Graph, 'nodes' | 'edges'>, nodes: Graph['nodes'], edges: Edge[]) {
  assert.equal(actual.nodes.length, nodes.length);
  assert.equal(actual.edges.length, edges.length);
  assert.deepEqual(new Set(actual.nodes), new Set(nodes));
  assert.deepEqual(new Set(actual.edges), new Set(edges));
}

test('native traversal preserves depth, direction and cycles across MCP and HTTP pages', async t => {
  const app = await start(false, 0);
  const base = await app.getUrl();
  const client = new Client({ name: 'pages', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const { graph, graphId, id, nodes, edges, link } = fixture(8);
  link(1, 0); link(0, 2); link(0, 0); link(0, 2, 'second');
  link(1, 2); link(3, 1); link(2, 4); link(3, 4); link(4, 5); link(6, 5);
  await app.get(Graphs).create(localCaller.userId, graph);
  const path = '/api/graphs/' + graphId + '/nodes/' + id + '/neighborhood';
  const pageSize = 2;
  for (const [depth, n, e] of [[0, 1, 0], [1, 3, 4], [2, 5, 7], [4, 7, 10], [undefined, 7, 10]] as const) {
    const result = CallToolResultSchema.parse(await client.callTool({ name: 'getNeighborhood',
      arguments: { graphId, id, pageSize, depth } }));
    assert.ok(!result.isError, JSON.stringify(result.content));
    let page = result.structuredContent!;
    const records: Pick<Graph, 'nodes' | 'edges'> = { nodes: [], edges: [] };
    for (let i = 0; ; i++) {
      assert.ok(i < 20);
      assert.equal(page.graphId, graphId);
      const { nodes, edges, nextCursor } = page as Pick<Graph, 'nodes' | 'edges'> & { nextCursor: string | null };
      assert.ok(nodes.length <= pageSize && edges.length <= pageSize && nodes.length + edges.length > 0);
      records.nodes.push(...nodes);
      records.edges.push(...edges);
      if (nextCursor === null) break;
      const response = await fetch(base + path + '?pageSize=2&cursor=' + nextCursor);
      page = await response.json();
      assert.equal(response.status, 200, JSON.stringify(page));
    }
    check(records, nodes.slice(0, n), edges.slice(0, e));
  }
  const isolated = await fetch(base + path.replace(id, nodes[7].nodeId));
  check(await isolated.json(), [nodes[7]], []);
  for (const query of ['depth=-1', 'depth=', 'depth=2.2', 'pageSize=0', 'cursor=broken', 'limit=1']) {
    assert.equal((await fetch(base + path + '?' + query)).status, 400);
  }
});

test('pages bound high degree sources and preserve every edge beyond the old caps', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const { graph, graphId, id, nodes, edges, link } = fixture(126);
  for (let i = 1; i < nodes.length; i++) {
    for (const type of ['a','b','c','d']) link(0, i, type);
  }
  const graphs = app.get(Graphs);
  await graphs.create(localCaller.userId, graph);
  const records: Pick<Graph, 'nodes' | 'edges'> = { nodes: [], edges: [] };
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page = await graphs.neighborhood(localCaller.userId, { graphId, id, pageSize: 25, cursor });
    assert.ok(page && ++pages < 40);
    assert.ok(page.nodes.length <= 25 && page.edges.length <= 25);
    records.nodes.push(...page.nodes);
    records.edges.push(...page.edges);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  check(records, nodes, edges);
});

test('cursors are scoped, reject tampering and expire on edits or access changes', async t => {
  const app = await start(false, 0);
  const viewer = { userId: randomUUID() };
  const other = await start(false, 0, viewer);
  t.after(async () => { await app.close(); await other.close(); });
  const { graph, graphId, id, nodes, link } = fixture(3);
  link(0,1); link(1,2);
  const graphs = app.get(Graphs);
  const owner = localCaller.userId;
  await graphs.create(owner, graph);
  const copy = randomUUID();
  await graphs.create(owner, { ...graph, graphId: copy });
  const members = app.get(Memberships);
  await members.grant(owner, { ...viewer, graphId, role: 'viewer' });
  const base = await app.getUrl(), viewerBase = await other.getUrl();
  const path = '/api/graphs/' + graphId + '/nodes/' + id + '/neighborhood?pageSize=1';
  const first = await (await fetch(base + path)).json();
  assert.ok(first.nextCursor);
  const next = path + '&cursor=' + first.nextCursor;
  for (const url of [base + next + 'x', base + next + '&depth=1', base + next.replace(graphId, copy),
    base + next.replace(id, nodes[1].nodeId), viewerBase + next]) {
    assert.equal((await fetch(url)).status, 400);
  }
  const own = await (await fetch(viewerBase + path)).json();
  await members.revoke(owner, graphId, viewer.userId);
  assert.equal((await fetch(viewerBase + path + '&cursor=' + own.nextCursor)).status, 404);
  assert.equal((await fetch(base + next)).status, 409);
  const last = await (await fetch(base + path)).json();
  await graphs.update(owner, { graphId, title: 'Changed', description: '', properties: {} });
  assert.equal((await fetch(base + path + '&cursor=' + last.nextCursor)).status, 409);
});

test('HTTP and MCP share traversal slots and release them after timeouts', async t => {
  const app = await start(false, 0);
  const base = await app.getUrl();
  const client = new Client({ name: 'slots', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const { graphId, id } = fixture(1);
  const url = base + '/api/graphs/' + graphId + '/nodes/' + id + '/neighborhood';
  let signal!: () => void, release!: () => void;
  const occupied = new Promise<void>(resolve => { signal = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let running = 0;
  t.mock.method(app.get(Graphs), 'neighborhood', async () => {
    if (++running === 2) signal();
    await blocked;
    throw new DOMException('deadline', 'TimeoutError');
  });
  const requests = [fetch(url), fetch(url)];
  await occupied;
  try {
    const result = CallToolResultSchema.parse(await client.callTool({ name: 'getNeighborhood', arguments: { graphId, id } }));
    assert.equal(result.structuredContent?.status, 429);
  } finally { release(); }
  for (const response of await Promise.all(requests)) assert.equal(response.status, 504);
  assert.equal((await fetch(url)).status, 504);
});
