import type { z } from 'zod';
import type { User } from '../models/user';

export function operation<S extends z.ZodObject>(schema: S, description: string, readOnly: boolean,
  run: (caller: User, data: z.output<S>) => Promise<Record<string, unknown>>) {
  return {
    schema, description, readOnly,
    execute: (caller: User, input: unknown) => run(caller, schema.parse(input)),
  };
}
