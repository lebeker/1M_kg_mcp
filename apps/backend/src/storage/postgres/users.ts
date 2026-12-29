import type { PoolClient, Pool } from 'pg';

export async function ensureUser(client: PoolClient | Pool, userId: string) {
  await client.query('INSERT INTO users VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
}
