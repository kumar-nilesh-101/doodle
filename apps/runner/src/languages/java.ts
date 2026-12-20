/**
 * Java: javac, then the JUnit console launcher with its XML report.
 *
 * Sources compile first; if they don't, nothing runs (compiled: false). Test classes compile
 * together, and if that fails, group by group, so a hidden test that doesn't compile against
 * your code fails only its own tests.
 */
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestResult } from '@doodle/rounds';
import { run } from '../proc.ts';
import { clip, declaredTests, fillMissing, MAX_STDOUT, ordered, relativize, row } from '../results.ts';
import { childEnv, tools } from '../toolchains.ts';
import type { TestGroup, Workspace } from '../workspace.ts';
import { budget, type LanguageRunner } from './types.ts';

const TEST_METHOD = /@Test\b[\s\S]*?\bvoid\s+([A-Za-z_]\w*)\s*\(/g;

export const className = (file: string) => file.replace(/\.java$/, '');

export async function compileJava(ws: Workspace, left: () => number) {
  const env = childEnv(ws.dir);
  const cp = tools.junitJar;
  const main = join(ws.dir, '.out', 'main');
  const test = join(ws.dir, '.out', 'test');
  await mkdir(main, { recursive: true });
  await mkdir(test, { recursive: true });
  const src = ws.sources.filter((f) => f.endsWith('.java'));
  const javac = (out: string, classpath: string, files: string[]) =>
    run(tools.javac, ['-g', '-nowarn', '-encoding', 'UTF-8', '-d', out, '-cp', classpath, ...files], { cwd: ws.dir, env, timeoutMs: left() });

  if (src.length) {
    const r = await javac(main, cp, src);
    if (r.code !== 0) return { ok: false as const, output: relativize(ws, r.stderr || r.stdout), timedOut: r.timedOut };
  }
  const testCp = `${cp}:${main}`;
  const all = ws.groups.flatMap((g) => g.files);
  const broken = new Map<TestGroup, string>();
  if (all.length) {
    const r = await javac(test, testCp, all);
    if (r.code !== 0) {
      for (const g of ws.groups) {
        const one = await javac(test, testCp, g.files);
        if (one.code !== 0) broken.set(g, relativize(ws, one.stderr || one.stdout));
      }
    }
  }
  return { ok: true as const, main, test, broken };
}

export const java: LanguageRunner = {
  async run(ws, o) {
    const started = performance.now();
    const left = budget(o.timeoutMs);
    const c = await compileJava(ws, left);
    if (!c.ok) return { compiled: false, compileOutput: clip(c.output, 16_000), tests: [], durationMs: Math.round(performance.now() - started), ...(c.timedOut ? { timedOut: true } : {}) };

    const runnable = ws.groups.filter((g) => !c.broken.has(g));
    const classes = runnable.flatMap((g) => g.files.map(className));
    let results: TestResult[] = [];
    let stdout = '';
    let timedOut = false;
    if (classes.length) {
      const reports = join(ws.dir, '.out', 'reports');
      const r = await run(
        tools.java,
        [
          '-XX:+UseSerialGC',
          '-Xmx384m',
          '-XX:TieredStopAtLevel=1',
          '-Xss2m',
          '-jar',
          tools.junitJar,
          'execute',
          '--disable-banner',
          '--details=none',
          '--disable-ansi-colors',
          '-cp',
          `${c.main}:${c.test}`,
          ...classes.flatMap((k) => ['--select-class', k]),
          '--reports-dir',
          reports,
          '--config=junit.platform.output.capture.stdout=true',
          '--config=junit.platform.output.capture.stderr=true',
        ],
        { cwd: ws.dir, env: childEnv(ws.dir), timeoutMs: left() },
      );
      timedOut = r.timedOut;
      const xml = await readReport(reports);
      const parsed = parseJUnitXml(xml);
      for (const t of parsed) {
        const group = ws.groupOf.get(`${t.className}.java`);
        if (!group) continue;
        results.push(row(group, t.method, `${t.className}#${t.method}`, t.status, t.message ? relativize(ws, t.message) : undefined, t.durationMs));
        if (t.stdout.trim()) stdout += `── ${t.method} ──\n${relativize(ws, t.stdout).replace(/^\n+/, '')}`;
      }
      if (!parsed.length && r.code !== 0 && !timedOut) stdout += relativize(ws, r.stderr || r.stdout);
    }

    const declared = [];
    for (const g of ws.groups) {
      for (const d of await declaredTests(ws, g, TEST_METHOD)) declared.push({ group: g, name: d.name, id: `${className(d.file)}#${d.name}` });
    }
    for (const [g, output] of c.broken) {
      results = fillMissing(results, declared.filter((d) => d.group === g), `This test file doesn't compile against your code:\n${output}`);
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

async function readReport(dir: string): Promise<string> {
  try {
    const names = await readdir(dir);
    const parts = await Promise.all(names.filter((n) => n.startsWith('TEST-') && n.endsWith('.xml')).map((n) => readFile(join(dir, n), 'utf8')));
    return parts.join('\n');
  } catch {
    return '';
  }
}

export interface JUnitCase {
  className: string;
  method: string;
  status: TestResult['status'];
  message?: string;
  stdout: string;
  durationMs: number;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : undefined;
};
const cdata = (s: string) => {
  const m = s.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return m ? m[1] : decode(s.replace(/<[^>]+>/g, ''));
};

/** Reads JUnit's legacy XML report: one <testcase> per test method. */
export function parseJUnitXml(xml: string): JUnitCase[] {
  const out: JUnitCase[] = [];
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const head = m[1];
    const body = m[2] ?? '';
    const cls = attr(head, 'classname') ?? '';
    const name = (attr(head, 'name') ?? '').replace(/\(.*\)$/, '');
    let status: TestResult['status'] = 'passed';
    let message: string | undefined;
    const problem = body.match(/<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>|<(failure|error)\b([^>]*)\/>/);
    if (problem) {
      status = (problem[1] ?? problem[4]) === 'failure' ? 'failed' : 'error';
      const text = problem[3] ? cdata(problem[3]) : (attr(problem[2] ?? problem[5], 'message') ?? '');
      message = trimTrace(text, cls);
    } else if (/<skipped\b/.test(body)) {
      status = 'skipped';
    }
    // The first <system-out> is JUnit's own (unique-id / display-name); captured output follows.
    const outs = [...body.matchAll(/<system-out>([\s\S]*?)<\/system-out>/g)].map((x) => cdata(x[1])).filter((t) => !/^\s*unique-id: /.test(t));
    out.push({ className: cls, method: name, status, message, stdout: outs.join('').replace(/^\s*\n/, ''), durationMs: Number(attr(head, 'time') ?? 0) * 1000 });
  }
  return out;
}

/** Keeps the exception line and the frames in your code, dropping JUnit's and the JDK's. */
function trimTrace(text: string, testClass: string): string {
  const lines = text.split('\n');
  const keep: string[] = [];
  for (const l of lines) {
    const frame = l.match(/^\s+at ([\w$.]+)\(/);
    if (!frame) {
      keep.push(l);
      continue;
    }
    const where = frame[1];
    if (/^(org\.junit|org\.opentest4j|java\.|jdk\.|sun\.)/.test(where)) continue;
    keep.push(l);
    if (where.startsWith(`${testClass}.`)) break;
  }
  return keep.join('\n').trim();
}
