import type { Graph, GraphNode } from '../models/graph';

interface Match {
  score: number;
  evidence: Array<{ field: string; nodeId?: string; term?: string; weight?: number }>;
}

export type SearchResults = {
  graphs: Array<Match & Pick<Graph, 'graphId' | 'title'>>;
  fragments: Array<Match & { graphId: string; edge: Graph['edges'][number]; nodes: GraphNode[] }>;
  nodes: Array<Match & { node: GraphNode }>;
}

export interface SearchQuery {
  // The caller's authorized scope. An empty list must yield no results.
  graphIds: string[];
  query: string;
  nodeType?: string;
  purpose: 'discovery' | 'binding';
}

export abstract class SearchProvider {
  // Apply graph and type constraints before ranking. For binding, omit weak matches.
  abstract search(request: SearchQuery): Promise<SearchResults>;
}
