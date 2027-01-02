import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { start } from '../backend/dist-test/main.js';
import { lookup } from '../backend/dist-test/client.js';

assert.match(process.env.KG_TEST_PROJECT ?? '', /^kgtest-[a-f0-9-]{36}$/);
const app = await start(false, 0, { userId: randomUUID() });
const other = await start(false, 0, { userId: randomUUID() });
const base = await app.getUrl();
const server = await preview({
  root: fileURLToPath(new URL('.', import.meta.url)), configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: { '/api': base } },
});
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

async function post(path, body, host = base) {
  const response = await fetch(host + '/api/graphs' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal(response.status, 201);
  return response.json();
}

try {
  const a = randomUUID(), b = randomUUID();
  const { graphId } = await post('/import', {
    meta: { title: 'Field observations', schema: 'kg/1' },
    nodes: [
      { id: a, label: 'Magnetic orientation', kind: 'study',
        desc: 'Migratory songbirds sense Earth’s magnetic field to find their way.', link: 'https://example.org/notes' },
      { id: b, label: 'European robin', kind: 'species' },
    ],
    edges: [{ from: a, to: b, label: 'studies', dir: 'out' }],
  });
  const hidden = await post('/import', {
    meta: { title: 'Private migration', schema: 'kg/1' },
    nodes: [{ id: a, kind: 'study', label: 'Private migration' }], edges: [],
  }, await other.getUrl());
  await fetch((await other.getUrl()) + '/api/search?query=migration');
  const sample = JSON.parse(readFileSync(new URL('../../examples/publications.json', import.meta.url)));
  async function register(name, input, inputs = { papers: { ...input, description: name } }) {
    const response = await fetch(base + '/api/widgets', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...sample, name, inputs }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).widgetId;
  }
  const widgetId = await register('Studies', { nodeType: 'study', many: true, typeOnly: true });
  await register('Species', { nodeType: 'species', many: true, typeOnly: true });
  await register('Prize-winning studies', { nodeType: 'study', many: true });
  await register('Compare evidence', {}, {
    supports: { nodeType: 'study', many: false, description: 'Study supporting the claim' },
    contradicts: { nodeType: 'study', many: false, description: 'Study contradicting the claim' },
  });
  await register('Atlas', { graph: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
  await page.goto(url + '?open=' + graphId);
  await page.getByText('Atlas', { exact: true }).first().waitFor();
  assert.deepEqual(await page.locator('summary').allTextContents(), ['Atlas']);
  await page.goto(url + '?open=' + graphId + '&node=' + a);
  await page.locator('summary').click();
  assert.deepEqual(await page.locator('summary').allTextContents(), ['Studies']);
  assert.deepEqual(JSON.parse(await page.locator('details code').innerText()), { widgetId, graphId, nodeIds: [a] });
  const query = 'How do birds navigate during migration?';
  for (const size of [2, 5002]) {
    if (size > 2) {
      await post('/' + graphId + '/batch', {
        nodes: Array.from({ length: 5000 }, (_, i) => ({
          nodeId: randomUUID(), kind: 'study', label: 'Bird migration census ' + i, properties: {},
        })), edges: [],
      });
      await page.setViewportSize({ width: 360, height: 740 });
    }
    await page.goto(url);
    await page.getByLabel('Question or topic').fill(query);
    await page.getByLabel('Show').selectOption('fragment');
    const before = performance.now();
    await page.getByLabel('Question or topic').press('Enter');
    const match = page.getByRole('link', { name: /Magnetic orientation/ });
    await match.waitFor();
    console.log(size, 'nodes, first result ms', Math.round(performance.now() - before));
    assert.match(await page.locator('article').innerText(), /magnetic field/);
    assert.doesNotMatch(await page.content(), /Private migration/);
    const key = await match.getAttribute('id');
    await match.scrollIntoViewIfNeeded();
    const top = await page.evaluate(() => scrollY);
    await match.focus();
    const clicked = performance.now();
    await match.press('Enter');
    await page.getByText('studies (toward source)').last().waitFor();
    await page.locator('article').nth(1).waitFor();
    await page.locator('summary').first().waitFor();
    assert.deepEqual(await page.locator('summary').allTextContents(), ['Species', 'Studies']);
    console.log(size, 'nodes, neighborhood ms', Math.round(performance.now() - clicked));
    assert.equal(await page.locator('h1').innerText(), (await lookup(base, graphId, a)).node.title);
    assert.equal(await page.locator('dd a').getAttribute('href'), 'https://example.org/notes');
    assert.doesNotMatch(await page.content(), /Private migration/);
    await page.getByText('Expand to two hops').click();
    await page.getByText('Relationships · two hops').waitFor();
    await page.getByRole('link', { name: 'European robin' }).first().click();
    await page.reload();
    await page.getByRole('heading', { name: 'European robin' }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText('← Back to results').click();
    await page.waitForFunction(({ key, top }) => document.activeElement.id === key && Math.abs(scrollY - top) < 3, { key, top });
    assert.equal(await page.getByLabel('Show').inputValue(), 'fragment');
    if (size > 2) {
      const warm = performance.now();
      await page.reload();
      await match.waitFor();
      console.log(size, 'nodes, repeat search ms', Math.round(performance.now() - warm));
      await page.getByLabel('Show').selectOption('node');
      await page.getByLabel('Node kind').fill('study');
      await page.getByRole('button', { name: 'Search' }).click();
      await page.getByText('Next →').click();
      await page.getByText('← Previous').waitFor();
      assert.equal(await page.locator('article').count(), 10);
      const last = page.locator('article h2 a').last();
      await last.scrollIntoViewIfNeeded();
      const position = await page.evaluate(() => scrollY);
      await last.click();
      await page.getByText('Expand to two hops').waitFor();
      await page.goBack();
      await page.waitForFunction(y => Math.abs(scrollY - y) < 3, position);
      assert.equal(await page.getByLabel('Node kind').inputValue(), 'study');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  let wholeGraph = false;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/graphs/' + graphId) wholeGraph = true;
  });
  await page.goto(url + '?query=Field+observations&category=graph');
  const graphHit = page.locator('article h2 a', { hasText: 'Field observations' });
  await graphHit.waitFor();
  for (const action of [() => graphHit.click(), () => page.reload(), () => page.getByText('Next →').click()]) {
    const response = page.waitForResponse(r => r.url().includes('/overview?'));
    const before = performance.now();
    await action();
    await page.locator('main > p a').first().waitFor();
    const elapsed = Math.round(performance.now() - before);
    const body = await (await response).body();
    const { nodes, nextOffset } = JSON.parse(body);
    assert.equal(nodes.length, 30);
    assert.ok(nodes.every(n => Object.keys(n).sort().join() === 'kind,label,nodeId'));
    assert.ok(body.length < 8192);
    console.log('graph overview', { nextOffset, bytes: body.length, ms: elapsed });
    assert.equal(wholeGraph, false);
  }
  assert.equal(new URL(page.url()).searchParams.get('page'), '30');
  assert.equal((await fetch(base + '/api/graphs/' + hidden.graphId + '/overview')).status, 404);
  await page.goto(url);
  for (const [locale, question, show, expand, back, topic] of [
    ['uk', 'Запитання або тема', 'Показати', 'Розгорнути на два кроки', 'До результатів', 'Як перелітні птахи використовують магнітне поле Землі?'],
    ['ru', 'Вопрос или тема', 'Показать', 'Развернуть на два шага', 'К результатам', 'Как перелётные птицы используют магнитное поле Земли?'],
  ]) {
    await page.locator('header select').selectOption(locale);
    await page.getByLabel(question).fill(topic);
    await page.getByLabel(show).selectOption('fragment');
    await page.getByLabel(question).press('Enter');
    const hit = page.locator('article h2 a', { hasText: 'Magnetic orientation' });
    await hit.click();
    await page.getByText(expand).click();
    await page.getByRole('link', { name: 'European robin' }).last().click();
    await page.reload();
    await page.getByRole('heading', { name: 'European robin' }).waitFor();
    await page.getByText(back).click();
    await hit.waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    assert.equal(await page.getByLabel(question).inputValue(), topic);
    assert.equal(await page.locator('header select').inputValue(), locale);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.goto(url + '?open=' + hidden.graphId + '&node=' + a);
  await page.getByRole('alert').waitFor();
  assert.doesNotMatch(await page.content(), /Private migration/);
} finally {
  await browser.close();
  await server.close();
  await app.close();
  await other.close();
}
