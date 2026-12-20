import type { RunnerResult, RunRequest } from '@doodle/rounds';

export interface RunnerClient {
  run(req: RunRequest): Promise<RunnerResult>;
  /** WebSocket URL of a debug session for this request, or null when the runner can't debug. */
  debugUrl?: () => string;
}

export class RunnerUnavailable extends Error {}

/** Talks to apps/runner over HTTP. */
export function httpRunner(baseUrl: string, token?: string): RunnerClient {
  const base = baseUrl.replace(/\/$/, '');
  return {
    async run(req) {
      let res: Response;
      try {
        res = await fetch(`${base}/run`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(req),
          signal: AbortSignal.timeout((req.timeoutMs ?? 20_000) + 30_000),
        });
      } catch (e) {
        throw new RunnerUnavailable(`Runner unreachable: ${(e as Error).message}`);
      }
      if (!res.ok) throw new RunnerUnavailable(`Runner answered ${res.status}: ${await res.text()}`);
      return (await res.json()) as RunnerResult;
    },
    debugUrl: () => `${base.replace(/^http/, 'ws')}/debug${token ? `?token=${encodeURIComponent(token)}` : ''}`,
  };
}

export const noRunner: RunnerClient = {
  async run() {
    throw new RunnerUnavailable('No code runner is configured (set RUNNER_URL).');
  },
};
