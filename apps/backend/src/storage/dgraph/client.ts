import { setTimeout as delay } from 'node:timers/promises';
import { dgraph } from '../../config';

export async function request<T>(path: string, body: object): Promise<T> {
  const json = JSON.stringify(body);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(dgraph() + path, {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json' }, body: json,
    });
    const result = await response.json();
    if (response.ok && !result.errors?.length) return result.data;
    const message = result.errors?.[0]?.message ?? response.statusText;
    // Only retry an explicit Dgraph transaction abort. A network timeout may follow a commit.
    if (attempt >= 4 || !/Transaction has been aborted/i.test(message))
      throw new Error('Dgraph ' + path + ' failed: ' + message);
    await delay((10 + Math.random() * 20) * 2 ** attempt);
  }
}

export function query<T>(query: string, variables: Record<string, string> = {}) {
  return request<T>('/query', { query, variables });
}

type Predicate = { predicate: string; index?: boolean; reverse?: boolean; upsert?: boolean };

export async function checkSchema() {
  const { schema = [] } = await query<{schema?: Predicate[]}>(
    'schema(pred: [kg.userId, kg.graphId, kg.nodeId, kg.memberOf, kg.access]) { index reverse upsert }');
  const predicates = new Map(schema.map(field => [field.predicate, field]));
  if (!['kg.userId', 'kg.graphId'].every(key => predicates.get(key)?.index && predicates.get(key)?.upsert)
    || !predicates.get('kg.nodeId')?.index || !predicates.get('kg.memberOf')?.reverse
    || !predicates.get('kg.access')?.reverse)
    throw new Error('Missing Dgraph schema. Run pnpm db:migrate');
}
