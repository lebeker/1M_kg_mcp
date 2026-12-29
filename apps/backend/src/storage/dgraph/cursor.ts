import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { NeighborhoodRequest } from '../../models/neighborhood';

const secret = randomBytes(32);
const uid = z.string().regex(/^0x[0-9a-f]+$/);
const position = z.strictObject({
  revision: z.uuid(),
  depth: z.int().nonnegative().optional(),
  after: uid.optional(),
  // Resume a high-degree source without emitting that node twice.
  pending: z.strictObject({
    index: z.int().nonnegative(), target: uid.optional(), remaining: z.int().positive(),
  }).optional(),
});
export type Position = z.infer<typeof position>;

export function pageCursor(userId: string, request: NeighborhoodRequest, revision: string) {
  const { graphId, id, depth, cursor } = request;
  function sign(body: string) {
    return createHmac('sha256', secret).update(JSON.stringify([userId, graphId, id, body])).digest();
  }
  function encode(next: Position) {
    const body = Buffer.from(JSON.stringify(next)).toString('base64url');
    return body + '.' + sign(body).toString('base64url');
  }
  if (!cursor) return { position: { revision, depth } as Position, encode };
  const [body, signature] = cursor.split('.');
  const expected = sign(body).toString('base64url');
  if (!/^[\w-]+\.[\w-]+$/.test(cursor) || Buffer.byteLength(signature) !== expected.length
    || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new Error('Invalid cursor');
  const current = position.parse(JSON.parse(Buffer.from(body, 'base64url').toString()));
  if (depth !== undefined && depth !== current.depth) throw new Error('Invalid cursor');
  if (current.revision !== revision) throw new Error('Graph changed, restart pagination');
  return { position: current, encode };
}
