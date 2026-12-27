import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { start } from './main';
import type { SearchQuery } from './operations/search';
import { MemoryStorage } from './testing/memory.storage';
import { GraphOperations } from './operations/graph';
import { loadKgGraph } from './testing/load-kg-graph';
import biology from './testing/fixtures/biology.json';

const query = 'What do we have on cellular ageing in yeast?';
const paraphrase = 'Studies on senescence of Saccharomyces cells';
const inputs = {
  papers: { nodeType: 'publication', many: true, description: query },
  paper: { nodeType: 'publication', many: false, description: paraphrase },
  topic: { nodeType: 'topic', many: false, description: query },
  source: { kind: 'graph', description: paraphrase },
};

test('kg/1 importer checks identity and references and respects edge direction', () => {
  const load = (changes: object) => loadKgGraph('demo', { ...biology, ...changes });
  assert.throws(() => load({ meta: { schema: 'kg/2', title: 'Test' } }));
  assert.throws(() => load({ nodes: [...biology.nodes, biology.nodes[0]] }), /Duplicate/);
  assert.throws(() => load({ edges: [{ from: 'T1', to: 'missing' }] }), /endpoint/);
  assert.deepEqual(load({}).nodes.map(n => n.links), [[], [], ['P1']]);
  assert.deepEqual(load({ edges: [{ from: 'T1', to: 'P1', dir: 'out' }] })
    .nodes.map(n => n.links), [['T1'], [], []]);
});

test('MCP and web agree on dummy search results and named inputs', async t => {
  const app = await start(false, 0);
  const base = await app.getUrl();
  const client = new Client({ name: 'discovery-test', version: '1' });
  t.after(async () => { await client.close(); await app.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const post = (path: string, data: object) => fetch(base + '/api/graphs/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  async function both(name: string, path: string, args: Record<string, unknown>) {
    const response = await post(path, args);
    assert.equal(response.status, 200);
    const result = await response.json();
    const mcp = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
    assert.deepEqual(mcp.structuredContent, result);
    return result;
  }
  for (const subject of [query, paraphrase]) {
    const result = await both('searchGraphs', 'search', { query: subject, nodeType: 'publication' });
    assert.equal(result.graphs[0].graphId, 'biology');
    assert.deepEqual(result.fragments[0].edge, biology.edges[0]);
    assert.equal(result.nodes[0].node.id, 'P1');
    assert.ok(result.nodes[0].score > result.nodes[1].score);
    assert.deepEqual(result.nodes.slice(1).map((h: { node: { id: string } }) => h.node.id).sort(), ['P2', 'P3']);
    for (const hits of Object.values(result) as { evidence: unknown[] }[][])
      for (const hit of hits) assert.ok(hit.evidence.length);
  }
  const { props, missing } = await both('resolveInputs', 'resolve-inputs', { inputs });
  assert.deepEqual(missing, []);
  assert.equal(props.source.graphId, 'biology');
  assert.deepEqual(props.source.edges, biology.edges);
  assert.equal(props.topic.id, 'T1');
  assert.equal(props.paper.id, 'P1');
  assert.deepEqual(props.papers, [props.paper]);
  const list = await both('resolveInputs', 'resolve-inputs', {
    inputs: { papers: { ...inputs.papers, description: 'yeast' } },
  });
  assert.equal(list.props.papers.length, 2);
  const scoped = await both('searchGraphs', 'search', { graphId: 'materials', query });
  assert.equal(scoped.nodes.length, 1);
  assert.equal(scoped.nodes[0].node.id, 'P3');
  assert.deepEqual(scoped.fragments, []);
  const empty = await both('resolveInputs', 'resolve-inputs', {
    graphId: 'materials', inputs: { topic: inputs.topic,
      papers: { ...inputs.papers, description: 'quantum optics' },
      source: { kind: 'graph', description: 'biology' } },
  });
  assert.deepEqual(empty.props, { topic: null, papers: [], source: null });
  assert.deepEqual(empty.missing.sort(), ['papers', 'source', 'topic']);
  assert.equal((await post('search', { query, graphId: ' ' })).status, 400);
});

test('discovery cannot expand caller grants, even through a graph input', async t => {
  const app = await start(true, 0);
  t.after(() => app.close());
  const graph = app.get(GraphOperations);
  const caller = { userId: 'limited', grants: [{ graphId: 'materials', permission: 'read' as const }] };
  assert.deepEqual(await graph.search(caller, { graphId: 'biology', query }),
    { graphs: [], fragments: [], nodes: [] });
  const result = await graph.resolveInputs(caller, {
    inputs: { source: { kind: 'graph', description: 'biology' } },
  });
  assert.deepEqual(result, { props: { source: null }, missing: ['source'] });
});

test('search provider receives authorized IDs and binding intent independently of storage', async () => {
  const calls: SearchQuery[] = [];
  const node = loadKgGraph('demo', biology).nodes[0];
  const graph = new GraphOperations(new MemoryStorage(new Map()), {
    async search(request) {
      calls.push(request);
      return { graphs: [], fragments: [], nodes: [{ node, score: 1, evidence: [{ field: 'title' }] }] };
    },
  });
  const caller = { userId: 'reader', grants: [{ graphId: 'demo', permission: 'read' as const }] };
  await graph.search(caller, { query, graphId: 'denied' });
  await graph.search(caller, { query });
  const result = await graph.resolveInputs(caller, { inputs: { papers: inputs.papers } });
  assert.deepEqual(result, { props: { papers: [node] }, missing: [] });
  assert.deepEqual(calls, [
    { graphIds: ['demo'], query, nodeType: undefined, purpose: 'discovery' },
    { graphIds: ['demo'], query, nodeType: 'publication', purpose: 'binding' },
  ]);
});
