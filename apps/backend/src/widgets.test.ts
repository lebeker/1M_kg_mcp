import { randomUUID } from 'node:crypto';
import { biology, materials, P1, P2, P3, T1, restricted, seed } from './testing/fixtures/graphs';
import { Users } from './storage/postgres/users';
import { Graphs } from './storage/dgraph/graphs';
import { Nodes } from './storage/dgraph/nodes';
import { localCaller } from './config';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { test, type TestContext } from 'node:test';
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
  const scoped = await client.callTool({ name: 'displayWidget', arguments: {
    widgetId: result.structuredContent?.widgetId, graphId: materials, subject: 'Ageing of steel components',
  } });
  assert.equal(scoped.isError, true);
  assert.deepEqual(scoped.structuredContent, { missingInputs: ['papers'] });
  const deniedSelection = await client.callTool({ name: 'listWidgets', arguments: {
    graphId: materials, nodeIds: [P3],
  } });
  assert.equal(deniedSelection.isError, true);
  assert.doesNotMatch(JSON.stringify(deniedSelection), /Ageing of steel/);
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
  const catalog = await widgets.operations.listWidgets.execute(restricted, {});
  assert.doesNotMatch(JSON.stringify(catalog), new RegExp(widgetId));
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
  assert.ok(props.subject && 'id' in props.subject);
  assert.ok(Array.isArray(props.papers));
  assert.equal(props.subject.id, T1);
  assert.deepEqual(props.papers.map(node => node.id), papers);
  await assert.rejects(resolve([papers[0], P3]), /Node not found/);
});

