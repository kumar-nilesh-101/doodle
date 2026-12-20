/**
 * Fills Go's build cache once at startup, in the background: the standard library compiled
 * for tests, and again without optimizations for the debugger. Without it the first Go run
 * after a fresh cache takes several seconds, and the first debug session much longer.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './proc.ts';
import { childEnv, tools } from './toolchains.ts';

export async function warmGoCache() {
  const dir = await mkdtemp(join(process.env.RUNNER_TMP ?? tmpdir(), 'doodle-warm-'));
  try {
    await writeFile(join(dir, 'go.mod'), 'module warm\n\ngo 1.24\n');
    await writeFile(join(dir, 'w.go'), 'package warm\n\nimport (\n\t"errors"\n\t"fmt"\n\t"sort"\n\t"strings"\n\t"sync"\n)\n\nvar _ = []any{errors.New, fmt.Sprint, sort.Ints, strings.Join, &sync.Mutex{}}\n');
    await writeFile(join(dir, 'w_test.go'), 'package warm\n\nimport "testing"\n\nfunc TestWarm(t *testing.T) {}\n');
    await mkdir(join(dir, '.tmp'));
    const env = childEnv(dir);
    const started = performance.now();
    for (const flags of [[], ['-gcflags=all=-N -l']]) {
      const r = await run(tools.go, ['test', '-c', ...flags, '-o', '/dev/null', '.'], { cwd: dir, env, timeoutMs: 300_000 });
      if (r.code !== 0) throw new Error(r.stderr || r.stdout || `go exited with ${r.code}`);
    }
    console.log(`go build cache warm (${Math.round(performance.now() - started)} ms)`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
