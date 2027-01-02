import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Template } from '../../models/template';
import { Postgres } from './client';

@Injectable()
export class Templates {
  constructor(private readonly db: Postgres) {}

  async create(owner: string, { declaration, code, dependencies, widgets }: Template) {
    const templateId = randomUUID();
    await this.db.query(`
      INSERT INTO templates (template_id, owner_id, declaration, code, dependencies, widgets)
      VALUES ($1,$2,$3,$4,$5,$6)`, [templateId, owner, declaration, code, dependencies, widgets]);
    return templateId;
  }

  async list(owner: string) {
    const { rows } = await this.db.query<Omit<Template, 'code'> & { templateId: string }>(`
      SELECT template_id AS "templateId", declaration, dependencies, widgets
      FROM templates WHERE owner_id=$1 ORDER BY declaration->>'title', template_id`, [owner]);
    return rows;
  }

  async find(owner: string, id: string) {
    const { rows } = await this.db.query<Template>(`
      SELECT declaration, code, dependencies, widgets FROM templates
      WHERE owner_id=$1 AND template_id=$2`, [owner, id]);
    return rows[0];
  }
}
