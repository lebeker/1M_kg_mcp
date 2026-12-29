import { z } from 'zod';
import { query, request } from './client';

const uuid = z.uuid().lowercase();

// Account and graph filters only accept canonical UUIDs.
export function uuidLiteral(id: string) {
  return JSON.stringify(uuid.parse(id));
}

// Reversible, safe DQL identifiers even for punctuation and non-ASCII types.
export function predicate(type: string) {
  return 'rel_' + Buffer.from(type, 'utf8').toString('hex');
}

// Dgraph's inferred UID schema lacks @reverse. Declare new relationship
// predicates before the first write, once validation and access checks pass.
export async function ensureRelations(types: string[], known: string[] = []) {
  const existing = new Set(known);
  const keys = [...new Set(types)].filter(type => !existing.has(type)).map(predicate);
  if (!keys.length) return;
  const { schema = [] } = await query<{ schema?: { predicate: string; reverse?: boolean }[] }>(
    `schema(pred: [${keys.join(',')}]) { reverse }`);
  const indexed = new Set(schema.filter(p => p.reverse).map(p => p.predicate));
  const declarations = keys.filter(key => !indexed.has(key)).map(key => key + ': [uid] @reverse .');
  if (declarations.length) await request('/alter', { schema: declarations.join('\n') });
}
