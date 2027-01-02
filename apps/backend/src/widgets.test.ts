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
  const scoped = await client.callTool({ name: 'findWidgetInputs', arguments: {
    widgetId: result.structuredContent?.widgetId, graphId: materials, subject: 'Ageing of steel components',
  } });
  assert.deepEqual(CallToolResultSchema.parse(scoped).structuredContent?.missingInputs, ['papers']);
  assert.doesNotMatch(JSON.stringify(scoped.structuredContent), /Tracks changes in steel/);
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
  async function find(args: Record<string, unknown>) {
    const data = await run('findWidgetInputs', args);
    for (const key of ['code', 'props', 'bindings', 'graphId']) assert.ok(!(key in data));
    return data as {
      inputs: Record<string, { query: string; spec: unknown; candidates: {
        id: string; graphId: string; category: string; evidence: { title: string; excerpt: string };
        context: { descriptionStart: string; descriptionEnd?: string; descriptionOmitted: boolean; hasProperties: boolean };
      }[] }>;
      missingInputs: string[]; nextOffset: number | null;
    };
  }
  return { app, base, run, call, find };
}

test('discover and display the same private widget by selection and subject', async t => {
  const { base, run, call, find } = await widgetClient(t);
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
  const topic = { nodeType: 'topic', many: false, typeOnly: true, description: 'Selected topic' };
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
  const ranked = (await find({ ...widget, subject })).inputs.papers;
  assert.deepEqual(ranked.spec, fixture.inputs.papers);
  const [paper] = ranked.candidates;
  assert.equal(paper.id, P1);
  assert.match(paper.evidence.title, /lifespan/);
  assert.deepEqual(await papers({ graphId: paper.graphId, bindings: { papers: [paper.id] } }), [P1]);
  const scoped = await find({ ...widget, subject, ...steel });
  assert.deepEqual(scoped.inputs.papers.candidates.map(c => c.id), [P3]);
  const [selectedTopic] = (await find({ ...single, subject })).inputs.topic.candidates;
  assert.equal(selectedTopic.id, T1);
  const { props } = await run('displayWidget', { ...single, graphId: selectedTopic.graphId, bindings: { topic: selectedTopic.id } });
  assert.equal((props as { topic: { id: string } }).topic.id, T1);
  const [match] = (await find(full)).inputs.map.candidates;
  const graph = await run('displayWidget', { ...full, graphId: match.graphId });
  assert.deepEqual(graph.props, { map: await run('getGraph', { graphId }) });
  const mixed = await run('createWidget', { ...fixture, inputs: { ...fixture.inputs, topic } });
  const fragment = await run('displayWidget', { ...mixed, graphId, nodeIds: [T1, P1] });
  assert.deepEqual(fragment.props, { ...props as object, ...((await run('displayWidget', { ...widget, ...selection })).props as object) });
  assert.deepEqual((await find({ ...mixed, subject, ...steel })).missingInputs, ['topic']);
  const missing = await call('displayWidget', { ...mixed, ...steel, bindings: { papers: [P3] } });
  assert.equal(missing.isError, true);
  assert.deepEqual(missing.structuredContent, { missingInputs: ['topic'] });
  assert.equal((await call('displayWidget', { ...selection, ...widget, subject })).isError, true);
});

