import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { start } from '../backend/dist-test/main.js';

assert.match(process.env.KG_TEST_PROJECT ?? '', /^kgtest-[a-f0-9-]{36}$/);
const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const skill = process.env.KG_ENGINE ?? fileURLToPath(new URL('../../../1M_kg_skill/scripts/kg.py', import.meta.url));
const example = name => readFileSync(new URL('../../examples/' + name, import.meta.url), 'utf8');
const hostDir = process.env.KG_BASIC_HOST;
assert.ok(hostDir, 'Set KG_BASIC_HOST to the built MCP Apps basic-host directory');
const app = await start(false, 0);
const base = await app.getUrl();
const client = new Client({ name: 'kg-poc', version: '1' });
const server = await preview({
  root: fileURLToPath(new URL('.', import.meta.url)), configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: { '/api': base } },
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const host = spawn('bun', ['serve.ts'], {
  cwd: hostDir, stdio: 'inherit',
  env: { ...process.env, HOST_PORT: '18080', SERVERS: JSON.stringify([base + '/mcp']) },
});

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result.content));
  console.log(name, JSON.stringify(args), JSON.stringify(result.structuredContent));
  return result.structuredContent;
}

const home = mkdtempSync(join(tmpdir(), 'kg-skill-'));
function kg(input, ...args) {
  return execFileSync('python3', [skill, ...args], {
    input: JSON.stringify(input), encoding: 'utf8', stdio: 'pipe', cwd: home,
    env: { HOME: home, PATH: process.env.PATH, PYTHONUTF8: '1' },
  }).trim();
}

const [P1, P2, T1, P3] = [1, 2, 3, 4].map(i => '10000000-0000-4000-8000-00000000000' + i);
const paper = (id, label, desc) => ({ id, kind: 'publication', label, desc });
const first = paper(P1, 'Replicative lifespan in budding yeast', 'Counts the buds produced by individual yeast cells over their lifetime.');
const second = paper(P2, 'Yeast fermentation temperatures', 'Compares fermentation rates across a range of temperatures.');
const steel = paper(P3, 'Ageing of steel components', 'Tracks changes in steel after repeated heating and cooling.');
const topic = { id: T1, kind: 'topic', label: 'Cellular ageing in yeast', desc: 'How yeast cells change as they divide.' };
const query = 'What do we have on cellular ageing in yeast?';

async function inline(context, widgetId, biology, materials) {
  const page = await context.newPage();
  let reads = 0;
  page.on('request', request => {
    if (request.url() === base + '/mcp' && request.method() === 'POST') {
      const rpc = request.postDataJSON();
      if (rpc.method === 'resources/read') {
        console.log(rpc.method, rpc.params.uri);
        reads++;
      }
    }
  });
  page.on('requestfailed', r => console.log(r.url().slice(0, 100), r.failure()));
  await page.goto('http://localhost:18080');
  await page.locator('select').last().selectOption('displayWidget');
  const views = new Map();
  for (const record of [first, steel, steel, first]) {
    const args = { widgetId, graphId: record === steel ? materials : biology, bindings: { papers: [record.id] } };
    await page.locator('textarea').fill(JSON.stringify(args));
    const reply = page.waitForResponse(r => r.url() === base + '/mcp' && r.request().method() === 'POST'
      && r.request().postDataJSON().method === 'tools/call');
    await page.getByText('Call Tool', { exact: true }).click();
    const { result } = await (await reply).json();
    assert.deepEqual(result.structuredContent.props.papers.map(p => p.id), [record.id]);
    const count = views.size;
    for (let retry = 0; retry < 150; retry++) {
      const view = page.frames().find(f => !views.has(f) && f.parentFrame()?.parentFrame() === page.mainFrame());
      if (view && await view.locator('article h2').count()) {
        views.set(view, record);
        break;
      }
      await delay(200);
    }
    console.log('displayWidget', JSON.stringify(args), 'views', views.size);
    assert.equal(views.size, count + 1);
    for (const [view, expected] of views) {
      const headings = await view.locator('article h2').allTextContents();
      console.log('rendered', headings.join());
      assert.deepEqual(headings, [expected.label]);
      assert.deepEqual(await view.locator('article p').allTextContents(), [expected.desc]);
    }
  }
  assert.equal(views.size, 4);
  console.log('resource reads', reads);
}

