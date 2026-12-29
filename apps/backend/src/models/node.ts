import { z } from 'zod';

export const node = z.strictObject({
  nodeId: z.uuid().lowercase(),
  kind: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  properties: z.record(z.string(), z.json()),
});
export type NodeRecord = z.infer<typeof node>;

export type NodeSummary = Pick<NodeRecord, 'nodeId' | 'kind' | 'label' | 'description'> & {
  links: string[];
};