test('direct selections never assign opposite roles by order or assume a shared record', async t => {
  const { base, run, call } = await widgetClient(t);
  const graph = await run('createGraph', { title: 'Evidence' });
  await run('addBatch', { ...graph, nodes: [
    { nodeId: P1, kind: 'publication', label: 'Trial supports the treatment', properties: {} },
    { nodeId: P2, kind: 'publication', label: 'Trial contradicts the treatment', properties: {} },
  ], edges: [] });
  const role = (description: string) => ({ nodeType: 'publication', many: false, description });
  const widget = await run('createWidget', { ...fixture, inputs: {
    supports: role('Evidence supporting a treatment'),
    contradicts: role('Evidence contradicting a treatment'),
  } });
  assert.deepEqual(((await run('listWidgets', {})).widgets as { widgetId: string }[]).map(w => w.widgetId), [widget.widgetId]);
  for (const nodeIds of [[P1, P2], [P2, P1], [P1]]) {
    const selection = { ...graph, nodeIds };
    const result = await call('displayWidget', { ...widget, ...selection });
    assert.equal(result.isError, true);
    assert.deepEqual(result.structuredContent, { unresolvedInputs: ['contradicts', 'supports'] });
    assert.deepEqual(await run('listWidgets', selection), { widgets: [] });
    const query = new URLSearchParams({ graphId: String(graph.graphId), nodeIds: nodeIds.join(',') });
    assert.deepEqual(await (await fetch(base + '/api/widgets?' + query)).json(), { widgets: [] });
    if (nodeIds.length === 2) {
      const records = await Promise.all(nodeIds.map(async id => (await run('getNode', { ...graph, id })).node as { label: string }));
      const bindings = {
        supports: nodeIds[records.findIndex(n => n.label.includes('supports'))],
        contradicts: nodeIds[records.findIndex(n => n.label.includes('contradicts'))],
      };
      const { props } = await run('displayWidget', { ...widget, ...graph, bindings });
      const pair = props as Record<string, { id: string }>;
      assert.equal(pair.supports.id, P1);
      assert.equal(pair.contradicts.id, P2);
    }
  }
});

test('direct display requires a type-only declaration and unambiguous cardinality', async t => {
  const { run, call } = await widgetClient(t);
  const graph = await run('createGraph', { title: 'Papers' });
  await run('addBatch', { ...graph, nodes: [P1, P2].map(nodeId => ({
    nodeId, kind: 'publication', label: nodeId, properties: {},
  })), edges: [] });
  const single = { nodeType: 'publication', many: false, typeOnly: true, description: 'Selected paper' };
  const create = (inputs: object) => run('createWidget', { ...fixture, inputs });
  const simple = await create({ paper: single });
  const one = { ...graph, nodeIds: [P1] };
  const two = { ...graph, nodeIds: [P2, P1] };
  const { props } = await run('displayWidget', { ...simple, ...one });
  assert.equal((props as { paper: { id: string } }).paper.id, P1);
  const list = await create(fixture.inputs);
  const ordered = await run('displayWidget', { ...list, ...two });
  assert.deepEqual((ordered.props as { papers: { id: string }[] }).papers.map(p => p.id), two.nodeIds);
  for (const many of [true, false]) {
    const role = await create({ winners: { nodeType: 'publication', many, description: 'Prize winners' } });
    const result = await call('displayWidget', { ...role, ...one });
    assert.deepEqual(result.structuredContent, { unresolvedInputs: ['winners'] });
  }
  const multiple = await call('displayWidget', { ...simple, ...two });
  assert.deepEqual(multiple.structuredContent, { unresolvedInputs: ['paper'] });
  const repeated = await create({ left: single, right: single });
  const reused = await call('displayWidget', { ...repeated, ...one });
  assert.deepEqual(reused.structuredContent, { unresolvedInputs: ['left', 'right'] });
  assert.deepEqual((await run('listWidgets', two)).widgets, [
    { ...list, name: fixture.name, inputs: fixture.inputs, dependencies: fixture.dependencies },
  ]);
});

test('same-kind roles use distinct evidence and report an unsupported role', async t => {
  const { run, call, find } = await widgetClient(t);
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
  const { inputs } = await find({ ...widget, subject });
  assert.notEqual(inputs.supports.query, inputs.contradicts.query);
  const supports = inputs.supports.candidates.find(c => c.evidence.title.startsWith('Trial supports'));
  const contradicts = inputs.contradicts.candidates.find(c => c.evidence.title.startsWith('Evidence contradicting'));
  assert.ok(supports && contradicts);
  const { props } = await run('displayWidget', { ...widget, graphId: supports.graphId,
    bindings: { supports: supports.id, contradicts: contradicts.id } });
  const pair = props as Record<string, { id: string }>;
  assert.equal(pair.supports.id, positive);
  assert.equal(pair.contradicts.id, negative);
  await run('deleteNode', { ...graph, id: negative });
  const remaining = await find({ ...widget, subject });
  assert.ok(remaining.inputs.contradicts.candidates.every(c => c.id !== negative));
  const missing = await call('displayWidget', { ...widget, ...graph, bindings: { supports: supports.id } });
  assert.equal(missing.isError, true);
  assert.deepEqual(missing.structuredContent, { missingInputs: ['contradicts'] });
});

