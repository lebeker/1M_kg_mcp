import type { Graph } from '../models/graph';
import type { GraphMember, Role } from '../models/graph-member';
import type { NodeSummary } from '../models/node';
import type { Widget, WidgetDefinition } from '../models/widget';

export abstract class Storage {
  abstract registerUser(userId: string): Promise<void>;
  abstract createGraph(userId: string, graph: Graph): Promise<void>;
  abstract findGraph(userId: string, graphId: string): Promise<Graph | undefined>;
  abstract findNodes(userId: string, graphId: string, ids: string[]): Promise<Map<string, NodeSummary>>;

  async findNode(userId: string, graphId: string, id: string) {
    return (await this.findNodes(userId, graphId, [id])).get(id);
  }

  abstract renameNode(userId: string, graphId: string, nodeId: string, label: string): Promise<void>;
  abstract grant(owner: string, member: GraphMember): Promise<void>;
  abstract role(userId: string, graphId: string): Promise<Role | undefined>;
  abstract createWidget(ownerId: string, data: WidgetDefinition): Promise<string>;
  abstract findWidget(ownerId: string, widgetId: string): Promise<Widget | undefined>;
}
