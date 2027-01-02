import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { definition, Widget, WidgetDefinition } from '../../models/widget';
import { Postgres } from './client';

const uuid = z.uuid().lowercase();

@Injectable()
export class Widgets {
  constructor(private readonly db: Postgres) {}

  async create(owner: string, data: WidgetDefinition) {
    const { name, code, inputs, dependencies } = definition.parse(data);
    const id = randomUUID();
    await this.db.query(
      'INSERT INTO widgets (widget_id, owner_id, name, code, inputs, dependencies) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, uuid.parse(owner), name, code, inputs, dependencies]);
    return id;
  }

  async list(owner: string) {
    const { rows } = await this.db.query<Omit<Widget, 'code'>>(`
      SELECT widget_id AS "widgetId", name, inputs, dependencies
      FROM widgets WHERE owner_id=$1 ORDER BY name, widget_id`, [uuid.parse(owner)]);
    return rows;
  }

  async find(owner: string, id: string) {
    if (!uuid.safeParse(id).success) return;
    const { rows } = await this.db.query<Widget>(`
      SELECT widget_id AS "widgetId", name, code, inputs, dependencies
      FROM widgets WHERE widget_id=$1 AND owner_id=$2`, [id, uuid.parse(owner)]);
    return rows[0];
  }

  async components(owner: string, ids: string[]) {
    const { rows } = await this.db.query<Pick<Widget, 'widgetId' | 'code' | 'dependencies'>>(`
      SELECT widget_id AS "widgetId", code, dependencies
      FROM widgets WHERE owner_id=$1 AND widget_id=ANY($2::uuid[])`, [owner, ids]);
    return new Map(rows.map(row => [row.widgetId, row]));
  }

  async update(owner: string, id: string, data: WidgetDefinition) {
    const { name, code, inputs, dependencies } = definition.parse(data);
    const updated = await this.db.query(
      'UPDATE widgets SET name=$3, code=$4, inputs=$5, dependencies=$6 WHERE widget_id=$1 AND owner_id=$2',
      [uuid.parse(id), uuid.parse(owner), name, code, inputs, dependencies]);
    if (!updated.rowCount) throw new Error('Widget not found');
  }

  async delete(owner: string, id: string) {
    const deleted = await this.db.query('DELETE FROM widgets WHERE widget_id=$1 AND owner_id=$2',
      [uuid.parse(id), uuid.parse(owner)]);
    if (!deleted.rowCount) throw new Error('Widget not found');
  }
}
