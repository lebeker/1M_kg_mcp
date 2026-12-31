import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Graphs } from './storage/dgraph/graphs';
import { Edges } from './storage/dgraph/edges';
import { Nodes } from './storage/dgraph/nodes';
import { query as dql, request } from './storage/dgraph/client';
import { searchRequest } from './models/search';
import { start } from './main';
import { Memberships } from './storage/dgraph/memberships';
import { SearchIndex } from './storage/dgraph/search';

async function clients(t: TestContext) {
  const owner = { userId: randomUUID() }, viewer = { userId: randomUUID() };
  const app = await start(false, 0, owner);
  const restricted = await start(false, 0, viewer);
  const base = await app.getUrl();
  const client = new Client({ name: 'discovery-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); await restricted.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    return result.structuredContent as Record<string, unknown>;
  }
  async function search(args: Record<string, string>, url = base) {
    const start = performance.now();
    const response = await fetch(url + '/api/search?' + new URLSearchParams(args));
    assert.equal(response.status, 200);
    const data = await response.json();
    t.diagnostic(JSON.stringify([args, Math.round(performance.now() - start),
      data.results.map((r: { evidence: { title: string }; score: number }) => [r.evidence.title, r.score.toFixed(3)])]));
    if (url === base) assert.deepEqual(await call('search', args), data);
    return data;
  }
  return { owner, viewer, app, restricted, base, call, search };
}

test('kg/1 discovery through both clients follows grants, revisions and rebuilds', async t => {
  const { owner, viewer, app, restricted, base, call, search } = await clients(t);
  const query = 'How do birds navigate during migration?';
  const [a, b, c, d] = Array.from({ length: 4 }, () => randomUUID());
  const link = 'https://example.org/field-notes';
  const { graphId } = await call('importGraph', { document: {
    meta: { title: 'Field observations', schema: 'kg/1', app: 'viewer' },
    nodes: [
      { id: a, kind: 'study', label: 'Magnetic orientation', desc: 'Migratory songbirds sense Earth’s magnetic field to find their way.', link },
      { id: b, kind: 'species', label: 'European robin' },
      { id: c, kind: 'study', label: 'Seasonal bird migration', desc: 'Birds change their diet before migration.' },
      { id: d, kind: 'study', label: 'Volcanic lava flows' },
    ],
    edges: [{ from: a, to: b, label: 'studies', dir: 'out' }, { from: c, to: b, label: 'studies' }],
  } }) as { graphId: string };
  const scoped = { query, graphId, category: 'fragment' };
  const first = await search(scoped);
  assert.equal(first.results[0].evidence.nodeId, a);
  assert.equal(first.results[0].evidence.relation, 'studies');
  assert.equal(first.results[0].evidence.targetId, b);
  const record = await call('getNode', { id: a, graphId });
  assert.deepEqual(record, await (await fetch(base + '/api/graphs/' + graphId + '/nodes/' + a)).json());
  assert.equal((record.node as { properties: { link: string } }).properties.link, link);
  const { graphId: other } = await call('createGraph', { title: query });
  await call('addBatch', { graphId: other, nodes: [
    { nodeId: a, label: query, kind: 'study', properties: {} },
    { nodeId: b, label: 'Bird navigation', kind: 'species', properties: {} },
  ], edges: [{ edgeId: randomUUID(), fromNodeId: a, toNodeId: b, type: 'topic', label: '', direction: 'out', properties: {} }] });
  assert.equal((await search({ query, category: 'fragment' })).results[0].graphId, other);
  assert.deepEqual(await search(scoped), first);
  assert.equal((await search({ query, category: 'graph' })).results[0].graphId, other);
  const empty = { results: [], nextOffset: null };
  assert.deepEqual(await search({ ...scoped, kind: 'painting' }), empty);
  assert.deepEqual(await search({ query: 'Baroque keyboard concertos' }), empty);
  assert.equal((await search({ graphId, query: 'molten rock from a volcano', kind: 'study' })).results[0].id, d);
  const page = await call('search', { query, pageSize: 1 });
  assert.equal(page.nextOffset, 1);
  const second = await call('search', { query, pageSize: 1, offset: page.nextOffset });
  assert.notDeepEqual(page.results, second.results);
  assert.deepEqual(second, await (await fetch(base + '/api/search?' +
    new URLSearchParams({ query, pageSize: '1', offset: '1' }))).json());
  const url = await restricted.getUrl();
  const grants = app.get(Memberships);
  await grants.grant(owner.userId, { ...viewer, graphId, role: 'viewer' });
  assert.deepEqual(await search({ query, category: 'fragment' }, url), first);
  assert.deepEqual(await search({ query, graphId: String(other) }, url), empty);
  await grants.revoke(owner.userId, graphId, viewer.userId);
  assert.deepEqual(await search({ query }, url), empty);
  await call('updateNode', { graphId, node: { nodeId: a, kind: 'study', label: 'Ceramic glaze', properties: {} } });
  assert.equal((await search(scoped)).results[0].evidence.nodeId, c);
  await call('deleteNode', { graphId, id: c });
  assert.deepEqual(await search(scoped), empty);
  await call('deleteGraph', { graphId: other });
  await app.get(SearchIndex).rebuild(owner.userId);
  assert.deepEqual(await search(scoped), empty);
  assert.deepEqual(await search({ query, graphId: String(other) }), empty);
  assert.equal((await search({ query: 'Ceramic glaze' })).results[0].id, a);
  assert.equal((await fetch(base + '/api/search?query=x&pageSize=0')).status, 400);
});

test('native search scopes before scoring, breaks boundary ties and refreshes fragment links', async t => {
  const userId = randomUUID(), graphId = randomUUID();
  const app = await start(true, 0, {userId});
  t.after(() => app.close());
  const store = app.get(SearchIndex);
  const title = 'Northern lights';
  const nodes = Array.from({length: 6}, (_, i) => ({
    nodeId: randomUUID(), kind: i === 0 ? 'event' : 'study', label: title, properties: {},
  }));
  const edge = { edgeId: randomUUID(), fromNodeId: nodes[0].nodeId, toNodeId: nodes[1].nodeId,
    type: 'observes', label: 'records', direction: 'out' as const, properties: {} };
  const graph = { graphId, title, description: '', properties: {}, nodes, edges: [edge] };
  await app.get(Graphs).create(userId, graph);
  const find = (args: object) => store.search(userId, searchRequest.parse({ graphId, query: title, ...args }));
  const ids = nodes.map(n => n.nodeId).sort();
  for (const offset of [0,2,4]) {
    const page = await find({category:'node', offset, pageSize:2});
    assert.deepEqual(page.results.map(h => h.id), ids.slice(offset,offset+2));
    assert.equal(page.nextOffset, offset === 4 ? null : offset+2);
  }
  const fragments = {category:'fragment',kind:'event'};
  assert.equal((await find(fragments)).results[0].id, edge.edgeId);
  assert.deepEqual(await find({kind:'no match'}), {results:[],nextOffset:null});
  const moved = {...edge, type:'mentions', fromNodeId:nodes[2].nodeId, toNodeId:nodes[3].nodeId};
  await app.get(Edges).update(userId, graphId, moved);
  await app.get(Nodes).delete(userId, graphId, nodes[0].nodeId);
  assert.deepEqual((await find(fragments)).results, []);
  const hit = (await find({category:'fragment',kind:'study'})).results[0];
  assert.deepEqual(hit.evidence, { title:'Northern lights · records · Northern lights', excerpt:'',
    nodeId:moved.fromNodeId, targetId:moved.toNodeId, relation:'mentions', direction:'out' });
  const vectors = () => dql<{items:{uid:string}[]}>(`{
    var(func:eq(kg.graphId,"${graphId}")) { n as ~kg.memberOf f as ~kg.fragmentOf g as uid }
    var(func:uid(g,n,f)) { p as kg.passages }
    items(func:uid(p)) @filter(has(kg.embedding)) {uid}
  }`);
  const {items} = await vectors();
  assert.equal(items.length, 8);
  await app.get(Graphs).delete(userId,graphId);
  assert.deepEqual(await dql(`{old(func:uid(${items.map(r=>r.uid).join(',')}))
    @filter(has(kg.embedding) OR has(kg.fragmentOf) OR has(kg.vectorHash)) {uid}}`),{old:[]});
});

test('kg/1 multilingual retrieval, long findings, identifiers and edge facets survive an index upgrade', async t => {
  const { call, search, base } = await clients(t);
  const [a, b, c, yes, no] = Array.from({ length: 5 }, () => randomUUID());
  const prefix = 'The archive includes field notes and a detailed list of instruments. '.repeat(15);
  const tail = 'Underwater microphones recorded whale songs across the Pacific Ocean.';
  const doi = '10.1234/exp.028';
  const evidence = 'Зразки містять сліди вулканічного попелу.';
  const document = {
    meta: { schema: 'kg/1', title: 'Expedition archive', app: 'viewer' },
    nodes: [
      { id: a, kind: 'publication', label: 'Report', desc: prefix + tail, doi },
      { id: b, kind: 'publication', label: 'Report', desc: prefix + 'Бджоли переносять пилок між квітами.', doi: '10.1234/exp.029' },
      { id: c, kind: 'publication', label: 'Наблюдения', desc: 'Солнечные панели превращают свет в электричество.' },
    ],
    edges: [
      { id: yes, from: a, to: c, type: 'supports', label: 'review', dir: 'in', evidence, confidence: 0.9 },
      { id: no, from: a, to: c, type: 'contradicts', label: 'review', dir: 'out', evidence: 'Річні кільця дерев', confidence: 0.1 },
    ],
  };
  const { graphId } = await call('importGraph', { document }) as { graphId: string };
  const { roots: [root] } = await dql<{ roots: {uid: string; revision: string}[] }>(
    `{ roots(func:eq(kg.graphId,"${graphId}")) { uid revision: kg.revision } }`);
  await request('/mutate?commitNow=true', { set: [{ uid: root.uid, 'kg.vectorHash': 'legacy',
    'kg.embedding': '[1,0]', 'kg.searchVersion': 'Xenova/all-MiniLM-L6-v2@751bff37182d3f1213fa05d7196b954e230abad9:q8:1:' + root.revision }] });
  for (const [query, expected] of [
    ['Whale songs in the ocean', a], ['Пісні китів в океані', a], ['Песни китов в океане', a],
    ['Bees pollinate flowers', b], ['Бджоли запилюють квіти', b], ['Пчёлы опыляют цветы', b],
    ['Solar panels generate electricity', c], ['Сонячні панелі виробляють електроенергію', c],
    ['Солнечные панели вырабатывают электричество', c], [doi, a],
  ]) {
    const { results } = await search({ graphId, query, category: 'node' });
    assert.equal(results[0]?.id, expected, query);
    assert.ok(results[0].evidence.excerpt.length <= 600);
    if (query === doi) assert.ok(results[0].evidence.excerpt.includes(doi));
    else if (expected === a) assert.ok(results[0].evidence.excerpt.includes('whale'));
  }
  assert.deepEqual(await dql(`{old(func:uid(${root.uid})) @filter(has(kg.embedding)) {uid}}`), { old: [] });
  for (const query of ['Medieval chess tournaments', 'Середньовічні шахові турніри', 'Средневековые шахматные турниры'])
    assert.deepEqual((await search({ graphId, query })).results, []);
  const fragment = { graphId, category: 'fragment', query: 'volcanic ash in the samples' };
  const hit = (await search(fragment)).results[0];
  assert.equal(hit.id, yes);
  assert.ok(hit.evidence.excerpt.includes('попелу'));
  assert.equal(hit.evidence.direction, 'in');
  assert.equal((await search({ ...fragment, query: 'contradicts out' })).results[0].id, no);
  assert.equal((await search({ ...fragment, query: 'supports in' })).results[0].id, yes);
  const { edge } = await call('getEdge', { graphId, id: yes }) as {edge: object};
  await call('updateEdge', { graphId, edge: { ...edge, properties: { evidence: 'Морські черепахи відкладають яйця' } } });
  assert.deepEqual((await search(fragment)).results, []);
  assert.equal((await search({ ...fragment, query: 'Sea turtles lay eggs' })).results[0].id, yes);
  const { node } = await call('getNode', { graphId, id: a }) as {node: {description: string}};
  assert.equal(node.description, prefix + tail);
  const article = { nodeId: a, label: 'Report', kind: 'publication', description: node.description,
    properties: { doi: '10.4567/atlas' } };
  await call('updateNode', { graphId, node: article });
  assert.equal((await search({ graphId, query: '10.4567/atlas', category: 'node' })).results[0].id, a);
  await call('updateNode', { graphId, node: { ...article, description: prefix + 'Scientists mapped the lunar surface.' } });
  assert.equal((await search({ graphId, query: 'Scientists mapped the lunar surface.', category: 'node' })).results[0].id, a);
  assert.deepEqual((await search({ graphId, query: 'Whale songs in the ocean', category: 'node' })).results, []);
  const overview = await (await fetch(base + '/api/graphs/' + graphId + '/overview')).json();
  assert.deepEqual(overview, await call('getGraphOverview', { graphId }));
});
