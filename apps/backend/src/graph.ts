import { Inject, Injectable, Module } from '@nestjs/common';

export interface Caller {
  userId: string;
  grants: readonly { graphId: string; permission: 'read' }[];
}

export interface GraphNode {
  graphId: string;
  id: string;
  type: 'topic' | 'publication';
  title: string;
  summary: string;
  links: string[];
}

export interface GraphStore {
  find(graphId: string, id: string): Promise<GraphNode | undefined>;
}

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

class MemoryStore implements GraphStore {
  async find(graphId: string, id: string) {
    return fixtures.find(node => node.graphId === graphId && node.id === id);
  }
}

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(@Inject('GraphStore') private readonly store: GraphStore) {}

  async getNode(caller: Caller, graphId: string, id: string) {
    const allowed = caller.grants.some(grant =>
      grant.graphId === graphId && grant.permission === 'read');
    const node = allowed ? await this.store.find(graphId, id) : undefined;
    if (!node) throw new LookupError('Node not found');
    return { userId: caller.userId, node };
  }
}

@Module({
  providers: [GraphOperations, { provide: 'GraphStore', useClass: MemoryStore }],
  exports: [GraphOperations],
})
export class GraphModule {}
