import { Injectable } from '@nestjs/common';
import { node } from '../models/node';
import { graph, item } from '../models/selection';
import type { User } from '../models/user';
import { Nodes } from '../storage/dgraph/nodes';
import { LookupError } from './errors';
import { operation } from './operation';

@Injectable()
export class NodeOperations {
  constructor(private readonly nodes: Nodes) {}

  readonly operations = {
    getNode: operation(item, 'Inspect a node and its outgoing links.', true,
      (caller, { graphId, id }) => this.getNode(caller, graphId, id)),
    createNode: operation(graph.extend({ node }), 'Add one node.', false, async (caller, { graphId, node }) => {
      await this.nodes.create(caller.userId, graphId, node);
      return { graphId, id: node.nodeId };
    }),
    updateNode: operation(graph.extend({ node }), 'Replace one node, keeping its links.', false, async (caller, { graphId, node }) => {
      await this.nodes.update(caller.userId, graphId, node);
      return { graphId, id: node.nodeId };
    }),
    deleteNode: operation(item, 'Delete a node and its incident edges.', false, async (caller, data) => {
      await this.nodes.delete(caller.userId, data.graphId, data.id);
      return data;
    }),
  };

  async getNodes(caller: User, graphId: string, ids: string[]) {
    const rows = await this.nodes.findMany(caller.userId, graphId, ids);
    return ids.map(id => {
      const row = rows.get(id);
      if (!row) throw new LookupError('Node not found');
      return { ...row, graphId, id, type: row.kind, title: row.label,
        summary: row.description ?? '', links: row.links };
    });
  }

  async getNode(caller: User, graphId: string, id: string) {
    const [node] = await this.getNodes(caller, graphId, [id]);
    return { userId: caller.userId, node };
  }
}
