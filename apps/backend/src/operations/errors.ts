import { z } from 'zod';
import { RecordErrors } from '../models/records';

export function failure(error: unknown) {
  if (error instanceof z.ZodError) return { status: 400, message: 'Invalid input',
    issues: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) };
  if (error instanceof RecordErrors) return { status: 400, message: 'Invalid records', issues: error.issues };
  if (error instanceof Error) {
    const { message } = error;
    if (error.name === 'TimeoutError') return { status: 504, message: 'Database request timed out' };
    if (message === 'Too many concurrent traversals') return { status: 429, message };
    if (message === 'Invalid cursor') return { status: 400, message };
    if (message === 'Graph changed, restart pagination') return { status: 409, message };
    if (message === 'Access denied') return { status: 403, message };
    if (/^(Graph|Node|Edge|Widget|Template) not found$/.test(message)) return { status: 404, message };
    if (message === 'Invalid edge endpoint') return { status: 400, message };
    if (message === 'Conflicting browser dependencies') return { status: 409, message };
    if (message.startsWith('Duplicate ') || message === 'Graph ID already in use') return { status: 409, message };
  }
  return { status: 500, message: 'Operation failed' };
}

export class LookupError extends Error {}

export function required<T>(value: T | undefined, entity: string) {
  if (!value) throw new LookupError(entity + ' not found');
  return value;
}