async function widgetClient(t: TestContext) {
  const app = await start(false, 0, { userId: randomUUID() });
  const client = new Client({ name: 'binding-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  const base = await app.getUrl();
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const call = async (name: string, args: Record<string, unknown>) =>
    CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  async function run(name: string, args: Record<string, unknown>) {
    const result = await call(name, args);
    assert.ok(!result.isError && result.structuredContent, JSON.stringify(result.content));
    return result.structuredContent;
  }
  return { app, base, run, call };
}

test('discover and display the same private widget by selection and subject', async t => {
  const { base, run, call } = await widgetClient(t);
  const { graphId } = await run('importGraph', { document: {
    meta: { schema: 'kg/1', title: 'Biology', app: 'viewer', requires: { tools: ['viewer'] } },
    nodes: [
      { id: T1, kind: 'topic', label: 'Cellular ageing in yeast' },
      { id: P1, kind: 'publication', label: 'Replicative lifespan in budding yeast', desc: 'Counts the buds produced by individual yeast cells over their lifetime.' },
      { id: P2, kind: 'publication', label: 'Yeast fermentation temperatures' },
    ], edges: [{ from: T1, to: P1, label: 'cites' }],
  } });
  const steel = await run('createGraph', { title: 'Materials' });
  await run('createNode', { ...steel, node: { nodeId: P3, kind: 'publication', label: 'Ageing of steel components', properties: {} } });
  const widget = await run('createWidget', fixture);
  const topic = { nodeType: 'topic', many: false, description: 'Cellular ageing in yeast' };
  const single = await run('createWidget', { ...fixture, name: 'Topic', inputs: { topic } });
  const full = await run('createWidget', { ...fixture, name: 'Graph', inputs: { map: { graph: true, description: 'Biology' } } });
  const selection = { graphId, nodeIds: [P1] };
  const expected = { widgets: [{ ...widget, name: fixture.name, inputs: fixture.inputs, dependencies: fixture.dependencies }] };
  assert.deepEqual(await run('listWidgets', selection), expected);
  assert.deepEqual(await (await fetch(base + '/api/widgets?graphId=' + graphId + '&nodeIds=' + P1)).json(), expected);
  const subject = 'What do we have on cellular ageing in yeast?';
  const papers = async (input: Record<string, unknown>) => {
    const { props } = await run('displayWidget', { ...widget, ...input });
    return (props as { papers: { id: string }[] }).papers.map(p => p.id);
  };
  assert.deepEqual(await papers(selection), [P1]);
  const ranked = await papers({ subject });
  assert.equal(ranked[0], P1);
  assert.ok(ranked.every(id => id === P1 || id === P2));
  assert.deepEqual(await papers({ subject, ...steel }), [P3]);
  const { props } = await run('displayWidget', { ...single, subject });
  assert.equal((props as { topic: { id: string } }).topic.id, T1);
  const graph = await run('displayWidget', full);
  assert.deepEqual(graph.props, { map: await run('getGraph', { graphId }) });
  const mixed = await run('createWidget', { ...fixture, inputs: { ...fixture.inputs, topic } });
  const fragment = await run('displayWidget', { ...mixed, graphId, nodeIds: [T1, P1] });
  assert.deepEqual(fragment.props, { ...props as object, ...((await run('displayWidget', { ...widget, ...selection })).props as object) });
  const missing = await call('displayWidget', { ...mixed, subject, ...steel });
  assert.equal(missing.isError, true);
  assert.deepEqual(missing.structuredContent, { missingInputs: ['topic'] });
  assert.equal((await call('displayWidget', { ...selection, ...widget, subject })).isError, true);
});

test('same-kind roles use distinct evidence and report an unsupported role', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'Berberine and LDL cholesterol';
  const graph = await run('createGraph', { title: 'Synthetic evidence' });
  const positive = randomUUID(), negative = randomUUID();
  await run('addBatch', { ...graph, nodes: [
    { nodeId: positive, kind: 'publication', label: 'Trial supports berberine therapy for LDL cholesterol', properties: {} },
    { nodeId: negative, kind: 'publication', label: 'Evidence contradicting the benefits of berberine on LDL cholesterol', properties: {} },
  ], edges: [] });
  const role = (description: string) => ({ nodeType: 'publication', many: false, description });
  const widget = await run('createWidget', { ...fixture, inputs: {
    supports: role('Evidence supporting a treatment'),
    contradicts: role('Evidence contradicting a treatment'),
  } });
  const { props } = await run('displayWidget', { ...widget, subject });
  const pair = props as Record<string, { id: string }>;
  assert.equal(pair.supports.id, positive);
  assert.equal(pair.contradicts.id, negative);
  await run('deleteNode', { ...graph, id: negative });
  const missing = await call('displayWidget', { ...widget, subject });
  assert.equal(missing.isError, true);
  assert.deepEqual(missing.structuredContent, { missingInputs: ['contradicts'] });
});

test('same-kind fragment order cannot promote an unrelated endpoint for single or list inputs', async t => {
  const { run } = await widgetClient(t);
  const subject = 'Migrating songbirds detect the magnetic field of Earth';
  const graph = await run('createGraph', { title: 'References' });
  const relevant = randomUUID(), unrelated = randomUUID(), edgeId = randomUUID();
  const edge = { edgeId, type: 'cites', label: 'citation', direction: 'out', properties: {},
    fromNodeId: unrelated, toNodeId: relevant };
  await run('addBatch', { ...graph, nodes: [
    { nodeId: unrelated, kind: 'publication', label: 'Baroque keyboard concertos', properties: {} },
    { nodeId: relevant, kind: 'publication', label: 'Field observations', description: subject, properties: {} },
  ], edges: [edge] });
  const widget = await run('createWidget', { ...fixture, inputs: {
    ...fixture.inputs, first: { ...fixture.inputs.papers, many: false },
  } });
  async function check() {
    const { results } = await run('search', { ...graph, query: subject, kind: 'publication' });
    assert.equal((results as { category: string }[])[0].category, 'fragment');
    const { props } = await run('displayWidget', { ...widget, subject });
    const data = props as { first: { id: string }; papers: { id: string }[] };
    assert.equal(data.first.id, relevant);
    assert.deepEqual(data.papers.map(n => n.id), [relevant]);
  }
  await check();
  await run('updateEdge', { ...graph, edge: { ...edge, fromNodeId: relevant, toNodeId: unrelated, direction: 'in' } });
  await check();
});

test('scoped graph props require evidence before any full graph read', async t => {
  const { app, run, call } = await widgetClient(t);
  const graph = await run('createGraph', { title: 'Ornithology' });
  const subject = 'Migratory birds navigate using magnetic fields';
  await run('createNode', { ...graph, node: {
    nodeId: randomUUID(), kind: 'publication', label: subject, properties: {},
  } });
  const map = { graph: true, description: 'Ornithology' };
  const full = await run('createWidget', { ...fixture, inputs: { map } });
  const mixed = await run('createWidget', { ...fixture, inputs: {
    ...fixture.inputs, map: { ...map, description: 'Baroque keyboard concertos' },
  } });
  const reads = t.mock.method(app.get(Graphs), 'find');
  for (const request of [{ ...full, subject: 'Baroque keyboard concertos' }, { ...mixed, subject }]) {
    const result = await call('displayWidget', { ...graph, ...request });
    assert.equal(result.isError, true);
    assert.deepEqual(result.structuredContent, { missingInputs: ['map'] });
  }
  assert.equal(reads.mock.callCount(), 0);
  const selected = await run('displayWidget', { ...graph, ...full });
  assert.deepEqual(selected.props, { map: await run('getGraph', graph) });
  assert.deepEqual((await run('displayWidget', { ...graph, ...full, subject })).props, selected.props);
});

test('different named roles may share one eligible paper in every binding mode', async t => {
  const { run } = await widgetClient(t);
  const subject = 'Magnetic orientation in migratory birds';
  const graph = await run('createGraph', { title: 'Ornithology' });
  const nodeId = randomUUID();
  await run('createNode', { ...graph, node: {
    nodeId, kind: 'publication', label: subject,
    description: 'The primary publication is also the most cited publication', properties: {},
  } });
  const widget = await run('createWidget', { ...fixture, inputs: {
    primary: { nodeType: 'publication', many: false, description: 'Primary publication' },
    mostCited: { nodeType: 'publication', many: false, description: 'Most cited publication' },
  } });
  for (const request of [{ subject }, {}, { ...graph, nodeIds: [nodeId] },
    { ...graph, bindings: { primary: nodeId, mostCited: nodeId } }]) {
    const { props } = await run('displayWidget', { ...widget, ...request });
    const pair = props as Record<string, { id: string }>;
    assert.equal(pair.primary.id, nodeId);
    assert.deepEqual(pair.mostCited, pair.primary);
  }
});

test('a sibling role cannot displace a paraphrase with an explicit denial', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'Magnetic orientation in migratory birds';
  const graph = await run('createGraph', { title: 'Field observations' });
  const primary = { nodeType: 'publication', many: false, description: 'Primary publication' };
  const mostCited = { ...primary, description: 'Most cited publication' };
  const one = await run('createWidget', { ...fixture, inputs: { primary } });
  const both = await run('createWidget', { ...fixture, inputs: { primary, mostCited } });
  const good = randomUUID(), decoy = randomUUID();
  await run('addBatch', { ...graph, nodes: [
    { nodeId: good, kind: 'publication', label: subject, properties: {},
      description: 'The first study in the series is the most frequently referenced.' },
    { nodeId: decoy, kind: 'publication', label: subject + ': replication', properties: {},
      description: 'This publication is neither the primary publication nor the most cited publication.' },
  ], edges: [] });
  const display = async (widget: Record<string, unknown>) =>
    (await run('displayWidget', { ...widget, subject })).props as Record<string, { id: string }>;
  const baseline = await display(one);
  assert.equal(baseline.primary.id, good);
  const pair = await display(both);
  assert.deepEqual(pair.primary, baseline.primary);
  assert.equal(pair.mostCited.id, good);
  await run('deleteNode', { ...graph, id: decoy });
  assert.deepEqual(await display(both), pair);
  await run('updateNode', { ...graph, node: { nodeId: good, kind: 'publication', label: subject,
    description: 'This publication is neither the primary publication nor the most cited publication.', properties: {} } });
  const denied = await call('displayWidget', { ...both, subject });
  assert.equal(denied.isError, true);
  assert.deepEqual(denied.structuredContent, { missingInputs: ['primary', 'mostCited'] });
});

