import { homedir } from 'node:os';
import { join } from 'node:path';

const model = 'Xenova/all-MiniLM-L6-v2';
const revision = '751bff37182d3f1213fa05d7196b954e230abad9';
export const modelVersion = model + '@' + revision + ':q8:1';

async function load() {
  const { pipeline } = await import('@huggingface/transformers');
  return pipeline('feature-extraction', model, {
    revision, dtype: 'q8', cache_dir: join(homedir(), '.cache', 'kg-mcp'),
    session_options: { intraOpNumThreads: 2 },
  });
}

let pending: ReturnType<typeof load> | undefined;
export async function embed(text: string[]): Promise<number[][]> {
  const encode = await (pending ??= load().catch(error => {
    pending = undefined;
    throw error;
  }));
  return (await encode(text, { pooling: 'mean', normalize: true })).tolist();
}
