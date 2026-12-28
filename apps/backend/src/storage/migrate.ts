import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Postgres } from './postgres/client';
import { request } from './dgraph/client';

async function migrate() {
  const db = new Postgres();
  try {
    await db.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(41731)');
      await client.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
      for (const store of ['postgres', 'dgraph']) {
        const dir = join(__dirname, '../../migrations', store);
        for (const file of readdirSync(dir).sort()) {
          const key = store + '/' + file;
          if ((await client.query('SELECT 1 FROM migrations WHERE name=$1', [key])).rowCount) continue;
          const source = readFileSync(join(dir, file), 'utf8');
          if (store === 'postgres') await client.query(source);
          else await request('/alter', { schema: source });
          await client.query('INSERT INTO migrations VALUES ($1)', [key]);
        }
      }
      await client.query("SELECT '[1,2]'::vector");
    });
  } finally {
    await db.end();
  }
}
void migrate();
