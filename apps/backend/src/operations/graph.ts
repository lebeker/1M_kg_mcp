import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { document, fromDocument, toDocument } from '../models/exchange';
import { graphDetails } from '../models/graph';
import { records } from '../models/records';
import { neighborhoodRequest, type NeighborhoodRequest } from '../models/neighborhood';
import { graph } from '../models/selection';
import type { User } from '../models/user';
import { Graphs } from '../storage/dgraph/graphs';
import { required } from './errors';
import { operation } from './operation';

const metadata = graphDetails.extend({
  description: z.string().default(''), properties: graphDetails.shape.properties.default({}),
});
const create = metadata.extend({ graphId: graph.shape.graphId.optional() });

@Injectable()
export class GraphOperations {
  constructor(private readonly graphs: Graphs) {}

  private async load(caller: User, id: string) {
    return required(await this.graphs.find(caller.userId, id), 'Graph');
  }

  private readonly active = new Map<string, number>();

  private async neighborhood({ userId }: User, request: NeighborhoodRequest) {
    const count = this.active.get(userId) ?? 0;
    if (count >= 2) throw new Error('Too many concurrent traversals');
    this.active.set(userId, count + 1);
    try {
      return required(await this.graphs.neighborhood(userId, request), 'Node');
    } finally {
      const remaining = this.active.get(userId)! - 1;
      if (remaining) this.active.set(userId, remaining);
      else this.active.delete(userId);
    }
  }

  readonly operations = {
    listGraphs: operation(z.strictObject({}), 'List accessible graphs.', true,
      async caller => ({ graphs: await this.graphs.list(caller.userId) })),
    createGraph: operation(create, 'Create an empty graph. Supply a UUID for retryable creation.', false,
      async (caller, { graphId = randomUUID(), ...data }) => {
        await this.graphs.create(caller.userId, { ...data, graphId, nodes: [], edges: [] });
        return { graphId };
      }),
    getGraphOverview: operation(graph.extend({ offset: z.int().min(0).max(2147483647).default(0) }),
      'Read graph title, description and 30 node summaries. Pass nextOffset as offset until null.', true,
      async ({ userId }, { graphId, offset }) => required(await this.graphs.overview(userId, graphId, offset), 'Graph')),
    getGraph: operation(graph, 'Read a graph with its nodes and edges.', true, (caller, { graphId }) => this.load(caller, graphId)),
    updateGraph: operation(metadata, 'Replace graph metadata without changing nodes or edges.', false, async (caller, data) => {
      await this.graphs.update(caller.userId, data);
      return { graphId: data.graphId };
    }),
    deleteGraph: operation(graph, 'Delete a graph and all content as its owner.', false, async (caller, { graphId }) => {
      await this.graphs.delete(caller.userId, graphId);
      return { graphId };
    }),
    getNeighborhood: operation(neighborhoodRequest,
      'Follow both directions. Omit depth for the connected component, or use 0 for the seed. Pass nextCursor as cursor until null.',
      true, (caller, request) => this.neighborhood(caller, request)),
    addBatch: operation(graph.extend(records.shape), 'Atomically append nodes and edges to one graph.', false,
      async (caller, { graphId, nodes, edges }) => {
        await this.graphs.append(caller.userId, graphId, { nodes, edges });
        return { graphId, nodes: nodes.length, edges: edges.length };
      }),
    importGraph: operation(z.strictObject({ document }), 'Import kg/1 as a new graph in one transaction.', false,
      async (caller, { document }) => {
        const graphId = randomUUID();
        await this.graphs.create(caller.userId, fromDocument(graphId, document));
        return { graphId };
      }),
    exportGraph: operation(graph, 'Export a kg/1 document.', true, async (caller, { graphId }) => toDocument(await this.load(caller, graphId))),
  };
}
