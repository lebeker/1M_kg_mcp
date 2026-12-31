import { homedir } from 'node:os';
import { join } from 'node:path';

const model = 'Xenova/multilingual-e5-small';
const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
export const modelVersion = model + '@' + revision + ':q8:2';

async function load() {
  const { pipeline } = await import('@huggingface/transformers');
  return pipeline('feature-extraction', model, {
    revision, dtype: 'q8', cache_dir: join(homedir(), '.cache', 'kg-mcp'),
    session_options: { intraOpNumThreads: 2 },
  });
}

let pending: ReturnType<typeof load> | undefined;
export async function embed(text: string[], role: 'query' | 'passage'): Promise<number[][]> {
  const encode = await (pending ??= load().catch(error => {
    pending = undefined;
    throw error;
  }));
  return (await encode(text.map(value => role + ': ' + value), { pooling: 'mean', normalize: true })).tolist();
}
