import { spawn } from 'node:child_process';

export interface ProcResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface ProcOptions {
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  maxOutput?: number;
}

/**
 * Runs a command in its own process group and kills the whole group on timeout, so a forked
 * child or a JVM thread can't outlive the run. Output beyond maxOutput is dropped.
 */
export function run(cmd: string, args: string[], o: ProcOptions): Promise<ProcResult> {
  const max = o.maxOutput ?? 64_000;
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: o.cwd, env: o.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;
    const take = (cur: string, chunk: Buffer) => {
      if (cur.length >= max) {
        truncated = true;
        return cur;
      }
      const next = cur + chunk.toString('utf8');
      if (next.length > max) truncated = true;
      return next.slice(0, max);
    };
    child.stdout.on('data', (c: Buffer) => (stdout = take(stdout, c)));
    child.stderr.on('data', (c: Buffer) => (stderr = take(stderr, c)));
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, o.timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, signal: null, stdout, stderr: stderr + String(e), timedOut, truncated, durationMs: performance.now() - started });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      killGroup(child.pid); // anything it left behind
      resolve({ code, signal, stdout, stderr, timedOut, truncated, durationMs: performance.now() - started });
    });
  });
}

export function killGroup(pid: number | undefined) {
  if (!pid) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}

/** A small counting semaphore: at most `n` runs compile and test at once. */
export class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  private readonly n: number;
  constructor(n: number) {
    this.n = n;
  }
  async use<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.n) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
