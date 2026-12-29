import { randomUUID } from 'node:crypto';
import { biology, materials, P1, P2, P3, T1, restricted, seed } from './testing/fixtures/graphs';
import { Users } from './storage/postgres/users';
import { Graphs } from './storage/dgraph/graphs';
import { Nodes } from './storage/dgraph/nodes';
import { localCaller } from './config';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { start } from './main';
import { WidgetOperations } from './operations/widgets';

const fixture = JSON.parse(readFileSync(join(__dirname, '../../../examples/publications.json'), 'utf8'));

test('hosted mode rejects requests even with an arbitrary bearer token', async t => {
  const app = await start(false, 0, null);
  t.after(() => app.close());
  for (const token of ['', 'Bearer invalid']) {
    for (const path of ['/mcp', `/api/graphs/${biology}/nodes/${P1}`]) {
      const response = await fetch(await app.getUrl() + path, {
        method: path === '/mcp' ? 'POST' : 'GET',
        headers: token ? { authorization: token } : {},
      });
      assert.equal(response.status, 401);
    }
  }
});

test('one cached resource serves independent widget calls with validated bindings', async t => {
  const app = await start(true, 0);
  const client = new Client({ name: 'widget-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await seed(app);
  const base = await app.getUrl();
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const call = async (name: string, args: Record<string, unknown>) =>
    CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const created = await call('createWidget', fixture);
  assert.deepEqual(created.content, [{ type: 'text', text: JSON.stringify(created.structuredContent) }]);
  const widgetId = created.structuredContent?.widgetId;
  assert.equal(typeof widgetId, 'string');
  assert.deepEqual((await call('getWidget', { widgetId })).structuredContent, { ...fixture, widgetId });
  const tool = (await client.listTools()).tools.find(tool => tool.name === 'displayWidget');
  const uri = 'ui://kg/widget.html';
  assert.deepEqual(tool?._meta?.ui, { resourceUri: uri });
  const [resource] = (await client.readResource({ uri })).contents;
  assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
  assert.ok('text' in resource);
  assert.doesNotMatch(String(resource.text), /data:text\/javascript/);
  assert.match(String(resource.text), /import \{ App \} from "https:\/\/esm\.sh\/@modelcontextprotocol\/ext-apps@/);
  assert.doesNotMatch(String(resource.text), /Replicative lifespan|Ageing of steel/);
  const show = (graphId: string, papers: unknown) =>
    call('displayWidget', { widgetId, graphId, bindings: { papers } });
  for (const ids of [[P1, P3], [P3, P1]]) {
    const results = await Promise.all(ids.map(id => show(id === P1 ? biology : materials, [id])));
    for (const [i, result] of results.entries()) {
      const props = result.structuredContent?.props as { papers: { id: string }[] };
      assert.deepEqual(props.papers.map(node => node.id), [ids[i]]);
    }
  }
  const ordered = await show(biology, [P2, P1, P2]);
  const props = ordered.structuredContent?.props as { papers: { id: string }[] };
  assert.deepEqual(props.papers.map(node => node.id), [P2, P1, P2]);
  for (const bad of [P1, [T1], [P3], [P1, P3], []])
    assert.equal((await show(biology, bad)).isError, true);
  assert.equal((await call('createWidget', { ...fixture, dependencies: {} })).isError, true);
  assert.equal((await call('getWidget', { widgetId: 'missing' })).isError, true);
});

test('a widget cannot access nodes outside the caller grants', async t => {
  const app = await start(true, 0, restricted);
  const client = new Client({ name: 'restricted-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await seed(app);
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', await app.getUrl())));
  const result = CallToolResultSchema.parse(await client.callTool({ name: 'createWidget', arguments: fixture }));
  const denied = await client.callTool({ name: 'displayWidget', arguments: {
    widgetId: result.structuredContent?.widgetId, graphId: materials, bindings: { papers: [P3] },
  } });
  assert.equal(denied.isError, true);
  assert.match(JSON.stringify(denied.content), /Node not found/);
  assert.equal(denied.structuredContent, undefined);
});

test('private widget lookup is scoped to the owner in the shared catalog', async t => {
  const app = await start(false, 0);
  t.after(() => app.close());
  const widgets = app.get(WidgetOperations);
  const owner = localCaller;
  await app.get(Users).register(restricted.userId);
  const { widgetId } = await widgets.create(owner, fixture);
  assert.equal((await widgets.get(owner, widgetId)).widgetId, widgetId);
  await assert.rejects(widgets.get(restricted, widgetId), /Widget not found/);
});

test('one scoped batch resolves multiple widget inputs and rejects partial results', async t => {
  const app = await start(true, 0, restricted);
  t.after(() => app.close());
  const graphId = randomUUID();
  const papers = Array.from({ length: 100 }, () => randomUUID());
  await app.get(Graphs).create(restricted.userId, {
    graphId, title: 'Reading list', description: '', properties: {}, edges: [],
    nodes: [T1, ...papers].map(nodeId => ({
      nodeId, label: nodeId, kind: nodeId === T1 ? 'topic' : 'publication', properties: {},
    })),
  });
  const widgets = app.get(WidgetOperations);
  const { widgetId } = await widgets.create(restricted, {
    ...fixture,
    inputs: { ...fixture.inputs, subject: { nodeType: 'topic', many: false, description: 'Topic' } },
  });
  const calls = t.mock.method(app.get(Nodes), 'findMany');
  const resolve = (papers: string[]) => widgets.resolve(restricted, {
    graphId, widgetId, bindings: { papers, subject: T1 },
  });
  papers.reverse();
  const { props } = await resolve(papers);
  assert.equal(calls.mock.callCount(), 1);
  assert.ok(!Array.isArray(props.subject));
  assert.ok(Array.isArray(props.papers));
  assert.equal(props.subject.id, T1);
  assert.deepEqual(props.papers.map(node => node.id), papers);
  await assert.rejects(resolve([papers[0], P3]), /Node not found/);
});
