import { z } from 'zod';

const date = z.strictObject({ $date: z.iso.date() });

// Only a top-level property value can be tagged. Nested JSON stays opaque.
function tagged(value: unknown) {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, '$date');
}

export function isDate(value: unknown): value is z.infer<typeof date> {
  return tagged(value) && date.safeParse(value).success;
}

export const property = z.json().superRefine((value, ctx) => {
  if (tagged(value) && !isDate(value)) {
    ctx.addIssue({ code: 'custom', message: 'Expected {"$date":"YYYY-MM-DD"} with a valid calendar date' });
  }
}).describe('JSON value. Use {"$date":"YYYY-MM-DD"} for a calendar date. Strings stay text.');

export const properties = z.record(z.string(), property);
export type Properties = z.infer<typeof properties>;
