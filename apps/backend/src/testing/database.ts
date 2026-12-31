import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const project = 'kgtest-' + randomUUID();
const output = join(__dirname, '..');
const cwd = join(output, '../../..');
const env = { ...process.env, KG_PG_PORT: '0', KG_DGRAPH_PORT: '0', KG_PASSWORD: randomUUID() };
function compose(...args: string[]) {
  return execFileSync('docker', ['compose', '-p', project, ...args], { cwd, env, encoding: 'utf8' });
}

function main() {
  try {
    compose('up', '-d', '--wait');
    const port = (service: string, internal: string) =>
      compose('port', service, internal).trim().split(':').at(-1)!;
    const run = (...args: string[]) => execFileSync(process.execPath, args, {
      stdio: 'inherit', env: { ...env, KG_PG_PORT: port('postgres', '5432'),
        KG_DGRAPH_PORT: port('alpha', '8080'), KG_TEST_PROJECT: project },
    });
    run('--test', join(output, 'testing/startup.test.js'));
    run(join(output, 'storage/migrate.js'));
    run(join(output, 'storage/migrate.js'));
    if (process.argv.includes('--bench-vectors')) {
      run(join(cwd, 'apps/backend/benchmarks/vectors.cjs'));
      return;
    }
    run('--test', join(output, 'exchange.test.js'));
    run('--test', join(output, 'storage.test.js'));
    const tests = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter(name => name.endsWith('.test.ts') && !['exchange.test.ts', 'storage.test.ts', 'testing/startup.test.ts'].includes(name))
      .map(name => join(output, name.replace(/\.ts$/, '.js')));
    if (tests.length) run('--test', ...tests);
    if (process.argv.includes('--browser')) run(join(cwd, 'apps/web/discovery.test.mjs'));
    if (process.argv.includes('--bench')) run(join(output, 'testing/bench.js'));
    if (process.argv.includes('--bench-neighborhood')) run(join(output, 'testing/neighborhood-bench.js'));
  } finally {
    compose('down', '-v', '--timeout', '5');
  }
}

if (require.main === module) main();