try {
  console.log('Chromium', browser.version(), 'basic-host', JSON.parse(readFileSync(hostDir + '/package.json')).version);
  const context = await browser.newContext();
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  const load = (title, nodes, edges = []) => call('importGraph', { document: { meta: { title, schema: 'kg/1' }, nodes, edges } });
  const { graphId: biology } = await load('Biology', [first, second, topic], [{ from: T1, to: P1, label: 'cites', dir: 'in' }]);
  const { graphId: materials } = await load('Materials', [steel]);
  const { widgetId } = await call('createWidget', JSON.parse(example('publications.json')));
  const { widgetId: topicId } = await call('createWidget', {
    name: 'Subject', inputs: { topic: { nodeType: 'topic', many: false, typeOnly: true, description: 'Topic' } },
    dependencies: { react: '19.2.0' },
    code: "import React from 'react'; export default ({topic}) => React.createElement('h1', null, topic.title)",
  });
  await inline(context, widgetId, biology, materials);
  const fragment = (await call('search', { query, category: 'fragment' })).results[0];
  assert.deepEqual([fragment.graphTitle, fragment.evidence.nodeId, fragment.evidence.targetId], ['Biology', T1, P1]);
  const { graphId } = fragment;
  assert.equal((await call('search', { query, category: 'node', kind: 'publication' })).results[0].id, P1);
  assert.ok((await call('search', { query, graphId: materials })).results.every(r => r.graphId === materials));
  assert.deepEqual((await call('findWidgetInputs', { subject: query, graphId: materials, widgetId: topicId })).missingInputs, ['topic']);
  const hit = (await call('findWidgetInputs', { widgetId, subject: query })).inputs.papers.candidates[0];
  assert.equal(hit.id, P1);
  const { node } = await call('getNode', { graphId, id: hit.id });
  assert.equal(node.summary, first.desc);
  assert.deepEqual((await call('listWidgets', { graphId, nodeIds: [node.id] })).widgets.map(w => w.widgetId), [widgetId]);
  const web = await context.newPage();
  await web.goto(server.resolvedUrls.local[0] + '?open=' + graphId + '&node=' + node.id);
  await web.locator('summary').first().waitFor();
  assert.deepEqual(await web.locator('summary').allTextContents(), ['Publications']);
  await call('displayWidget', { widgetId, graphId, bindings: { papers: [node.id] } });

  const declaration = JSON.parse(example('library.json'));
  const { templateId } = await call('createTemplate', {
    declaration, code: example('library.js'), dependencies: { react: '19.2.0' }, widgets: { Publications: widgetId },
  });
  const { templateId: multilingual } = await call('createTemplate', {
    declaration: { id: 'reading', title: 'Публикации', purpose: 'Публікації про AI',
      requires: { skills: ['okf'] }, kinds: [], edges: [] },
    code: 'export default () => null', dependencies: { react: '19.2.0' }, widgets: {},
  });
  const catalog = await call('listTemplates');
  const warning = kg(catalog, 'suggest-hosted', 'Публикации');
  assert.match(warning, /okf[\s\S]*not found on disk.*host availability unknown/);
  const installed = join(home, '.codex', 'skills', 'okf');
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, 'SKILL.md'), '# okf');
  for (const ask of ['Публикации', 'ПУБЛІКАЦІЇ', 'AI']) {
    const ranked = kg(catalog, 'suggest-hosted', ask);
    assert.ok(ranked.startsWith('template  ' + multilingual), ranked);
    assert.match(ranked, /okf\s+found .*\.codex\/skills\/okf/);
  }
  const fallback = kg(catalog, 'suggest-hosted', 'unrelated');
  assert.ok(fallback.startsWith('Unranked') && fallback.includes(multilingual) && fallback.includes(templateId));
  console.log('multilingual discovery, fallback and global Codex skill checks passed');
  const guide = kg(catalog, 'suggest-hosted', 'Browse publications by topic');
  console.log(guide);
  assert.ok(guide.includes(templateId) && guide.includes('openalex') && guide.includes('topic → publication'));
  const selection = guide.split(/\s+/)[1];
  const launch = await call('launchTemplate', { templateId: selection, graphId });
  assert.deepEqual(launch.declaration, declaration);
  const url = kg(launch, 'open-hosted', '--origin', base, '--print-only');
  assert.throws(() => kg({ ...launch, launchUrl: url.replace(graphId, P3) },
    'open-hosted', '--origin', base, '--print-only'), /unexpected service origin or launch path/);
  const tab = await context.newPage();
  tab.on('console', msg => console.log(msg.text().slice(0, 250)));
  tab.on('requestfailed', r => console.log(r.url(), r.failure()));
  const data = tab.waitForResponse(r => r.url() === base + '/apps/' + templateId + '/data?graphId=' + graphId);
  const html = await (await tab.goto(url)).text();
  assert.ok(html.includes(graphId));
  for (const record of [first, second, topic, steel]) assert.ok(!html.includes(record.label) && !html.includes(record.id));
  assert.equal((await (await data).json()).graph.graphId, graphId);
  const frame = tab.frameLocator('iframe');
  await frame.getByRole('button', { name: topic.label }).click();
  const titles = frame.locator('article h2');
  assert.deepEqual(await titles.allTextContents(), [first.label]);
  await frame.getByRole('button', { name: 'All publications' }).click();
  await titles.nth(1).waitFor();
  assert.deepEqual((await titles.allTextContents()).sort(), [first.label, second.label].sort());
  console.log('topic and all publications passed');
} finally {
  host.kill();
  rmSync(home, { recursive: true, force: true });
  await browser.close();
  await client.close();
  await server.close();
  await app.close();
}
