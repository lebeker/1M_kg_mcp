import { Injectable } from '@nestjs/common';
import type { Edge } from '../../models/edge';
import { findEdge, saveEdge, deleteEdge } from './edit';

@Injectable()
export class Edges {
  find = findEdge;
  delete = deleteEdge;

  create(userId: string, graphId: string, edge: Edge) {
    return saveEdge(userId, graphId, edge, 'create');
  }

  update(userId: string, graphId: string, edge: Edge) {
    return saveEdge(userId, graphId, edge, 'update');
  }
}
