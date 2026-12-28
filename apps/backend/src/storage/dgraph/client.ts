import { dgraph } from '../../config';

export async function request<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(dgraph() + path, {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': typeof body === 'string' ? 'application/dql' : 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length)
    throw new Error('Dgraph ' + path + ' failed: ' + (result.errors?.[0]?.message ?? response.status));
  return result.data;
}

export function query<T>(query: string, variables: Record<string, string> = {}) {
  return request<T>('/query', { query, variables });
}
