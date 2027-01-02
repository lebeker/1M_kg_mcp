import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { start } from './main';

test('private templates survive restart, retain skill conventions and recheck all access on launch', async t => {
  const owner = { userId: randomUUID() };
  const connect = async (caller: typeof owner) => {
    const app = await start(true, 0, caller);
    const base = await app.getUrl();
    const client = new Client({ name: 'template-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
    let closed = false;
    const close = async () => {
      if (closed) return;
      await client.close();
      await app.close();
      closed = true;
    };
    t.after(close);
    const call = async (name: string, args: Record<string, unknown>, fails = false) => {
      const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
      assert.equal(Boolean(result.isError), fails, JSON.stringify(result.content));
      return result.structuredContent!;
    };
    return { base, call, close };
  };
  const first = await connect(owner);
  const other = await connect({ userId: randomUUID() });
  const { graphId } = await first.call('createGraph', { title: 'Private graph' });
  const { widgetId } = await first.call('createWidget', {
    name: 'Chart', code: 'export default () => null', inputs: { data: { graph: true, description: 'Map' } },
    dependencies: { react: '19.2.0', d3: '7.9.0' },
  });
  // Derived from the pinned skill references/apps.md, including optional and extra conventions.
  const declaration = {
    id: 'viewer', title: 'Research field map', purpose: 'Map a research field', keywords: ['research'],
    requires: { skills: ['kg'], plugins: [], tools: ['openalex'] },
    recommends: { tools: ['crossref'] }, tool_notes: { openalex: 'Find works' },
    kinds: [{ kind: 'scientist', color: '#d47fa6' }], edges: [{ pattern: 'scientist → concept' }],
    layout: { note: 'Group by subject' }, levels: { scientist: 2 },
  };
  const data = { declaration, code: 'export default () => "</script>"', widgets: { Map: widgetId },
    dependencies: { react: '19.2.0' } };
  await other.call('createTemplate', data, true);
  await first.call('createTemplate', { ...data, dependencies: { ...data.dependencies, d3: '6.0.0' } }, true);
  const { templateId } = await first.call('createTemplate', data);
  await first.close();
  const { call, base } = await connect(owner);
  assert.deepEqual(await call('getTemplate', { templateId }), { ...data, templateId });
  assert.deepEqual((await call('listTemplates', {})).templates, [
    { templateId, declaration, dependencies: data.dependencies, widgets: data.widgets },
  ]);
  assert.deepEqual(await other.call('listTemplates', {}), { templates: [] });
  await other.call('getTemplate', { templateId }, true);
  const foreign = await other.call('createGraph', { title: 'Secret' });
  await call('launchTemplate', { templateId, graphId: foreign.graphId }, true);
  const result = await call('launchTemplate', { templateId, graphId });
  assert.deepEqual(result.declaration, declaration);
  const path = '/apps/' + templateId;
  assert.equal(result.launchUrl, base + path + '?graphId=' + graphId);
  for (const suffix of ['', '/data']) {
    const route = path + suffix + '?graphId=';
    assert.equal((await fetch(base + route + 'bad')).status, 400);
    assert.equal((await fetch(other.base + route + graphId)).status, 404);
    assert.equal((await fetch(base + route + foreign.graphId)).status, 404);
  }
  const html = await (await fetch(String(result.launchUrl))).text();
  assert.match(html, new RegExp(String(graphId)));
  assert.doesNotMatch(html, /Private graph|export default/);
  const get = () => fetch(base + path + '/data?graphId=' + graphId);
  const payload = await (await get()).json();
  assert.equal(payload.dependencies.d3, '7.9.0');
  assert.equal(payload.graph.title, 'Private graph');
  await call('deleteWidget', { widgetId });
  assert.equal((await get()).status, 404);
  await call('launchTemplate', { templateId, graphId }, true);
});
