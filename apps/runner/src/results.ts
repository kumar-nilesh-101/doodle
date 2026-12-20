import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestResult } from '@doodle/rounds';
import type { TestGroup, Workspace } from './workspace.ts';

export const MAX_MESSAGE = 4_000;
export const MAX_STDOUT = 32_000;

export function clip(s: string, max = MAX_MESSAGE): string {
  return s.length > max ? `${s.slice(0, max)}\n… (truncated)` : s;
}

/** Test names a file declares, found by a per-language pattern. Used for tests that never reported. */
export async function declaredTests(ws: Workspace, group: TestGroup, pattern: RegExp): Promise<{ file: string; name: string }[]> {
  const out: { file: string; name: string }[] = [];
  for (const file of group.files) {
    const text = await readFile(join(ws.dir, file), 'utf8');
    for (const m of text.matchAll(pattern)) out.push({ file, name: m[1] });
  }
  return out;
}

/**
 * Adds an error row for every declared test that has no result (it didn't compile, its file
 * failed to load, or the run timed out before reaching it), so a stage never looks passed
 * because its tests went missing.
 */
export function fillMissing(results: TestResult[], declared: { group: TestGroup; name: string; id: string }[], message: string): TestResult[] {
  const seen = new Set(results.map((r) => `${r.stage}\u0000${r.hidden ? 1 : 0}\u0000${r.id ?? r.name}`));
  const extra: TestResult[] = [];
  for (const d of declared) {
    const key = `${d.group.stage}\u0000${d.group.hidden ? 1 : 0}\u0000${d.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    extra.push(row(d.group, d.name, d.id, 'error', message));
  }
  return [...results, ...extra];
}

export function row(group: TestGroup, name: string, id: string, status: TestResult['status'], message?: string, durationMs?: number): TestResult {
  return {
    stage: group.stage,
    name,
    id,
    status,
    ...(group.hidden ? { hidden: true } : {}),
    ...(message ? { message: clip(message) } : {}),
    ...(durationMs != null ? { durationMs: Math.round(durationMs) } : {}),
  };
}

/** Orders rows by the request's stage order, public before hidden, then as reported. */
export function ordered(ws: Workspace, rows: TestResult[]): TestResult[] {
  const rank = (r: TestResult) => ws.groups.findIndex((g) => g.stage === r.stage && g.hidden === !!r.hidden);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

/** Strips the workspace's absolute path from compiler and runtime output. */
export function relativize(ws: Workspace, text: string): string {
  return text.split(`file://${ws.dir}/`).join('').split(`${ws.dir}/`).join('').split(ws.dir).join('.');
}
