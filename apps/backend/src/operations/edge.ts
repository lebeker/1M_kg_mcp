import { Injectable } from '@nestjs/common';
import { edge } from '../models/edge';
import { graph, item } from '../models/selection';
import { Edges } from '../storage/dgraph/edges';
import { required } from './errors';
import { operation } from './operation';

@Injectable()
export class EdgeOperations {
  constructor(private readonly edges: Edges) {}

  readonly operations = {
    getEdge: operation(item, 'Read one edge.', true, async (caller, { graphId, id }) =>
      ({ edge: required(await this.edges.find(caller.userId, graphId, id), 'Edge') })),
    createEdge: operation(graph.extend({ edge }), 'Add a typed edge.', false, async (caller, { graphId, edge }) => {
      await this.edges.create(caller.userId, graphId, edge);
      return { graphId, id: edge.edgeId };
    }),
    updateEdge: operation(graph.extend({ edge }), 'Replace an edge, including its endpoints.', false, async (caller, { graphId, edge }) => {
      await this.edges.update(caller.userId, graphId, edge);
      return { graphId, id: edge.edgeId };
    }),
    deleteEdge: operation(item, 'Delete one edge.', false, async (caller, data) => {
      await this.edges.delete(caller.userId, data.graphId, data.id);
      return data;
    }),
  };
}
