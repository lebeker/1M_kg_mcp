import { setTimeout as delay } from 'node:timers/promises';
import { dgraph } from '../../config';

class Aborted extends Error {}

async function post<T>(path: string, body: object, signal = AbortSignal.timeout(30000)) {
  const response = await fetch(dgraph() + path, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length) {
    const message = result.errors?.[0]?.message ?? response.statusText;
    if (/Transaction has been aborted/i.test(message)) throw new Aborted(message);
    throw new Error('Dgraph ' + path + ' failed: ' + message);
  }
  return { data: result.data as T, timestamp: result.extensions?.txn?.start_ts };
}

// Replay the entire read/validate/write operation only on a confirmed transaction abort.
async function retry<T>(work: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try { return await work(); }
    catch (error) {
      if (!(error instanceof Aborted) || attempt >= 4) throw error;
      await delay((10 + Math.random() * 20) * 2 ** attempt);
    }
  }
}

export function request<T>(path: string, body: object): Promise<T> {
  return retry(async () => (await post<T>(path, body)).data);
}

export function query<T>(query: string, variables: Record<string, string> = {}) {
  return request<T>('/query', { query, variables });
}

export type TransactionRead = <R>(query: string, variables?: Record<string, string>) => Promise<R>;

export function transaction<T>(work: (tx: {
  read: TransactionRead;
  commit(mutation: { set?: object[]; delete?: object[] }): Promise<void>;
}) => Promise<T>, deadline?: AbortSignal) {
  return retry(async () => {
    let timestamp: number | undefined;
    return work({
      async read<R>(query: string, variables?: Record<string, string>) {
        const result = await post<R>(timestamp ? '/query?startTs=' + timestamp : '/query', { query, variables }, deadline);
        if (!result.timestamp || (timestamp && timestamp !== result.timestamp))
          throw new Error('Invalid Dgraph transaction timestamp');
        timestamp = result.timestamp;
        return result.data;
      },
      async commit(mutation) {
        if (!timestamp) throw new Error('Missing Dgraph transaction');
        await post('/mutate?commitNow=true&startTs=' + timestamp, mutation);
      },
    });
  });
}
type Predicate = { predicate: string; index?: boolean; reverse?: boolean; upsert?: boolean };

export async function checkSchema() {
  const search = ['kg.passages', 'kg.embedding', 'kg.position', 'kg.fingerprint', 'kg.vectorHash', 'kg.searchVersion'];
  const { schema = [] } = await query<{schema?: Predicate[]}>(
    `schema(pred: [kg.userId, kg.graphId, kg.nodeId, kg.memberOf, kg.access, kg.revision, kg.date,
      kg.fragmentOf, ${search.join(', ')}]) { index reverse upsert }`);
  const predicates = new Map(schema.map(field => [field.predicate, field]));
  if (!search.every(key => predicates.has(key)) || !predicates.get('kg.fragmentOf')?.reverse
    || !predicates.get('kg.date')?.index || !predicates.has('kg.revision') || !['kg.userId', 'kg.graphId'].every(key => predicates.get(key)?.index && predicates.get(key)?.upsert)
    || !predicates.get('kg.nodeId')?.index || !predicates.get('kg.memberOf')?.reverse
    || !predicates.get('kg.access')?.reverse)
    throw new Error('Missing Dgraph schema. Run pnpm db:migrate');
}
