import { randomUUID } from 'node:crypto';
import type { Graph } from '../models/graph';
import type { Widget, WidgetDefinition } from '../models/widget';
import { Storage } from './storage';

import biology from './biology.json';
import materials from './materials.json';
import { importGraph } from './import';

export class MemoryStorage extends Storage {
  private readonly widgets = new Map<string, { ownerId: string; widget: Widget }>();

  private readonly graphs = new Map<string, Graph>([
    ['biology', importGraph('biology', biology)],
    ['materials', importGraph('materials', materials)],
  ]);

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
