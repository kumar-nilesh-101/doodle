import { LANGUAGES, type Language, type RunnerResult, type RunRequest } from '@doodle/rounds';
import { go } from './languages/go.ts';
import { java } from './languages/java.ts';
import { ts } from './languages/ts.ts';
import type { LanguageRunner } from './languages/types.ts';
import { BadRequest, createWorkspace } from './workspace.ts';

export const RUNNERS: Record<Language, LanguageRunner> = { java, ts, go };

export const DEFAULT_TIMEOUT_MS = 20_000;
export const MAX_TIMEOUT_MS = 60_000;

/** Checks the shape of a request from the wire. */
export function parseRunRequest(body: unknown): RunRequest {
  const b = body as RunRequest;
  if (!b || typeof b !== 'object') throw new BadRequest('Expected a JSON body');
  if (!LANGUAGES.includes(b.language)) throw new BadRequest(`Unknown language: ${String(b.language)}`);
  const isFile = (f: unknown) => !!f && typeof (f as { path: unknown }).path === 'string' && typeof (f as { content: unknown }).content === 'string';
  if (!Array.isArray(b.files) || !b.files.every(isFile)) throw new BadRequest('files must be [{path, content}]');
  if (!Array.isArray(b.tests) || !b.tests.every((g) => g && typeof g.stage === 'string' && Array.isArray(g.files) && g.files.every(isFile))) {
    throw new BadRequest('tests must be [{stage, hidden?, files}]');
  }
  if (b.timeoutMs != null && (typeof b.timeoutMs !== 'number' || b.timeoutMs <= 0)) throw new BadRequest('timeoutMs must be a positive number');
  return b;
}

export async function runTests(req: RunRequest): Promise<RunnerResult> {
  const ws = await createWorkspace(req);
  try {
    return await RUNNERS[req.language].run(ws, { timeoutMs: Math.min(req.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS) });
  } finally {
    await ws.dispose().catch(() => {});
  }
}
