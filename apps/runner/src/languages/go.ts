/**
 * Go: `go test -json` on an explicit file list (your files, the given ones and the test files),
 * so there's no module to set up and a test file can be left out.
 *
 * Sources build first (`go vet` would be slower and stricter); if they don't build, nothing
 * runs. If the test build fails as a whole, each group is tried on its own.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestResult } from '@doodle/rounds';
import { run } from '../proc.ts';
import { clip, declaredTests, fillMissing, MAX_STDOUT, ordered, relativize, row } from '../results.ts';
import { childEnv, tools } from '../toolchains.ts';
import type { TestGroup, Workspace } from '../workspace.ts';
import { budget, type LanguageRunner } from './types.ts';

const TEST_FUNC = /^func\s+(Test[A-Z_]\w*)\s*\(\s*\w+\s+\*testing\.T\s*\)/gm;

export async function writeGoMod(ws: Workspace) {
  await writeFile(join(ws.dir, 'go.mod'), 'module doodle\n\ngo 1.24\n');
}

interface GoEvent {
  Action: string;
  Test?: string;
  Output?: string;
  OutputType?: string;
  Elapsed?: number;
  ImportPath?: string;
}

export const go: LanguageRunner = {
  async run(ws, o) {
    const started = performance.now();
    const left = budget(o.timeoutMs);
    const env = childEnv(ws.dir);
    await writeGoMod(ws);
    const src = ws.sources.filter((f) => f.endsWith('.go'));
    const b = await run(tools.go, ['build', '-o', '/dev/null', ...src], { cwd: ws.dir, env, timeoutMs: left() });
    if (b.code !== 0) {
      return { compiled: false, compileOutput: clip(relativize(ws, cleanBuild(b.stderr || b.stdout)), 16_000), tests: [], durationMs: Math.round(performance.now() - started), ...(b.timedOut ? { timedOut: true } : {}) };
    }

    const goTest = (groups: TestGroup[], only?: string[]) => {
      const ms = left();
      // go's own -timeout fires a little before ours, so a hang reports where it was stuck.
      return run(
        tools.go,
        [
          'test',
          '-json',
          '-count=1',
          `-timeout=${Math.max(1, Math.floor((ms - 1500) / 1000))}s`,
          ...(only ? [`-run=^(${only.join('|')})$`] : []),
          ...src,
          ...groups.flatMap((g) => g.files),
        ],
        { cwd: ws.dir, env, timeoutMs: ms, maxOutput: 512_000 },
      );
    };

    const fileOf = new Map<string, TestGroup>();
    const declared: { group: TestGroup; name: string; id: string }[] = [];
    for (const g of ws.groups) {
      for (const d of await declaredTests(ws, g, TEST_FUNC)) {
        fileOf.set(d.name, g);
        declared.push({ group: g, name: d.name, id: d.name });
      }
    }

    const results: TestResult[] = [];
    const reported = new Set<string>();
    let stdout = '';
    let failure = '';
    let timedOut = false;
    const broken = new Map<TestGroup, string>();
    const take = (out: string) => {
      const p = parseGoJson(out);
      for (const t of p.tests) {
        const g = fileOf.get(t.name);
        if (!g || reported.has(t.name)) continue;
        reported.add(t.name);
        results.push(row(g, t.name, t.name, t.status, t.message ? relativize(ws, t.message) : undefined, t.durationMs));
        if (t.stdout.trim()) stdout += `── ${t.name} ──\n${relativize(ws, t.stdout)}`;
      }
      return p;
    };

    /**
     * Runs the groups' tests. A panic ends the test binary, so the tests after it never report:
     * run those again (without the one that panicked) until every test has reported.
     */
    const runGroups = async (groups: TestGroup[]) => {
      const r = await goTest(groups);
      if (r.timedOut) timedOut = true;
      const p = take(r.stdout);
      if (p.buildFailed) return { buildFailed: true, output: cleanBuild(p.buildOutput || r.stderr) };
      if (!p.tests.length && r.code !== 0 && !r.timedOut) failure = relativize(ws, (r.stderr || r.stdout).trim()).slice(0, 2000);
      for (let i = 0; i < 20 && !timedOut && left() > 2_000; i++) {
        const missing = declared.filter((d) => groups.includes(d.group) && !reported.has(d.name)).map((d) => d.name);
        if (!missing.length) break;
        const before = reported.size;
        const again = await goTest(groups, missing);
        if (again.timedOut) timedOut = true;
        take(again.stdout);
        if (reported.size === before) break;
      }
      return { buildFailed: false, output: '' };
    };

    if (ws.groups.length) {
      const all = await runGroups(ws.groups);
      if (all.buildFailed) {
        // Add groups one at a time on top of those that build: a later file may use an earlier
        // file's helpers (they share the package), never the other way round.
        const ok: TestGroup[] = [];
        for (const g of ws.groups) {
          const b = await run(tools.go, ['test', '-c', '-o', '/dev/null', ...src, ...[...ok, g].flatMap((x) => x.files)], { cwd: ws.dir, env, timeoutMs: left() });
          if (b.code === 0) ok.push(g);
          else broken.set(g, relativize(ws, cleanBuild(b.stderr || b.stdout)));
        }
        if (ok.length) await runGroups(ok);
      }
    }
    let rows = results;
    for (const [g, output] of broken) {
      rows = fillMissing(rows, declared.filter((d) => d.group === g), `This test file doesn't compile against your code:\n${output}`);
    }
    rows = fillMissing(rows, declared, timedOut ? 'Timed out before this test finished.' : failure ? `The tests didn't start:\n${failure}` : 'This test did not run.');
    return {
      compiled: true,
      tests: ordered(ws, rows),
      ...(stdout ? { stdout: clip(stdout, MAX_STDOUT) } : {}),
      durationMs: Math.round(performance.now() - started),
      ...(timedOut ? { timedOut: true } : {}),
    };
  },
};

