import { z } from 'zod';
import { definition } from './widget';
import { graph } from './selection';

const text = z.string().trim().min(1);
const names = z.array(text);
const capabilities = z.strictObject({
  skills: names.optional(), plugins: names.optional(), tools: names.optional(),
});
const declaration = z.looseObject({
  id: text, title: text, purpose: text, keywords: names.optional(),
  requires: capabilities, recommends: capabilities.optional(),
  tool_notes: z.record(text, text).optional(),
  kinds: z.array(z.looseObject({ kind: text })),
  edges: z.array(z.looseObject({ pattern: text })),
  layout: z.looseObject({}).optional(),
});

export const template = z.strictObject({
  declaration,
  ...definition.pick({ code: true, dependencies: true }).shape,
  widgets: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/), z.uuid().lowercase()),
});
export const identity = z.strictObject({ templateId: z.uuid().lowercase() });
export const launch = identity.extend(graph.shape);
export type Template = z.infer<typeof template>;
export type Launch = z.infer<typeof launch>;
