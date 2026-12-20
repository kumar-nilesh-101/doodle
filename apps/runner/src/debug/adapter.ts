import { spawn, type ChildProcess } from 'node:child_process';
import { killGroup } from '../proc.ts';
import type { Workspace } from '../workspace.ts';
import type { DapConnection, DapMessage } from './dap.ts';

/** The one test a session debugs, found in the workspace. */
export interface DebugTarget {
  stage: string;
  id: string;
  /** The test file that holds it. */
  file: string;
}

/** What a debug adapter needs to do for one session, after the code compiled. */
export interface AdapterSession {
  /** The connection the browser's DAP session is relayed to. */
  connection: DapConnection;
  /** Replaces the browser's (empty) launch arguments. */
  launchArgs: Record<string, unknown>;
  /** Overrides on the browser's initialize arguments. */
  initializeArgs?: Record<string, unknown>;
  /** Events from elsewhere than `connection` (js-debug's program output comes on its first session). */
  sideEvents?(send: (m: DapMessage) => void): void;
  /** Answers a request the adapter sends to its client; return false to answer "unsupported". */
  reverseRequest?(m: DapMessage): boolean;
  dispose(): void;
}

export class CompileError extends Error {
  readonly output: string;
  constructor(message: string, output: string) {
    super(message);
    this.output = output;
  }
}

export interface DebugAdapter {
  /** Compiles and starts the adapter. Throws CompileError when the code doesn't build. */
  start(ws: Workspace, target: DebugTarget, env: Record<string, string>): Promise<AdapterSession>;
}

/**
 * Starts an adapter process in its own process group and waits for the port it prints.
 */
export function startAdapterProcess(
  cmd: string,
  args: string[],
  o: { cwd: string; env: Record<string, string>; portPattern: RegExp; timeoutMs?: number },
): Promise<{ child: ChildProcess; port: number; kill: () => void; output: () => string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: o.cwd, env: o.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let done = false;
    const kill = () => killGroup(child.pid);
    const t = setTimeout(() => finish(new Error(`The debugger did not start in time.\n${out}`)), o.timeoutMs ?? 20_000);
    const finish = (err: Error | null, port?: number) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      if (err) {
        kill();
        reject(err);
      } else resolve({ child, port: port!, kill, output: () => out });
    };
    const onData = (c: Buffer) => {
      out = (out + c.toString('utf8')).slice(-20_000);
      const m = out.match(o.portPattern);
      if (m) finish(null, Number(m[1]));
    };
    child.stdout!.on('data', onData);
    child.stderr!.on('data', onData);
    child.on('error', (e) => finish(e));
    child.on('exit', (code) => finish(new Error(`The debugger exited (${code}).\n${out}`)));
  });
}
