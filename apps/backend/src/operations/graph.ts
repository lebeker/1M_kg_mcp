import { Injectable } from '@nestjs/common';
import type { Caller } from '../models/caller';
import { Storage } from '../storage/storage';

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(private readonly store: Storage) {}

  async getNode(caller: Caller, graphId: string, id: string) {
    const node = await this.store.findNode(caller.userId, graphId, id);
    if (!node) throw new LookupError('Node not found');
    return { userId: caller.userId, node };
  }
}
