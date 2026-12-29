import { properties } from './properties';
import { z } from 'zod';

export const edge = z.strictObject({
  edgeId: z.uuid().lowercase(),
  fromNodeId: z.uuid().lowercase(),
  toNodeId: z.uuid().lowercase(),
  type: z.string().trim().min(1).max(100),
  label: z.string(),
  direction: z.enum(['in', 'out', 'both', 'none']),
  properties,
});
export type Edge = z.infer<typeof edge>;
