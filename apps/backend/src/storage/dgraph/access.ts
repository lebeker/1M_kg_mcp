import { z } from 'zod';
import type { GraphMember, Role } from '../../models/graph-member';
import { query, request } from './client';

const uuid = z.uuid().lowercase();
export function user(uid: string, userId: string, graph: string, role: Role) {
  return {
    uid, 'dgraph.type': 'User', 'kg.userId': uuid.parse(userId),
    'kg.access': [{ uid: graph, 'kg.access|role': role }],
  };
}

// Bind g only through the caller's authorized edge. Upserts accept UUID literals only.
export function scope(userId: string, graphId: string, permission: 'read' | 'edit' | 'manage') {
  const filter = {
    read: '@facets(eq(role,"owner") OR eq(role,"editor") OR eq(role,"viewer"))',
    edit: '@facets(eq(role,"owner") OR eq(role,"editor"))',
    manage: '@facets(eq(role,"owner"))',
  }[permission];
  return `var(func: eq(kg.userId, "${uuid.parse(userId)}")) {
    g as kg.access @filter(eq(kg.graphId, "${uuid.parse(graphId)}")) ${filter}
  }`;
}

export async function role(userId: string, graphId: string) {
  if (!uuid.safeParse(graphId).success) return;
  const { users } = await query<{users: {'kg.access'?: {'kg.access|role': Role}[]}[]}>(`
    query role($u: string, $g: string) {
      users(func: eq(kg.userId, $u)) {
        kg.access @filter(eq(kg.graphId, $g)) @facets(role) { uid }
      }
    }`, { $u: userId, $g: graphId });
  return users[0]?.['kg.access']?.[0]?.['kg.access|role'];
}

export async function grant(owner: string, member: GraphMember) {
  const { userId, graphId, role } = member;
  if (role !== 'viewer' && role !== 'editor') throw new Error('Access denied');
  if (owner === userId) throw new Error('Cannot demote owner');
  const result = await request<{queries: {allowed: unknown[]}}>('/mutate?commitNow=true', {
    query: `{
      ${scope(owner, graphId, 'manage')}
      allowed(func: uid(g)) { uid }
      u as var(func: eq(kg.userId, "${uuid.parse(userId)}"))
    }`,
    mutations: [{ cond: '@if(eq(len(g), 1))', set: [user('uid(u)', userId, 'uid(g)', role)] }],
  });
  if (!result.queries.allowed.length) throw new Error('Access denied');
}
