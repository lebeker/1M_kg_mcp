import { randomUUID } from 'node:crypto';
import type { GraphNode } from '../models/graph';
import type { Widget, WidgetDefinition } from '../models/widget';
import { Storage } from './storage';

const fixtures: GraphNode[] = [
  {
    graphId: 'biology', id: 'P1', type: 'publication',
    title: 'Replicative lifespan in budding yeast',
    summary: 'Counts the buds produced by individual yeast cells over their lifetime.',
    links: [],
  },
  {
    graphId: 'biology', id: 'P2', type: 'publication',
    title: 'Yeast fermentation temperatures',
    summary: 'Compares fermentation rates across a range of temperatures.',
    links: [],
  },
  {
    graphId: 'biology', id: 'T1', type: 'topic',
    title: 'Cellular ageing in yeast',
    summary: 'How yeast cells change as they divide.',
    links: ['P1'],
  },
  {
    graphId: 'materials', id: 'P3', type: 'publication',
    title: 'Ageing of steel components',
    summary: 'Tracks changes in steel after repeated heating and cooling.',
    links: [],
  },
];

export class MemoryStorage extends Storage {
  private readonly widgets = new Map<string, { ownerId: string; widget: Widget }>();

  async findNode(graphId: string, id: string) {
    return fixtures.find(node => node.graphId === graphId && node.id === id);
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
