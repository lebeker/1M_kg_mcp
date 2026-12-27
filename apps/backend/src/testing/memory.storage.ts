import { randomUUID } from 'node:crypto';
import type { Graph } from '../models/graph';
import type { Widget, WidgetDefinition } from '../models/widget';
import { Storage } from '../storage/storage';

export class MemoryStorage extends Storage {
  private readonly widgets = new Map<string, { ownerId: string; widget: Widget }>();

  constructor(private readonly graphs: Map<string, Graph>) {
    super();
  }

  async findGraph(graphId: string) {
    return this.graphs.get(graphId);
  }

  async findNode(graphId: string, id: string) {
    return this.graphs.get(graphId)?.nodes.find(node => node.id === id);
  }

  async createWidget(ownerId: string, data: WidgetDefinition) {
    const widgetId = randomUUID();
    this.widgets.set(widgetId, { ownerId, widget: { ...data, widgetId } });
    return widgetId;
  }

  async findWidget(ownerId: string, widgetId: string) {
    const entry = this.widgets.get(widgetId);
    return entry?.ownerId === ownerId ? entry.widget : undefined;
  }
}
