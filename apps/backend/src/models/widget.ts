import { z } from 'zod';
import { REACT_VERSION } from '../config';

const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const version = z.string().regex(/^\d+\.\d+\.\d+$/);
export const definition = z.object({
  name: z.string().trim().min(1),
  code: z.string().trim().min(1).max(64000),
  inputs: z.record(name, z.object({
    nodeType: z.enum(['publication', 'topic']),
    many: z.boolean(),
    description: z.string().trim().min(1),
  })).refine(inputs => Object.keys(inputs).length > 0),
  dependencies: z.record(z.string().regex(/^(@[a-z0-9-]+\/)?[a-z0-9-]+$/), version)
    .refine(deps => deps.react === REACT_VERSION && !('react-dom' in deps),
      `Declare react ${REACT_VERSION}. The wrapper supplies react-dom.`),
});
export const display = z.object({
  widgetId: z.string(),
  graphId: z.string().min(1),
  bindings: z.record(name, z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])),
});

export type WidgetDefinition = z.infer<typeof definition>;
export type Widget = WidgetDefinition & { widgetId: string };
export type DisplayRequest = z.infer<typeof display>;
