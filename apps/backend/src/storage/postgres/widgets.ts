import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { definition, Widget, WidgetDefinition } from '../../models/widget';
import { Postgres } from './client';
import { ensureUser } from './registry';

export async function createWidget(db: Postgres, owner: string, data: WidgetDefinition) {
  const { name, code, inputs, dependencies } = definition.parse(data);
  const id = randomUUID();
  await db.transaction(async c => {
    await ensureUser(c, owner);
    await c.query('INSERT INTO widgets VALUES ($1,$2,$3,$4,$5,$6)',
      [id, owner, name, code, inputs, dependencies]);
  });
  return id;
}

export async function findWidget(db: Postgres, owner: string, id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { rows } = await db.query<Widget>(`
    SELECT widget_id AS "widgetId", name, code, inputs, dependencies
    FROM widgets WHERE widget_id=$1 AND owner_id=$2`, [id, owner]);
  return rows[0];
}
