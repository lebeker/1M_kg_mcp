import { z } from 'zod';
import type { Postgres } from './client';

const uuid = z.uuid().lowercase();

export async function registerUser(db: Postgres, userId: string) {
  await db.query('INSERT INTO users (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [uuid.parse(userId)]);
}

export async function requireUser(db: Postgres, userId: string) {
  const result = await db.query('SELECT 1 FROM users WHERE user_id = $1', [uuid.parse(userId)]);
  if (!result.rowCount) throw new Error('Unknown user');
}