test('cross-language evidence for a role survives a more literal negated alternative', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'Coastal erosion in the Baltic Sea';
  const widget = await run('createWidget', { ...fixture, inputs: {
    reference: { nodeType: 'publication', many: false, description: 'Most cited publication' },
  } });
  for (const [description, denial] of [
    ['Цю статтю цитують частіше за всі інші праці в цій галузі.', 'Це не найбільш цитована публікація.'],
    ['На эту статью ссылаются чаще, чем на любую другую работу в этой области.', 'Это не самая цитируемая публикация.'],
  ]) {
    const graph = await run('createGraph', { title: 'Coastal research' });
    const good = randomUUID();
    await run('addBatch', { ...graph, nodes: [
      { nodeId: good, kind: 'publication', label: subject + ' survey', description, properties: {} },
      { nodeId: randomUUID(), kind: 'publication', label: subject, description: denial, properties: {} },
    ], edges: [] });
    const { props } = await run('displayWidget', { ...widget, ...graph, subject });
    assert.equal((props as { reference: { id: string } }).reference.id, good);
    await run('deleteNode', { ...graph, id: good });
    const denied = await call('displayWidget', { ...widget, ...graph, subject });
    assert.equal(denied.isError, true);
    assert.deepEqual(denied.structuredContent, { missingInputs: ['reference'] });
  }
});

