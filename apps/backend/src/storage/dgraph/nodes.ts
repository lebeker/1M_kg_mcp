import { Injectable } from '@nestjs/common';
import type { NodeRecord } from '../../models/node';
import { readNode, readNodes } from './graph';
import { saveNode, deleteNode } from './edit';

@Injectable()
export class Nodes {
  find = readNode;
  findMany = readNodes;
  delete = deleteNode;

  create(userId: string, graphId: string, node: NodeRecord) {
    return saveNode(userId, graphId, node, 'create');
  }

  update(userId: string, graphId: string, node: NodeRecord) {
    return saveNode(userId, graphId, node, 'update');
  }
}
