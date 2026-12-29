import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { REACT_VERSION } from '../config';
import { edge } from '../models/edge';
import { document, fromDocument, toDocument } from '../models/exchange';
import { graphDetails } from '../models/graph';
import { localId } from '../models/local-id';
import { node } from '../models/node';
import { records } from '../models/records';
import type { User } from '../models/user';
import { definition } from '../models/widget';
import { Graphs } from '../storage/dgraph/graphs';
import { Nodes } from '../storage/dgraph/nodes';
import { Edges } from '../storage/dgraph/edges';
import { GraphOperations, LookupError } from './graph';
import { WidgetOperations } from './widgets';

const graph = z.strictObject({ graphId: graphDetails.shape.graphId });
const item = graph.extend({ id: localId });
const widget = z.strictObject({ widgetId: z.uuid().lowercase() });
const metadata = graphDetails.extend({
  description: z.string().default(''), properties: graphDetails.shape.properties.default({}),
});
const create = metadata.extend({ graphId: graph.shape.graphId.optional() });

function required<T>(value: T | undefined, entity: string) {
  if (!value) throw new LookupError(entity + ' not found');
  return value;
}

function action<S extends z.ZodObject>(schema: S, description: string, readOnly: boolean,
  run: (data: z.output<S>) => Promise<Record<string, unknown>>) {
  return { schema, description, readOnly, execute: (input: unknown) => run(schema.parse(input)) };
}

@Injectable()
export class Actions {
  constructor(private readonly graphs: Graphs, private readonly nodes: Nodes,
    private readonly edges: Edges, private readonly widgets: WidgetOperations, private readonly lookup: GraphOperations) {}

  for(caller: User) {
    const user = caller.userId;
    const load = async (id: string) => required(await this.graphs.find(user, id), 'Graph');
    return {
      listGraphs: action(z.strictObject({}), 'List accessible graphs.', true,
        async () => ({ graphs: await this.graphs.list(user) })),
      createGraph: action(create, 'Create an empty graph. Supply a UUID for retryable creation.', false,
        async ({ graphId = randomUUID(), ...data }) => {
          await this.graphs.create(user, { ...data, graphId, nodes: [], edges: [] });
          return { graphId };
        }),
      getGraph: action(graph, 'Read a graph with its nodes and edges.', true, ({ graphId }) => load(graphId)),
      updateGraph: action(metadata, 'Replace graph metadata without changing nodes or edges.', false, async data => {
        await this.graphs.update(user, data);
        return { graphId: data.graphId };
      }),
      deleteGraph: action(graph, 'Delete a graph and all content as its owner.', false, async ({ graphId }) => {
        await this.graphs.delete(user, graphId);
        return { graphId };
      }),
      getNode: action(item, 'Inspect a node and its outgoing links.', true,
        ({ graphId, id }) => this.lookup.getNode(caller, graphId, id)),
      createNode: action(graph.extend({ node }), 'Add one node.', false, async ({ graphId, node }) => {
        await this.nodes.create(user, graphId, node);
        return { graphId, id: node.nodeId };
      }),
      updateNode: action(graph.extend({ node }), 'Replace one node, keeping its links.', false, async ({ graphId, node }) => {
        await this.nodes.update(user, graphId, node);
        return { graphId, id: node.nodeId };
      }),
      deleteNode: action(item, 'Delete a node and its incident edges.', false, async data => {
        await this.nodes.delete(user, data.graphId, data.id);
        return data;
      }),
      getEdge: action(item, 'Read one edge.', true, async ({ graphId, id }) =>
        ({ edge: required(await this.edges.find(user, graphId, id), 'Edge') })),
      createEdge: action(graph.extend({ edge }), 'Add a typed edge.', false, async ({ graphId, edge }) => {
        await this.edges.create(user, graphId, edge);
        return { graphId, id: edge.edgeId };
      }),
      updateEdge: action(graph.extend({ edge }), 'Replace an edge, including its endpoints.', false, async ({ graphId, edge }) => {
        await this.edges.update(user, graphId, edge);
        return { graphId, id: edge.edgeId };
      }),
      deleteEdge: action(item, 'Delete one edge.', false, async data => {
        await this.edges.delete(user, data.graphId, data.id);
        return data;
      }),
      getNeighborhood: action(item.extend({
        depth: z.int().min(0).max(3).default(1), limit: z.int().min(1).max(100).default(50),
      }), 'Follow both endpoints up to three hops. Limit includes the seed.', true,
      async ({ graphId, id, depth, limit }) =>
        required(await this.graphs.neighborhood(user, graphId, id, depth, limit), 'Node')),
      addBatch: action(graph.extend(records.shape), 'Atomically append nodes and edges to one graph.', false,
        async ({ graphId, nodes, edges }) => {
          await this.graphs.append(user, graphId, { nodes, edges });
          return { graphId, nodes: nodes.length, edges: edges.length };
        }),
      importGraph: action(z.strictObject({ document }), 'Import kg/1 as a new graph in one transaction.', false,
        async ({ document }) => {
          const graphId = randomUUID();
          await this.graphs.create(user, fromDocument(graphId, document));
          return { graphId };
        }),
      exportGraph: action(graph, 'Export a kg/1 document.', true, async ({ graphId }) => toDocument(await load(graphId))),
      createWidget: action(definition, `Register a private React ${REACT_VERSION} ES module with a default component export.`, false,
        data => this.widgets.create(caller, data)),
      getWidget: action(widget, 'Inspect a private widget by ID.', true, ({ widgetId }) => this.widgets.get(caller, widgetId)),
      updateWidget: action(widget.extend({ definition }), 'Replace a private widget.', false,
        ({ widgetId, definition }) => this.widgets.update(caller, widgetId, definition)),
      deleteWidget: action(widget, 'Delete a private widget.', false, ({ widgetId }) => this.widgets.delete(caller, widgetId)),
    };
  }
}
