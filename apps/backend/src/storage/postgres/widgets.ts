import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { definition, Widget, WidgetDefinition } from '../../models/widget';
import { Postgres } from './client';

export async function createWidget(db: Postgres, owner: string, data: WidgetDefinition) {
  const { name, code, inputs, dependencies } = definition.parse(data);
  const id = randomUUID();
  await db.query(
    'INSERT INTO widgets (widget_id, owner_id, name, code, inputs, dependencies) VALUES ($1,$2,$3,$4,$5,$6)',
    [id, owner, name, code, inputs, dependencies]);
  return id;
}

export async function findWidget(db: Postgres, owner: string, id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { rows } = await db.query<Widget>(`
    SELECT widget_id AS "widgetId", name, code, inputs, dependencies
    FROM widgets WHERE widget_id=$1 AND owner_id=$2`, [id, owner]);
  return rows[0];
}

export async function updateWidget(db: Postgres, owner: string, id: string, data: WidgetDefinition) {
  const { name, code, inputs, dependencies } = definition.parse(data);
  const updated = await db.query(
    'UPDATE widgets SET name=$3, code=$4, inputs=$5, dependencies=$6 WHERE widget_id=$1 AND owner_id=$2',
    [z.uuid().parse(id), owner, name, code, inputs, dependencies]);
  if (!updated.rowCount) throw new Error('Widget not found');
}

export async function deleteWidget(db: Postgres, owner: string, id: string) {
  const deleted = await db.query('DELETE FROM widgets WHERE widget_id=$1 AND owner_id=$2',
    [z.uuid().parse(id), owner]);
  if (!deleted.rowCount) throw new Error('Widget not found');
}
