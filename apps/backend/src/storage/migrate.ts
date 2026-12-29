import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Postgres } from './postgres/client';
import { request } from './dgraph/client';

const migrations = join(__dirname, '../../migrations');

async function migrate() {
  const db = new Postgres();
  try {
    await db.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(41731)');
      await client.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
      const dir = join(migrations, 'postgres');
      for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
        const key = 'postgres/' + file;
        if ((await client.query('SELECT 1 FROM migrations WHERE name=$1', [key])).rowCount) continue;
        await client.query(readFileSync(join(dir, file), 'utf8'));
        await client.query('INSERT INTO migrations (name) VALUES ($1)', [key]);
      }
    });
  } finally {
    await db.end();
  }
  // The Dgraph schema is declarative. PostgreSQL cannot attest to another store's state.
  const schema = readFileSync(join(migrations, 'dgraph/001_entities.dql'), 'utf8');
  await request('/alter', { schema });
}
void migrate();
