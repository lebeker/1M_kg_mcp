import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GraphMember, Role } from '../../models/graph-member';
import { uuidLiteral } from './predicates';
import { query, request, transaction } from './client';

const uuid = z.uuid().lowercase();
export function user(uid: string, userId: string, graph: string, role: Role) {
  return {
    uid, 'dgraph.type': 'User', 'kg.userId': uuid.parse(userId),
    'kg.access': [{ uid: graph, 'kg.access|role': role }],
  };
}

// Bind g only through the caller's authorized edge. Upserts accept UUID literals only.
function scope(user: string, graph: string | undefined, permission: 'read' | 'edit' | 'manage') {
  const filter = {
    read: '@facets(eq(role,"owner") OR eq(role,"editor") OR eq(role,"viewer"))',
    edit: '@facets(eq(role,"owner") OR eq(role,"editor"))',
    manage: '@facets(eq(role,"owner"))',
  }[permission];
  return `var(func: eq(kg.userId, ${user})) {
    g as kg.access ${graph ? '@filter(eq(kg.graphId, ' + graph + '))' : ''} ${filter}
  }`;
}

export function readScope(userId: string, graphId?: string) {
  return scope(uuidLiteral(userId), graphId === undefined ? undefined : uuidLiteral(graphId), 'read');
}

export async function role(userId: string, graphId: string) {
  if (!uuid.safeParse(graphId).success) return;
  const { users } = await query<{users: {'kg.access'?: {'kg.access|role': Role}[]}[]}>(`
    query role($u: string, $g: string) {
      users(func: eq(kg.userId, $u)) {
        kg.access @filter(eq(kg.graphId, $g)) @facets(role) { uid }
      }
    }`, { $u: uuid.parse(userId), $g: graphId });
  return users[0]?.['kg.access']?.[0]?.['kg.access|role'];
}

export async function grant(owner: string, member: GraphMember) {
  const { userId, graphId, role } = member;
  if (role !== 'viewer' && role !== 'editor') throw new Error('Access denied');
  if (owner === userId) throw new Error('Cannot demote owner');
  const result = await request<{queries: {allowed: unknown[]}}>('/mutate?commitNow=true', {
    query: `{
      ${scope(uuidLiteral(owner), uuidLiteral(graphId), 'manage')}
      allowed(func: uid(g)) { uid }
      u as var(func: eq(kg.userId, ${uuidLiteral(userId)}))
    }`,
    mutations: [{ cond: '@if(eq(len(g), 1))', set: [user('uid(u)', userId, 'uid(g)', role), revision('uid(g)')] }],
  });
  if (!result.queries.allowed.length) throw new Error('Access denied');
}

// A common conflict key prevents a concurrent role change or deletion from
// committing independently of an edit authorized against an older snapshot.
export function revision(uid: string) {
  return { uid, 'kg.revision': randomUUID() };
}

export async function revoke(owner: string, graphId: string, userId: string) {
  if (owner === userId) throw new Error('Cannot revoke owner');
  const result = await request<{queries: {allowed: unknown[]}}>('/mutate?commitNow=true', {
    query: `{
      ${scope(uuidLiteral(owner), uuidLiteral(graphId), 'manage')}
      allowed(func: uid(g)) { uid }
      u as var(func: eq(kg.userId, ${uuidLiteral(userId)})) @filter(uid_in(kg.access, uid(g)))
    }`,
    mutations: [{ cond: '@if(eq(len(g), 1) AND eq(len(u), 1))',
      delete: [{ uid: 'uid(u)', 'kg.access': [{ uid: 'uid(g)' }] }], set: [revision('uid(g)')] }],
  });
  if (!result.queries.allowed.length) throw new Error('Access denied');
}

export type Read = <R>(body: string) => Promise<R>;
export type Change = { set?: object[]; delete?: object[] };
export type Ref = { uid: string };
export type Entity = Ref & { extra?: Ref[] };
export type Root = Entity & { types?: string[]; revision: string };

// Resolve membership and every subsequent read at the same Dgraph timestamp.
export function scoped<T>(userId: string, graphId: string, permission: 'read' | 'edit' | 'manage',
  work: (root: Root, read: Read, commit: (change: Change) => Promise<void>) => Promise<T>,
  deadline?: AbortSignal) {
  const access = scope('$user', '$graph', permission);
  const variables = { $user: uuid.parse(userId), $graph: uuid.parse(graphId) };
  return transaction(async tx => {
    const read: Read = body => tx.read(
      `query scoped($user: string, $graph: string) { ${access} ${body} }`, variables);
    const { roots } = await read<{roots: Root[]}>(
      'roots(func: uid(g)) { uid types: kg.edgeTypes revision: kg.revision }');
    if (!roots.length) {
      if (permission === 'read') return;
      throw new Error('Access denied');
    }
    return work(roots[0], read, tx.commit);
  }, deadline);
}
