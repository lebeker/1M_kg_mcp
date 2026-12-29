import { z } from 'zod';

const uuid = z.uuid().lowercase();

// Account and graph filters only accept canonical UUIDs.
export function uuidLiteral(id: string) {
  return JSON.stringify(uuid.parse(id));
}

// Reversible, safe DQL identifiers even for punctuation and non-ASCII types.
export function predicate(type: string) {
  return 'rel_' + Buffer.from(type, 'utf8').toString('hex');
}
