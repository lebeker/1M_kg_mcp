import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const project = 'kgtest-' + randomUUID();
const cwd = join(__dirname, '../../../..');
const env = { ...process.env, KG_PG_PORT: '0', KG_DGRAPH_PORT: '0', KG_PASSWORD: randomUUID() };
function compose(...args: string[]) {
  return execFileSync('docker', ['compose', '-p', project, ...args], { cwd, env, encoding: 'utf8' });
}

if (require.main === module) {
  try {
    compose('up', '-d', '--wait');
    const port = (service: string, internal: string) =>
      compose('port', service, internal).trim().split(':').at(-1)!;
    const run = (...args: string[]) => execFileSync(process.execPath, args, {
      stdio: 'inherit', env: { ...env, KG_PG_PORT: port('postgres', '5432'),
        KG_DGRAPH_PORT: port('alpha', '8080'), KG_TEST_PROJECT: project },
    });
    run('dist/storage/migrate.js');
    run('dist/storage/migrate.js');
    run('--test', 'dist/storage.test.js');
    run('--test', 'dist/lookup.test.js', 'dist/widgets.test.js');
    if (process.argv.includes('--bench')) run('dist/testing/bench.js');
  } finally {
    compose('down', '-v', '--timeout', '5');
  }
}
