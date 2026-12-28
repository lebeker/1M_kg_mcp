import { Injectable, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Graph, validateGraph } from '../models/graph';
import type { GraphMember } from '../models/graph-member';
import type { WidgetDefinition } from '../models/widget';
import { permits } from '../operations/access';
import { Storage } from './storage';
import { Postgres } from './postgres/client';
import { Registry } from './postgres/registry';
import * as widgets from './postgres/widgets';
import { insertGraph, readGraph, rename, rootInfo } from './dgraph/graph';
import { query } from './dgraph/client';

@Injectable()
export class PersistentStorage extends Storage implements OnModuleInit {
  private registry: Registry;
  constructor(private db: Postgres) {
    super();
    this.registry = new Registry(db);
  }

  async onModuleInit() {
    await this.db.query("SELECT '[1,2]'::vector");
    const { rows } = await this.db.query("SELECT graph_id, creation_hash FROM graphs WHERE state='pending'");
    const { schema } = await query<{schema: {index: boolean}[]}>('schema(pred: [kg.graphId]) { index }');
    if (!schema[0]?.index) throw new Error('Missing Dgraph schema. Run pnpm db:migrate');
    for (const { graph_id, creation_hash } of rows) {
      if ((await rootInfo(graph_id))?.creationHash === creation_hash) await this.registry.activate(graph_id);
    }
  }

  async createGraph(userId: string, input: Graph) {
    const graph = validateGraph(input);
    const hash = createHash('sha256').update(JSON.stringify([userId, graph])).digest('hex');
    const state = await this.registry.reserve(userId, graph.graphId, hash);
    if (state === 'active') return;
    await insertGraph(graph, hash);
    if ((await rootInfo(graph.graphId))?.creationHash !== hash) throw new Error('Dgraph write unconfirmed');
    await this.registry.activate(graph.graphId);
  }

  async role(userId: string, graphId: string) {
    if (!z.uuid().lowercase().safeParse(graphId).success) return;
    return this.registry.role(userId, graphId);
  }

  grant(owner: string, member: GraphMember) { return this.registry.grant(owner, member); }

  async findGraph(userId: string, graphId: string) {
    if (permits(await this.role(userId, graphId), 'read')) return readGraph(graphId);
  }

  async findNode(userId: string, graphId: string, id: string) {
    if (!permits(await this.role(userId, graphId), 'read')) return;
    const { nodes: [node], edges } = await readGraph(graphId, id);
    if (!node) return;
    return {
      graphId, id: node.nodeId, type: node.kind, title: node.label,
      summary: node.description ?? '', links: edges.map(e => e.toNodeId),
    };
  }

  async renameNode(userId: string, graphId: string, nodeId: string, label: string) {
    z.uuid().lowercase().parse(graphId);
    z.uuid().lowercase().parse(nodeId);
    z.string().min(1).parse(label);
    await this.db.transaction(async c => {
      if (!permits(await this.registry.role(userId, graphId, c), 'edit')) throw new Error('Access denied');
      await rename(graphId, nodeId, label);
    });
  }

  createWidget(owner: string, data: WidgetDefinition) { return widgets.createWidget(this.db, owner, data); }
  findWidget(owner: string, id: string) { return widgets.findWidget(this.db, owner, id); }
}
