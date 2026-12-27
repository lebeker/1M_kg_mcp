import type { z } from 'zod';
import type { Graph, searchRequest } from '../models/graph';
import type { resolutionRequest } from '../models/widget';
import { fits, search } from './search';
import { Injectable } from '@nestjs/common';
import type { Caller } from '../models/caller';
import { Storage } from '../storage/storage';

export class LookupError extends Error {}

@Injectable()
export class GraphOperations {
  constructor(private readonly store: Storage) {}

  async accessibleGraphs(caller: Caller, graphId?: string) {
    const ids = new Set(caller.grants.filter(g =>
      g.permission === 'read' && (graphId === undefined || graphId === g.graphId)
    ).map(g => g.graphId));
    const graphs = await Promise.all([...ids].map(id => this.store.findGraph(id)));
    return graphs.filter(g => g !== undefined);
  }

  async search(caller: Caller, request: z.infer<typeof searchRequest>) {
    const graphs = await this.accessibleGraphs(caller, request.graphId);
    return search(graphs, request.query, request.nodeType);
  }

  async resolveInputs(caller: Caller, request: z.infer<typeof resolutionRequest>) {
    const graphs = await this.accessibleGraphs(caller, request.graphId);
    const props: Record<string, Graph | Graph['nodes'] | Graph['nodes'][number] | null> = {};
    const missing: string[] = [];
    for (const [name, spec] of Object.entries(request.inputs)) {
      if ('kind' in spec) {
        const best = search(graphs, spec.description).graphs.find(hit => fits(spec.description, hit));
        props[name] = graphs.find(g => g.graphId === best?.graphId) ?? null;
        if (!best) missing.push(name);
      } else {
        const nodes = search(graphs, spec.description, spec.nodeType).nodes
          .filter(hit => fits(spec.description, hit));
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
