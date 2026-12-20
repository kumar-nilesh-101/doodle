/**
 * Checks every LLD problem's code in every language, through the real runner:
 *
 *  - the reference solution passes all stages' public and hidden tests (with every stage's
 *    given files, as at the end of an attempt);
 *  - the starter compiles and fails the base stage (so the tests test something).
 *
 *   node tools/verify-lld.ts [problem-id ...] [--lang ts] [--runner http://host:8788]
 *
 * Without --runner it runs in-process with the local toolchains (apps/runner).
 */
import { join } from 'node:path';
import { givenFiles, loadCatalog, type LanguagePack } from '@doodle/content';
import type { Language, RunnerResult, RunRequest, Stage } from '@doodle/rounds';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const runnerUrl = flag('--runner');
const onlyLang = flag('--lang') as Language | undefined;
const only = new Set(args);

const run: (req: RunRequest) => Promise<RunnerResult> = runnerUrl
  ? async (req) => {
      const res = await fetch(`${runnerUrl.replace(/\/$/, '')}/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(process.env.RUNNER_TOKEN ? { authorization: `Bearer ${process.env.RUNNER_TOKEN}` } : {}) },
        body: JSON.stringify(req),
      });
      if (!res.ok) throw new Error(`runner: ${res.status} ${await res.text()}`);
      return (await res.json()) as RunnerResult;
    }
  : (await import('../apps/runner/src/run.ts')).runTests;

function request(lang: Language, pack: LanguagePack, stages: Stage[], upTo: number, own: { path: string; content: string }[], hidden: boolean): RunRequest {
  const given = givenFiles(pack, stages, upTo);
  const givenPaths = new Set(given.map((g) => g.path));
  const tests: RunRequest['tests'] = [];
  for (const st of stages.slice(0, upTo + 1)) {
    tests.push({ stage: st.id, files: pack.tests[st.id].public });
    if (hidden && pack.tests[st.id].hidden.length) tests.push({ stage: st.id, hidden: true, files: pack.tests[st.id].hidden });
  }
  return { language: lang, files: [...own.filter((f) => !givenPaths.has(f.path)), ...given], tests, timeoutMs: 60_000 };
}

const catalog = loadCatalog(join(import.meta.dirname, '..', 'content'));
let failures = 0;
for (const p of catalog.problems.values()) {
  if (p.round !== 'lld' || (only.size && !only.has(p.id))) continue;
  for (const [lang, pack] of Object.entries(p.languages) as [Language, LanguagePack][]) {
    if (onlyLang && lang !== onlyLang) continue;
    const problems: string[] = [];

    const ref = await run(request(lang, pack, p.stages, p.stages.length - 1, pack.reference, true));
    if (!ref.compiled) problems.push(`reference doesn't compile:\n${ref.compileOutput}`);
    for (const t of ref.tests.filter((t) => t.status !== 'passed')) problems.push(`reference fails ${t.stage}${t.hidden ? ' (hidden)' : ''} › ${t.name}: ${t.message ?? t.status}`);
    for (const st of p.stages) {
      if (!ref.tests.some((t) => t.stage === st.id && !t.hidden)) problems.push(`no public tests ran for stage ${st.id}`);
    }

    const starter = await run(request(lang, pack, p.stages, 0, pack.starter, false));
    if (!starter.compiled) problems.push(`starter doesn't compile:\n${starter.compileOutput}`);
    else if (starter.tests.length && starter.tests.every((t) => t.status === 'passed')) problems.push('starter passes the base stage');

    const counts = `${ref.tests.filter((t) => !t.hidden).length} public + ${ref.tests.filter((t) => t.hidden).length} hidden tests, ${(ref.durationMs / 1000).toFixed(1)}s`;
    if (problems.length) {
      failures++;
      console.log(`✗ ${p.id} [${lang}] (${counts})\n  ${problems.join('\n  ')}`);
    } else console.log(`✓ ${p.id} [${lang}] (${counts})`);
  }
}
process.exit(failures ? 1 : 0);
