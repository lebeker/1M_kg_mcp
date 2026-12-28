import { z } from 'zod';

export interface GraphNode {
  graphId: string;
  id: string;
  type: string;
  title: string;
  summary: string;
  links: string[];
}

export const properties = z.record(z.string(), z.json());
export const node = z.strictObject({
  nodeId: z.uuid().lowercase(),
  externalId: z.string().min(1).optional(),
  kind: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  properties,
});
export type NodeRecord = z.infer<typeof node>;
