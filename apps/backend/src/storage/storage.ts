import type { GraphNode } from '../models/graph';
import type { Widget, WidgetDefinition } from '../models/widget';

export abstract class Storage {
  abstract findNode(graphId: string, id: string): Promise<GraphNode | undefined>;
  abstract createWidget(ownerId: string, data: WidgetDefinition): Promise<string>;
  abstract findWidget(ownerId: string, widgetId: string): Promise<Widget | undefined>;
}
