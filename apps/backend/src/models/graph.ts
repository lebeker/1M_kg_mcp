import { z } from 'zod';

export const identifier = z.string().trim().min(1);
export const edge = z.object({
  from: identifier, to: identifier, label: z.string().optional(),
  dir: z.enum(['in', 'out', 'both']).optional(),
});

export interface GraphNode {
  graphId: string;
  id: string;
  type: string;
  title: string;
  summary: string;
  links: string[];
}

export interface Graph {
  graphId: string;
  title: string;
  nodes: GraphNode[];
  edges: z.infer<typeof edge>[];
}

export const searchRequest = z.object({
  query: identifier,
  graphId: identifier.optional(),
  nodeType: identifier.optional(),
}).strict();
