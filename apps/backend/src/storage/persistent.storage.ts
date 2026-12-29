import type { Edge } from '../models/edge';
import type { NodeRecord } from '../models/node';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { Graph, GraphDetails, validateGraph } from '../models/graph';
import type { GraphMember } from '../models/graph-member';
import type { WidgetDefinition } from '../models/widget';
import { Storage } from './storage';
import { Postgres } from './postgres/client';
import { registerUser, requireUser } from './postgres/users';
import * as widgets from './postgres/widgets';
import { insertGraph, readGraph, readNode, readNodes } from './dgraph/graph';
import * as edit from './dgraph/edit';
import { grant, revoke, role } from './dgraph/access';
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

  findNode(userId: string, graphId: string, id: string) { return readNode(userId, graphId, id); }
  findNodes(userId: string, graphId: string, ids: string[]) { return readNodes(userId, graphId, ids); }

  updateGraph(userId: string, graph: GraphDetails) { return edit.updateGraph(userId, graph); }
  deleteGraph(owner: string, graphId: string) { return edit.deleteGraph(owner, graphId); }
  revoke(owner: string, graphId: string, userId: string) { return revoke(owner, graphId, userId); }

  createNode(userId: string, graphId: string, node: NodeRecord) {
    return edit.saveNode(userId, graphId, node, 'create');
  }
  updateNode(userId: string, graphId: string, node: NodeRecord) {
    return edit.saveNode(userId, graphId, node, 'update');
  }
  deleteNode(userId: string, graphId: string, nodeId: string) { return edit.deleteNode(userId, graphId, nodeId); }

  createEdge(userId: string, graphId: string, edge: Edge) {
    return edit.saveEdge(userId, graphId, edge, 'create');
  }
  findEdge(userId: string, graphId: string, edgeId: string) { return edit.findEdge(userId, graphId, edgeId); }
  updateEdge(userId: string, graphId: string, edge: Edge) {
    return edit.saveEdge(userId, graphId, edge, 'update');
  }
  deleteEdge(userId: string, graphId: string, edgeId: string) { return edit.deleteEdge(userId, graphId, edgeId); }

  updateWidget(owner: string, id: string, data: WidgetDefinition) {
    return widgets.updateWidget(this.db, owner, id, data);
  }
  deleteWidget(owner: string, id: string) { return widgets.deleteWidget(this.db, owner, id); }

  createWidget(owner: string, data: WidgetDefinition) { return widgets.createWidget(this.db, owner, data); }
  findWidget(owner: string, id: string) { return widgets.findWidget(this.db, owner, id); }
}