/** Drops the "# command-line-arguments" header lines go prints before build errors. */
function cleanBuild(s: string): string {
  return s
    .split('\n')
    .filter((l) => !/^# command-line-arguments/.test(l))
    .join('\n')
    .trim();
}

export function parseGoJson(out: string) {
  const tests = new Map<string, { name: string; status: TestResult['status']; errors: string[]; other: string[]; durationMs: number; done: boolean }>();
  let buildFailed = false;
  let buildOutput = '';
  let packageOutput = '';
  for (const line of out.split('\n')) {
    if (!line.startsWith('{')) continue;
    let e: GoEvent;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.Action === 'build-output') buildOutput += e.Output ?? '';
    if (e.Action === 'build-fail') buildFailed = true;
    if (!e.Test) {
      if (e.Action === 'output' && e.OutputType !== 'frame') packageOutput += e.Output ?? '';
      continue;
    }
    // Subtests (TestX/case) report into their top-level test.
    const top = e.Test.split('/')[0];
    let t = tests.get(top);
    if (!t) tests.set(top, (t = { name: top, status: 'error', errors: [], other: [], durationMs: 0, done: false }));
    if (e.Action === 'output') {
      const text = e.Output ?? '';
      if (e.OutputType === 'frame' || /^(=== (RUN|PAUSE|CONT|NAME)|--- (PASS|FAIL|SKIP))/.test(text.trim())) continue;
      if (e.OutputType === 'error' || /^\s+\S+_test\.go:\d+:/.test(text) || /^panic: /.test(text)) t.errors.push(text);
      else t.other.push(text);
    } else if (e.Test === top && ['pass', 'fail', 'skip'].includes(e.Action)) {
      t.status = e.Action === 'pass' ? 'passed' : e.Action === 'skip' ? 'skipped' : 'failed';
      t.durationMs = (e.Elapsed ?? 0) * 1000;
      t.done = true;
    }
  }
  // A test that panicked never gets its own "fail": the panic shows up in the package output.
  const result = [...tests.values()].map((t) => {
    let message = t.errors.join('').replace(/^\s+/gm, (s) => (s.length > 4 ? '  ' : '')).trim();
    let status = t.status;
    // After a panic, the goroutine trace arrives as plain output: it belongs in the message.
    let printed = t.other.join('');
    const trace = printed.search(/^goroutine \d+ \[/m);
    if (trace >= 0 && /panic: /.test(message + printed)) {
      const frames = userFrames(printed.slice(trace));
      printed = printed.slice(0, trace).replace(/^\[signal [^\]]*\]\n?/gm, '');
      if (frames) message = `${message}\n${frames}`.trim();
    }
    if (!t.done) {
      status = 'error';
      message = (message + '\n' + panicOf(packageOutput + printed)).trim() || 'The test did not finish.';
    } else if (status === 'failed' && !message) {
      message = printed.trim();
    }
    return { name: t.name, status, message: message || undefined, stdout: t.done ? printed : '', durationMs: t.durationMs };
  });
  return { tests: result, buildFailed, buildOutput };
}

function panicOf(s: string): string {
  const i = s.search(/^panic: /m);
  if (i < 0) return /test timed out/.test(s) ? 'Timed out.' : '';
  const rest = s.slice(i);
  return [rest.split('\n')[0], userFrames(rest)].filter(Boolean).join('\n');
}

/** The frames of a goroutine trace that are in your files (not the runtime's or testing's). */
function userFrames(trace: string): string {
  const lines = trace.split('\n');
  const keep: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const loc = lines[i].match(/^\s+(\S+\.go):(\d+)/);
    if (!loc || /\/(src|libexec\/src)\/(runtime|testing|internal)\//.test(loc[1]) || loc[1].includes('/go/src/')) continue;
    const fn = (lines[i - 1] ?? '').replace(/^command-line-arguments\./, '').replace(/\(0x[^)]*\)$/, '()');
    keep.push(`  at ${fn} (${loc[1].split('/').pop()}:${loc[2]})`);
    if (keep.length >= 6) break;
  }
  return keep.join('\n');
}
