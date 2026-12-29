import { properties } from './properties';
import { z } from 'zod';

export const node = z.strictObject({
  nodeId: z.uuid().lowercase(),
  kind: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  properties,
});
export type NodeRecord = z.infer<typeof node>;
