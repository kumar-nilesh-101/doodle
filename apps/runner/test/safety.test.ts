/**
 * What hostile or broken code does to the runner. Runs against a runner container only
 * (RUNNER_URL, RUNNER_TOKEN), since the limits come from the container: memory, pids,
 * read-only filesystem. The network rule (no route out) comes from compose's internal
 * network and isn't tested here.
 */
import { describe, expect, test } from 'vitest';
import type { RunnerResult, RunRequest } from '@doodle/rounds';

const URL_ = process.env.RUNNER_URL;
const TOKEN = process.env.RUNNER_TOKEN ?? '';

async function run(req: RunRequest): Promise<RunnerResult> {
  const res = await fetch(`${URL_}/run`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(req) });
  expect(res.status).toBe(200);
  return (await res.json()) as RunnerResult;
}

async function healthy() {
  const res = await fetch(`${URL_}/health`);
  expect(res.ok).toBe(true);
}

const tsTest = (body: string): RunRequest => ({
  language: 'ts',
  files: [{ path: 'x.ts', content: 'export const x = 1;\n' }],
  tests: [{ stage: 'base', files: [{ path: 'x.test.ts', content: `import { test } from 'node:test';\nimport { spawn } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\n${body}\n` }] }],
  timeoutMs: 15_000,
});

describe.skipIf(!URL_)('runner safety (container)', () => {
  test('huge output is cut, not buffered', async () => {
    const r = await run(tsTest(`test('loud', () => { for (let i = 0; i < 200000; i++) console.log('x'.repeat(100)); });`));
    expect((r.stdout ?? '').length).toBeLessThan(40_000);
    await healthy();
  }, 60_000);

  test('a memory hog fails its test (the JVM heap is capped)', async () => {
    const r = await run({
      language: 'java',
      files: [{ path: 'Hog.java', content: 'public class Hog {}\n' }],
      tests: [{ stage: 'base', files: [{ path: 'HogTest.java', content: 'import org.junit.jupiter.api.Test;\nimport java.util.*;\nclass HogTest {\n  @Test void eats() { List<long[]> l = new ArrayList<>(); while (true) l.add(new long[10_000_000]); }\n}\n' }] }],
      timeoutMs: 30_000,
    });
    expect(r.tests[0].status).not.toBe('passed');
    expect(r.tests[0].message ?? '').toMatch(/OutOfMemoryError|did not|Timed out/);
    await healthy();
  }, 60_000);

  test('the source tree is read-only', async () => {
    const r = await run(tsTest(`test('write', () => { writeFileSync('/app/apps/runner/src/server.ts', 'pwned'); });`));
    expect(r.tests[0].status).toBe('failed');
    expect(r.tests[0].message).toMatch(/EROFS|read-only|EACCES/);
  }, 60_000);

  test('a process bomb hits the pids cap and is cleaned up', async () => {
    const r = await run(tsTest(`test('bomb', async () => { const kids = []; for (let i = 0; i < 2000; i++) { try { kids.push(spawn('sleep', ['60'])); } catch {} } await new Promise((r) => setTimeout(r, 500)); });`));
    expect(r.compiled).toBe(true);
    await healthy();
    // The run's process group was killed: a normal run works right after.
    const ok = await run(tsTest(`test('fine', () => {});`));
    expect(ok.tests[0].status).toBe('passed');
  }, 90_000);

  test('an endless loop is stopped by the time limit', async () => {
    const r = await run({ ...tsTest(`test('spin', () => { for (;;) {} });`), timeoutMs: 5_000 });
    expect(r.tests[0].status).not.toBe('passed');
    expect(r.durationMs).toBeLessThan(12_000);
    await healthy();
  }, 60_000);
});
