import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../main';
import { checkSchema } from '../storage/dgraph/client';

test('uninitialized databases report which schema is missing', async () => {
  assert.match(process.env.KG_TEST_PROJECT ?? '', /^kgtest-[a-f0-9-]{36}$/);
  await assert.rejects(checkSchema(), /Missing Dgraph schema/);
  await assert.rejects(start(false, 0), /Missing PostgreSQL schema/);
});
