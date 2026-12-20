/**
 * Downloads the runner's test harness and debug adapter for local development into
 * apps/runner/.toolchains (the Docker image fetches the same files). Java, Go, Delve and
 * Node come from your system.
 *
 *   node tools/fetch-toolchains.ts
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'apps', 'runner', '.toolchains');
mkdirSync(dir, { recursive: true });

const files = [
  {
    name: 'junit-console.jar',
    url: 'https://repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/6.1.3/junit-platform-console-standalone-6.1.3.jar',
    sha256: 'e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec',
  },
  {
    name: 'js-debug.tar.gz',
    url: 'https://github.com/microsoft/vscode-js-debug/releases/download/v1.151.0/js-debug-dap-v1.151.0.tar.gz',
    sha256: 'e106f4b93e28240a6d02587709c9b243b866f0fa4a2db3fc44d6e7f69bef27d4',
  },
];

for (const f of files) {
  if (f.name === 'js-debug.tar.gz' && existsSync(join(dir, 'js-debug', 'src', 'dapDebugServer.js'))) continue;
  if (f.name !== 'js-debug.tar.gz' && existsSync(join(dir, f.name))) continue;
  console.log(`fetching ${f.name}`);
  const res = await fetch(f.url);
  if (!res.ok) throw new Error(`${f.url}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== f.sha256) throw new Error(`${f.name}: checksum ${got}, expected ${f.sha256}`);
  writeFileSync(join(dir, f.name), buf);
  if (f.name === 'js-debug.tar.gz') {
    mkdirSync(join(dir, 'js-debug'), { recursive: true });
    execFileSync('tar', ['-xzf', join(dir, f.name), '-C', join(dir, 'js-debug'), '--strip-components=1']);
    // The bundle is CommonJS; the runner's package.json says "module".
    writeFileSync(join(dir, 'js-debug', 'package.json'), '{"type":"commonjs"}\n');
    execFileSync('rm', [join(dir, f.name)]);
  }
}
console.log(`toolchains ready in ${dir}`);
