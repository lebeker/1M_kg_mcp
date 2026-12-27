import { Injectable } from '@nestjs/common';
import type { Caller } from '../models/caller';
import { Storage } from '../storage/storage';

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(private readonly store: Storage) {}

  async getNode(caller: Caller, graphId: string, id: string) {
    const allowed = caller.grants.some(grant =>
      grant.graphId === graphId && grant.permission === 'read');
    const node = allowed ? await this.store.findNode(graphId, id) : undefined;
    if (!node) throw new LookupError('Node not found');
    return { userId: caller.userId, node };
  }
}
