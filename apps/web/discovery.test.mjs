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
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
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
    const results = page.url();
    await match.focus();
    const clicked = performance.now();
    await match.press('Enter');
    await page.getByText('studies (out)').last().waitFor();
    await page.locator('article').nth(1).waitFor();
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
    await page.goBack();
    await page.goBack();
    await match.waitFor();
    assert.equal(page.url(), results);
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
  await page.goto(url + '?open=' + hidden.graphId + '&node=' + a);
  await page.getByRole('alert').waitFor();
  assert.doesNotMatch(await page.content(), /Private migration/);
} finally {
  await browser.close();
  await server.close();
  await app.close();
  await other.close();
}