test('same-kind fragment order cannot promote an unrelated endpoint for single or list inputs', async t => {
  const { run, find } = await widgetClient(t);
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
    const { inputs } = await find({ ...widget, subject });
    const [first] = inputs.first.candidates;
    assert.equal(first.category, 'node');
    assert.equal(first.id, relevant);
    const papers = inputs.papers.candidates.map(c => c.id);
    const { props } = await run('displayWidget', { ...widget, graphId: first.graphId, bindings: { first: first.id, papers } });
    const data = props as { first: { id: string }; papers: { id: string }[] };
    assert.equal(data.first.id, relevant);
    assert.deepEqual(data.papers.map(n => n.id), [relevant]);
  }
  await check();
  await run('updateEdge', { ...graph, edge: { ...edge, fromNodeId: relevant, toNodeId: unrelated, direction: 'in' } });
  await check();
});

test('scoped graph props require evidence before any full graph read', async t => {
  const { app, run, call, find } = await widgetClient(t);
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
    const result = await find({ ...graph, ...request });
    assert.deepEqual(result.missingInputs, ['map']);
    assert.equal((await call('displayWidget', { ...graph, ...request })).isError, true);
  }
  assert.equal(reads.mock.callCount(), 0);
  const selected = await run('displayWidget', { ...graph, ...full });
  assert.deepEqual(selected.props, { map: await run('getGraph', graph) });
  const [candidate] = (await find({ ...graph, ...full, subject })).inputs.map.candidates;
  assert.equal(candidate.graphId, graph.graphId);
  assert.ok('roleMatch' in candidate);
});

test('different named roles may share one eligible paper in every binding mode', async t => {
  const { run, find } = await widgetClient(t);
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
  for (const query of [{ subject }, {}]) {
    const { inputs } = await find({ ...widget, ...query });
    for (const input of Object.values(inputs)) assert.equal(input.candidates[0].id, nodeId);
  }
  const { props } = await run('displayWidget', {
    ...widget, ...graph, bindings: { primary: nodeId, mostCited: nodeId },
  });
  const pair = props as Record<string, { id: string }>;
  assert.equal(pair.primary.id, nodeId);
  assert.deepEqual(pair.mostCited, pair.primary);
});

test('a sibling role cannot displace a paraphrase with an explicit denial', async t => {
  const { run, call, find } = await widgetClient(t);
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
  const baseline = (await find({ ...one, subject })).inputs.primary;
  const { inputs } = await find({ ...both, subject });
  assert.deepEqual(inputs.primary, baseline);
  for (const role of Object.values(inputs)) {
    assert.match(role.candidates.find(c => c.id === decoy)!.context.descriptionStart, /neither/);
    assert.match(role.candidates.find(c => c.id === good)!.context.descriptionStart, /first study/);
  }
  const { props } = await run('displayWidget', { ...both, ...graph, bindings: { primary: good, mostCited: good } });
  const pair = props as Record<string, unknown>;
  assert.deepEqual(pair.primary, pair.mostCited);
  assert.equal((await call('displayWidget', { ...both, subject })).isError, true);
});

test('cross-language evidence for a role survives a more literal negated alternative', async t => {
  const { run, find } = await widgetClient(t);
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
    const { inputs } = await find({ ...widget, ...graph, subject });
    const candidates = inputs.reference.candidates;
    assert.ok(candidates.some(c => c.context.descriptionStart === denial));
    const choice = candidates.find(c => c.context.descriptionStart === description)!;
    const { props } = await run('displayWidget', { ...widget, graphId: choice.graphId, bindings: { reference: choice.id } });
    assert.equal((props as { reference: { id: string } }).reference.id, good);
    await run('deleteNode', { ...graph, id: good });
    const remaining = await find({ ...widget, ...graph, subject });
    assert.deepEqual(remaining.inputs.reference.candidates.map(c => c.context.descriptionStart), [denial]);
  }
});

test('unverified roles require explicit resolution without disclosing a widget or props', async t => {
  const { run, call, find } = await widgetClient(t);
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
  assert.equal(result.structuredContent, undefined);
  const page = await find({ ...widget, subject });
  assert.equal(page.inputs.winner.candidates.length, 2);
  const { props } = await run('displayWidget', { ...graph, ...widget, bindings: { winner: ids[1] } });
  assert.equal((props as { winner: { id: string } }).winner.id, ids[1]);
});

