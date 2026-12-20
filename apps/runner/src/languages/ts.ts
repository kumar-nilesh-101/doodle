/**
 * TypeScript: Node runs it directly (type stripping), with node:test as the harness.
 *
 * There is no type check: like a whiteboard interview, the tests decide. A preflight loads
 * your files first so syntax errors come back as compile output with a location.
 */
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { TestResult } from '@doodle/rounds';
import { run } from '../proc.ts';
import { clip, fillMissing, MAX_STDOUT, ordered, relativize, row } from '../results.ts';
import { childEnv, tools } from '../toolchains.ts';
import type { Workspace } from '../workspace.ts';
import { budget, type LanguageRunner } from './types.ts';

const TEST_CALL = /\b(?:test|it)\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;

export const tsTestId = (file: string, name: string) => `${file}::${name}`;

/** Node flags that keep user code honest: no network permission model yet, but no addons or child processes. */
export const NODE_FLAGS = ['--disable-warning=ExperimentalWarning', '--stack-trace-limit=20'];

const cleanStack = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s+at .*(node:internal|node:test|\(node:|preflight\.mjs)/.test(l) && !/^Node\.js v\d/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const ts: LanguageRunner = {
  async run(ws, o) {
    const started = performance.now();
    const left = budget(o.timeoutMs);
    const env = childEnv(ws.dir);
    const src = ws.sources.filter((f) => /\.(ts|mts|js|mjs)$/.test(f));
    if (src.length) {
      const p = await run(tools.node, [...NODE_FLAGS, tools.tsPreflight, ...src.map((f) => join(ws.dir, f))], { cwd: ws.dir, env, timeoutMs: Math.min(left(), 10_000) });
      if (p.code !== 0) {
        return {
          compiled: false,
          compileOutput: clip(relativize(ws, cleanStack(p.stderr || p.stdout || (p.timedOut ? 'Loading your files timed out (code at the top level that never ends?).' : ''))), 16_000),
          tests: [],
          durationMs: Math.round(performance.now() - started),
          ...(p.timedOut ? { timedOut: true } : {}),
        };
      }
    }

    const declared: { group: (typeof ws.groups)[number]; name: string; id: string }[] = [];
    for (const g of ws.groups) {
      for (const file of g.files) {
        const text = await readFile(join(ws.dir, file), 'utf8');
        for (const m of text.matchAll(TEST_CALL)) declared.push({ group: g, name: unescape(m[2]), id: tsTestId(file, unescape(m[2])) });
      }
    }

    const files = ws.groups.flatMap((g) => g.files);
    let results: TestResult[] = [];
    let stdout = '';
    let timedOut = false;
    if (files.length) {
      const dest = join(ws.dir, '.results.jsonl');
      const ms = left();
      const r = await run(
        tools.node,
        [...NODE_FLAGS, '--test', `--test-timeout=${Math.max(1000, ms - 1500)}`, `--test-reporter=${tools.tsReporter}`, `--test-reporter-destination=${dest}`, ...files],
        { cwd: ws.dir, env, timeoutMs: ms },
      );
      timedOut = r.timedOut;
      let lines: string[] = [];
      try {
        lines = (await readFile(dest, 'utf8')).split('\n').filter(Boolean);
      } catch {
        /* nothing reported */
      }
      const stderrOf = new Map<string, string>();
      const loadFailed = new Map<string, string>();
      for (const line of lines) {
        let e: { t: string; name?: string; nesting?: number; file?: string; line?: number; kind?: string; failureType?: string; ms?: number; message?: string };
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        const file = e.file ? basename(e.file) : '';
        if (e.t === 'out') stdout += e.message ?? '';
        else if (e.t === 'err') stderrOf.set(file, (stderrOf.get(file) ?? '') + (e.message ?? ''));
        else if (e.kind === 'suite') continue;
        else {
          const group = ws.groupOf.get(file);
          if (!group) continue;
          // The file itself failing (it didn't load) is reported as a test named after the file.
          if (e.t === 'fail' && e.nesting === 0 && e.name === file && e.line === 1) {
            loadFailed.set(file, '');
            continue;
          }
          const status = e.t === 'pass' ? 'passed' : e.t === 'skip' ? 'skipped' : e.failureType === 'cancelledByParent' ? 'error' : 'failed';
          results.push(row(group, e.name ?? '', tsTestId(file, e.name ?? ''), status, e.message ? relativize(ws, cleanStack(e.message)) : undefined, e.ms));
        }
      }
      for (const file of loadFailed.keys()) {
        const why = cleanStack(stderrOf.get(file) ?? '') || 'The test file failed to load.';
        results = fillMissing(results, declared.filter((d) => d.id.startsWith(`${file}::`)), `This test file failed to load:\n${relativize(ws, why)}`);
      }
      if (!lines.length && r.code !== 0 && !timedOut) stdout += relativize(ws, r.stderr);
    }
    results = fillMissing(results, declared, timedOut ? 'Timed out before this test finished.' : 'This test did not run.');
    return {
      compiled: true,
      tests: ordered(ws, results),
      ...(stdout ? { stdout: clip(stdout, MAX_STDOUT) } : {}),
      durationMs: Math.round(performance.now() - started),
      ...(timedOut ? { timedOut: true } : {}),
    };
  },
};

function unescape(s: string): string {
  return s.replace(/\\(.)/g, '$1');
}
