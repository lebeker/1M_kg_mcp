import type { z } from 'zod';
import type { Graph, searchRequest } from '../models/graph';
import type { resolutionRequest } from '../models/widget';
import { SearchProvider, SearchQuery, SearchResults } from './search';
import { Injectable } from '@nestjs/common';
import type { Caller } from '../models/caller';
import { Storage } from '../storage/storage';

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(private readonly store: Storage, private readonly provider: SearchProvider) {}

  private readableIds(caller: Caller, graphId?: string) {
    const ids = new Set(caller.grants.filter(g =>
      g.permission === 'read' && (graphId === undefined || graphId === g.graphId)
    ).map(g => g.graphId));
    return [...ids];
  }

  async getGraph(caller: Caller, graphId: string) {
    if (!this.readableIds(caller, graphId).length) throw new LookupError('Graph not found');
    const graph = await this.store.findGraph(graphId);
    if (!graph) throw new LookupError('Graph not found');
    return graph;
  }

  private async runSearch(request: SearchQuery): Promise<SearchResults> {
    if (!request.graphIds.length) return { graphs: [], fragments: [], nodes: [] };
    return this.provider.search(request);
  }

  async search(caller: Caller, request: z.infer<typeof searchRequest>) {
    return this.runSearch({
      graphIds: this.readableIds(caller, request.graphId),
      query: request.query, nodeType: request.nodeType, purpose: 'discovery',
    });
  }

  async resolveInputs(caller: Caller, request: z.infer<typeof resolutionRequest>) {
    const graphIds = this.readableIds(caller, request.graphId);
    const props: Record<string, Graph | Graph['nodes'] | Graph['nodes'][number] | null> = {};
    const missing: string[] = [];
    for (const [name, spec] of Object.entries(request.inputs)) {
      const { graphs, nodes } = await this.runSearch({
        graphIds, query: spec.description, purpose: 'binding',
        nodeType: 'nodeType' in spec ? spec.nodeType : undefined,
      });
      if ('kind' in spec) {
        const [best] = graphs;
        props[name] = best ? await this.getGraph(caller, best.graphId) : null;
        if (!best) missing.push(name);
      } else {
        props[name] = spec.many ? nodes.map(hit => hit.node) : nodes[0]?.node ?? null;
        if (!nodes.length) missing.push(name);
      }
    }
    return { props, missing };
  }

  async getNode(caller: Caller, graphId: string, id: string) {
    const allowed = caller.grants.some(grant =>
      grant.graphId === graphId && grant.permission === 'read');
    const node = allowed ? await this.store.findNode(graphId, id) : undefined;
    if (!node) throw new LookupError('Node not found');
    return { userId: caller.userId, node };
  }
}