test('long descriptions expose early evidence, later corrections and a full record lookup', async t => {
  const { run, find } = await widgetClient(t);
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
  const [hit] = (await find({ ...widget, subject })).inputs.reference.candidates;
  assert.match(hit.context.descriptionStart, /^Peer reviewed/);
  assert.ok(hit.context.descriptionOmitted);
  assert.match(hit.context.descriptionEnd!, /never undergone peer review/);
  const { node } = await run('getNode', { graphId: hit.graphId, id: hit.id });
  assert.match((node as { description: string }).description, /Correction:/);
});

test('a paraphrase can establish a role independently of a literal denial', async t => {
  const { run, find } = await widgetClient(t);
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
    const { inputs } = await find({ ...widget, subject });
    const selected = inputs.archive.candidates.find(c => c.context.descriptionStart.includes('CC0'))!;
    const { props } = await run('displayWidget', { ...widget, graphId: selected.graphId, bindings: { archive: selected.id } });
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

test('an exact hit in an incomplete graph does not hide a lower-ranked complete graph', async t => {
  const { run, find, call } = await widgetClient(t);
  const subject = 'Magnetic orientation in migratory birds';
  const complete = await run('createGraph', { title: 'Field work' });
  const partial = await run('createGraph', { title: 'Follow-up' });
  const paper = randomUUID(), topic = randomUUID(), decoy = randomUUID();
  await run('addBatch', { ...complete, nodes: [
    { nodeId: paper, label: subject, kind: 'publication', properties: { appendix: 'Appendix text. '.repeat(520) },
      description: 'The first study in the series is the most frequently referenced.' },
    { nodeId: topic, label: subject, kind: 'topic', properties: {} },
  ], edges: [] });
  await run('createNode', { ...partial, node: {
    nodeId: decoy, label: subject + ' Primary publication', kind: 'publication', properties: {},
    description: 'This publication is neither the primary publication nor the most cited publication.',
  } });
  const primary = { nodeType: 'publication', many: false, description: 'Primary publication' };
  const solo = await run('createWidget', { ...fixture, inputs: { primary } });
  const both = await run('createWidget', { ...fixture, inputs: {
    primary, topic: { nodeType: 'topic', many: false, description: subject },
  } });
  const baseline = await find({ ...solo, subject });
  const all = await find({ ...both, subject });
  assert.deepEqual(all.inputs.primary, baseline.inputs.primary);
  assert.deepEqual(all.inputs.primary.candidates.map(c => c.id), [decoy, paper]);
  const first = await find({ ...both, subject, pageSize: 1 });
  assert.equal(first.nextOffset, 1);
  assert.match(first.inputs.primary.candidates[0].context.descriptionStart, /neither/);
  const next = await find({ ...both, subject, pageSize: 1, offset: first.nextOffset });
  assert.equal(next.nextOffset, null);
  const [chosen] = next.inputs.primary.candidates;
  assert.equal(chosen.graphId, complete.graphId);
  assert.ok(chosen.context.hasProperties);
  assert.match(chosen.context.descriptionStart, /first study/);
  assert.doesNotMatch(JSON.stringify(chosen), /Appendix text/);
  const companion = first.inputs.topic.candidates.find(c => c.graphId === chosen.graphId)!;
  const bindings = { primary: chosen.id, topic: companion.id };
  const { props } = await run('displayWidget', { ...both, graphId: chosen.graphId, bindings });
  const pair = props as Record<string, { id: string }>;
  assert.equal(pair.primary.id, paper);
  assert.equal(pair.topic.id, topic);
  const limited = await find({ ...both, ...partial, subject });
  assert.deepEqual(limited.missingInputs, ['topic']);
  assert.deepEqual(limited.inputs.primary.candidates.map(c => c.id), [decoy]);
  assert.equal((await call('displayWidget', { ...both, ...partial, bindings })).isError, true);
  await run('deleteNode', { ...complete, id: paper });
  assert.equal((await call('displayWidget', { ...both, ...complete, bindings })).isError, true);
});
