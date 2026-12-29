import { Injectable, OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { Graph, validateGraph } from '../models/graph';
import type { GraphMember } from '../models/graph-member';
import type { WidgetDefinition } from '../models/widget';
import { Storage } from './storage';
import { Postgres } from './postgres/client';
import { ensureUser } from './postgres/users';
import * as widgets from './postgres/widgets';
import { insertGraph, readGraph, rename } from './dgraph/graph';
import { grant, role } from './dgraph/access';
import { query } from './dgraph/client';

@Injectable()
export class PersistentStorage extends Storage implements OnModuleInit {
  constructor(private db: Postgres) { super(); }

  async onModuleInit() {
    await this.db.query("SELECT '[1,2]'::vector");
    const { schema } = await query<{schema: {index: boolean}[]}>('schema(pred: [kg.userId, kg.graphId]) { index }');
    if (schema.length !== 2 || !schema.every(s => s.index)) throw new Error('Missing Dgraph schema. Run pnpm db:migrate');
  }

  async createGraph(userId: string, input: Graph) {
    const graph = validateGraph(input);
    await ensureUser(this.db, userId);
    await insertGraph(userId, graph);
  }

  role(userId: string, graphId: string) { return role(userId, graphId); }

  async grant(owner: string, member: GraphMember) {
    if (await role(owner, member.graphId) !== 'owner') throw new Error('Access denied');
    await ensureUser(this.db, member.userId);
    await grant(owner, member);
  }

  findGraph(userId: string, graphId: string) { return readGraph(userId, graphId); }

  async findNode(userId: string, graphId: string, id: string) {
    const graph = await readGraph(userId, graphId, id);
    const node = graph?.nodes[0];
    if (!node || !graph) return;
    return {
      graphId, id: node.nodeId, type: node.kind, title: node.label,
      summary: node.description ?? '', links: graph.edges.map(e => e.toNodeId),
    };
  }

  renameNode(userId: string, graphId: string, nodeId: string, label: string) {
    return rename(userId, graphId, nodeId, z.string().min(1).parse(label));
  }

  createWidget(owner: string, data: WidgetDefinition) { return widgets.createWidget(this.db, owner, data); }
  findWidget(owner: string, id: string) { return widgets.findWidget(this.db, owner, id); }
}
