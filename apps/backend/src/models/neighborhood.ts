import { z } from 'zod';
import { item } from './selection';

export const neighborhoodRequest = item.extend({
  depth: z.int().nonnegative().optional(),
  pageSize: z.int().positive().max(1000).default(100),
  cursor: z.string().min(1).max(1024).optional(),
});
export type NeighborhoodRequest = z.infer<typeof neighborhoodRequest>;
