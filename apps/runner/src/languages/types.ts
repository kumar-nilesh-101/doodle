import type { RunnerResult } from '@doodle/rounds';
import type { Workspace } from '../workspace.ts';

export interface RunOptions {
  /** Wall-clock budget for the whole run: compile and tests. */
  timeoutMs: number;
}

export interface LanguageRunner {
  run(ws: Workspace, o: RunOptions): Promise<RunnerResult>;
}

/** Counts down one budget across several steps. */
export function budget(totalMs: number) {
  const end = performance.now() + totalMs;
  return () => Math.max(500, Math.round(end - performance.now()));
}
