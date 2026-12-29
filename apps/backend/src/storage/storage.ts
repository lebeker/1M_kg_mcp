import type { Edge } from '../models/edge';
import type { Graph, GraphDetails } from '../models/graph';
import type { GraphMember, Role } from '../models/graph-member';
import type { NodeRecord, NodeSummary } from '../models/node';
import type { Widget, WidgetDefinition } from '../models/widget';

export abstract class Storage {
  abstract registerUser(userId: string): Promise<void>;

  abstract createGraph(userId: string, graph: Graph): Promise<void>;
  abstract findGraph(userId: string, graphId: string): Promise<Graph | undefined>;
  abstract updateGraph(userId: string, graph: GraphDetails): Promise<void>;
  abstract deleteGraph(owner: string, graphId: string): Promise<void>;

  abstract findNodes(userId: string, graphId: string, ids: string[]): Promise<Map<string, NodeSummary>>;
  abstract findNode(userId: string, graphId: string, nodeId: string): Promise<NodeRecord | undefined>;
  abstract createNode(userId: string, graphId: string, node: NodeRecord): Promise<void>;
  abstract updateNode(userId: string, graphId: string, node: NodeRecord): Promise<void>;
  abstract deleteNode(userId: string, graphId: string, nodeId: string): Promise<void>;

  abstract createEdge(userId: string, graphId: string, edge: Edge): Promise<void>;
  abstract findEdge(userId: string, graphId: string, edgeId: string): Promise<Edge | undefined>;
  abstract updateEdge(userId: string, graphId: string, edge: Edge): Promise<void>;
  abstract deleteEdge(userId: string, graphId: string, edgeId: string): Promise<void>;

  abstract revoke(owner: string, graphId: string, userId: string): Promise<void>;
  abstract grant(owner: string, member: GraphMember): Promise<void>;
  abstract role(userId: string, graphId: string): Promise<Role | undefined>;

  abstract updateWidget(owner: string, widgetId: string, data: WidgetDefinition): Promise<void>;
  abstract deleteWidget(owner: string, widgetId: string): Promise<void>;
  abstract createWidget(ownerId: string, data: WidgetDefinition): Promise<string>;
  abstract findWidget(ownerId: string, widgetId: string): Promise<Widget | undefined>;
}
