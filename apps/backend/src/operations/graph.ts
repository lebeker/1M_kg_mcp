import { Injectable } from '@nestjs/common';
import type { User } from '../models/user';
import { Nodes } from '../storage/dgraph/nodes';

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(private readonly nodes: Nodes) {}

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
