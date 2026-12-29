import { Injectable, OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { Graph, validateGraph } from '../models/graph';
import type { GraphMember } from '../models/graph-member';
import type { WidgetDefinition } from '../models/widget';
import { Storage } from './storage';
import { Postgres } from './postgres/client';
import { registerUser, requireUser } from './postgres/users';
import * as widgets from './postgres/widgets';
import { insertGraph, readGraph, readNodes, rename } from './dgraph/graph';
import { grant, role } from './dgraph/access';
import { checkSchema } from './dgraph/client';

@Injectable()
export class PersistentStorage extends Storage implements OnModuleInit {
  constructor(private db: Postgres) { super(); }

  async onModuleInit() {
    const { rows } = await this.db.query(`
      SELECT to_regclass('users') IS NOT NULL AND to_regclass('widgets') IS NOT NULL
        AND to_regtype('vector') IS NOT NULL AS ready`);
    if (!rows[0].ready) throw new Error('Missing PostgreSQL schema. Run pnpm db:migrate');
    await checkSchema();
  }

  registerUser(userId: string) { return registerUser(this.db, userId); }

  async createGraph(userId: string, input: Graph) {
    const graph = validateGraph(input);
    await requireUser(this.db, userId);
    await insertGraph(userId, graph);
  }

  role(userId: string, graphId: string) { return role(userId, graphId); }

  async grant(owner: string, member: GraphMember) {
    if (await role(owner, member.graphId) !== 'owner') throw new Error('Access denied');
    await requireUser(this.db, member.userId);
    await grant(owner, member);
  }

  findGraph(userId: string, graphId: string) { return readGraph(userId, graphId); }

  findNodes(userId: string, graphId: string, ids: string[]) { return readNodes(userId, graphId, ids); }

  renameNode(userId: string, graphId: string, nodeId: string, label: string) {
    return rename(userId, graphId, nodeId, z.string().min(1).parse(label));
  }

  createWidget(owner: string, data: WidgetDefinition) { return widgets.createWidget(this.db, owner, data); }
  findWidget(owner: string, id: string) { return widgets.findWidget(this.db, owner, id); }
}
