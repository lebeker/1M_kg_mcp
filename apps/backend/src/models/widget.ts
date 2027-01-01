import { z } from 'zod';
import { searchRequest } from './search';
import { REACT_VERSION } from '../config';

const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const version = z.string().regex(/^\d+\.\d+\.\d+$/);
const description = z.string().trim().min(1);
const input = z.union([
  z.strictObject({
    nodeType: z.string().trim().min(1), many: z.boolean(), description,
    typeOnly: z.boolean().optional().describe('Allow direct selection when any node of this kind satisfies the input.'),
  }),
  z.strictObject({ graph: z.literal(true), description }),
]);

export const definition = z.object({
  name: z.string().trim().min(1),
  code: z.string().trim().min(1).max(64000),
  inputs: z.record(name, input).refine(inputs => Object.keys(inputs).length > 0),
  dependencies: z.record(z.string().regex(/^(@[a-z0-9-]+\/)?[a-z0-9-]+$/), version)
    .refine(deps => deps.react === REACT_VERSION && !('react-dom' in deps),
      `Declare react ${REACT_VERSION}. The wrapper supplies react-dom.`),
});
const id = z.uuid().lowercase();
const selection = z.strictObject({
  graphId: id.optional(),
  nodeIds: z.array(id).min(1).optional(),
});
export const catalog = selection.refine(s => !s.nodeIds || s.graphId, 'Selection requires graphId');
export const candidateRequest = searchRequest.pick({
  graphId: true, offset: true, pageSize: true,
}).extend({ widgetId: id, subject: searchRequest.shape.query.optional() });

export const display = selection.extend({
  widgetId: id,
  graphId: id,
  bindings: z.record(name, z.union([id, z.array(id).min(1)])).optional(),
}).refine(s => !(s.nodeIds && s.bindings), 'Use nodeIds or named bindings');
export type CandidateRequest = z.infer<typeof candidateRequest>;
export type Selection = z.infer<typeof selection>;

export type WidgetDefinition = z.infer<typeof definition>;
export type Widget = WidgetDefinition & { widgetId: string };
export type DisplayRequest = z.infer<typeof display>;
