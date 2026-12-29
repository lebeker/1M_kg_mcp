import { properties } from './properties';
import { localId } from './local-id';
import { z } from 'zod';

export const node = z.strictObject({
  nodeId: localId,
  kind: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  properties,
});
export type NodeRecord = z.infer<typeof node>;
