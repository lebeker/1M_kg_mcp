import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './main';
import { lookup } from './client';

test('web and MCP agree, including after restarting without the web API', async t => {
  const app = await start(false, 0);
  t.after(() => app.close());
  const base = await app.getUrl();
  const path = '/api/graphs/biology/nodes/P1';
  const record = await (await fetch(base + path)).json();
  assert.equal(record.userId, 'demo-reader');
  assert.equal(record.node.title, 'Replicative lifespan in budding yeast');
  assert.deepEqual(await lookup(base, 'biology', 'P1'), record);
  const materials = await lookup(base, 'materials', 'P3');
  assert.deepEqual(materials, await (await fetch(base + '/api/graphs/materials/nodes/P3')).json());
  assert.equal((await fetch(base + '/api/graphs/biology/nodes/P3')).status, 404);

  const only = await start(true, 0);
  t.after(() => only.close());
  const url = await only.getUrl();
  assert.equal((await fetch(url + path)).status, 404);
  assert.deepEqual(await lookup(url, 'biology', 'P1'), record);
});

test('both transports enforce graph grants', async t => {
  const app = await start(false, 0, {
    userId: 'restricted', grants: [{ graphId: 'biology', permission: 'read' }],
  });
  t.after(() => app.close());
  const base = await app.getUrl();
  assert.equal((await lookup(base, 'biology', 'T1'))?.userId, 'restricted');
  assert.equal((await fetch(base + '/api/graphs/materials/nodes/P3')).status, 404);
  await assert.rejects(lookup(base, 'materials', 'P3'), /Node not found/);
});
