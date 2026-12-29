import { properties } from './properties';
import { localId } from './local-id';
import { z } from 'zod';

export const edge = z.strictObject({
  edgeId: localId,
  fromNodeId: localId,
  toNodeId: localId,
  type: z.string().trim().min(1).max(100),
  label: z.string(),
  direction: z.enum(['in', 'out', 'both', 'none']),
  properties,
});
export type Edge = z.infer<typeof edge>;