test('unverified roles require explicit resolution without disclosing a widget or props', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'Freshwater algae';
  const graph = await run('createGraph', { title: 'Pond surveys' });
  const ids = [randomUUID(), randomUUID()];
  await run('addBatch', { ...graph, nodes: ids.map((nodeId, i) => ({
    nodeId, kind: 'study', label: subject, description: 'Sampling site ' + i, properties: {},
  })), edges: [] });
  const widget = await run('createWidget', { ...fixture, inputs: {
    winner: { nodeType: 'study', many: false, description: 'Recipient of the research prize' },
  } });
  const result = await call('displayWidget', { ...widget, subject });
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent, { unresolvedInputs: ['winner'] });
  const { props } = await run('displayWidget', { ...graph, ...widget, bindings: { winner: ids[1] } });
  assert.equal((props as { winner: { id: string } }).winner.id, ids[1]);
});

test('a later correction cannot be dropped to make a long record fit the verifier', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'Turbine noise measurements';
  const graph = await run('createGraph', { title: 'Engineering' });
  await run('createNode', { ...graph, node: {
    nodeId: randomUUID(), kind: 'dataset', label: subject, properties: {},
    description: 'Peer reviewed dataset. ' + 'Calibration record. '.repeat(600) +
      'Correction: this dataset has never undergone peer review.',
  } });
  const widget = await run('createWidget', { ...fixture, inputs: {
    reference: { nodeType: 'dataset', many: false, description: 'Peer reviewed dataset' },
  } });
  const result = await call('displayWidget', { ...widget, subject });
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent, { unresolvedInputs: ['reference'] });
});

test('unavailable or remote verifiers receive no records, and invented quotes do not bind', async t => {
  const { run, call } = await widgetClient(t);
  const subject = 'River restoration';
  const graph = await run('createGraph', { title: 'Water' });
  const nodeId = randomUUID();
  await run('createNode', { ...graph, node: { nodeId, kind: 'study', label: subject, properties: {} } });
  const widget = await run('createWidget', { ...fixture, inputs: {
    item: { nodeType: 'study', many: false, description: 'Original study' },
  } });
  const transport = globalThis.fetch;
  let mode = '', sent = 0;
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    const url = String(args[0]);
    if (!url.startsWith('http://127.0.0.1:11434/')) return transport(...args);
    if (url.endsWith('/api/tags')) {
      if (mode === 'offline') throw new Error('Connection refused');
      return Response.json({ models: [{ name: 'gemma4:12b', ...(mode === 'cloud' && { remote_model: 'remote' }) }] });
    }
    sent++;
    return Response.json({ model: 'gemma4:12b', done: true, done_reason: 'stop',
      message: { content: JSON.stringify({ decision: 'supported', evidence: 'Original study' }) } });
  });
  for (mode of ['offline', 'cloud', 'invented']) {
    const result = await call('displayWidget', { ...widget, subject });
    assert.equal(result.isError, true);
    assert.deepEqual(result.structuredContent, { unresolvedInputs: ['item'] });
    assert.equal(sent, mode === 'invented' ? 1 : 0);
  }
  mode = 'offline';
  await run('displayWidget', { ...widget, ...graph, nodeIds: [nodeId] });
  await run('displayWidget', { ...widget, ...graph, bindings: { item: nodeId } });
  assert.equal(sent, 1);
});

test('a paraphrase can establish a role independently of a literal denial', async t => {
  const { run } = await widgetClient(t);
  const subject = 'Historic lighthouse photographs';
  const role = 'Released into the public domain';
  const graph = await run('createGraph', { title: 'Image catalogue' });
  const eligible = randomUUID(), restricted = randomUUID();
  await run('addBatch', { ...graph, nodes: [
    { nodeId: restricted, kind: 'collection', label: subject, properties: {},
      description: 'These photographs were not released into the public domain. The photographer reserves all rights.' },
    { nodeId: eligible, kind: 'collection', label: subject + ' archive', properties: {},
      description: 'The photographer dedicated all images to the public domain under CC0.' },
  ], edges: [] });
  const widget = await run('createWidget', { ...fixture, inputs: {
    archive: { nodeType: 'collection', many: false, description: role },
  } });
  const check = async () => {
    const { props } = await run('displayWidget', { ...widget, subject });
    assert.equal((props as { archive: { id: string } }).archive.id, eligible);
  };
  await check();
  // Exact title match, but the record itself retracts that claim.
  const query = subject + ' ' + role;
  await run('updateNode', { ...graph, node: {
    nodeId: restricted, kind: 'collection', label: query, properties: {},
    description: 'Correction: the title is wrong. The photographer refused to release any photographs into the public domain.',
  } });
  const { results } = await run('search', { ...graph, query, category: 'node', kind: 'collection' });
  assert.equal((results as { id: string }[])[0].id, restricted);
  await check();
});
