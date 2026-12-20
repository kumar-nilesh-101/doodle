/**
 * Debug sessions over a WebSocket (from the API, which relays the browser).
 *
 * The first message is `{type: 'doodle/start', request: RunRequest, test: {stage, id}}`. The
 * runner writes your files and the test's file into a fresh folder, compiles, starts the
 * language's debug adapter and sends the `doodle/ready` event. From then on the socket carries
 * Debug Adapter Protocol messages both ways, with three changes:
 *
 *  - `launch`'s arguments are replaced by the adapter's own (the browser sends `{}`);
 *  - file paths are relative (`Lot.java`) on the browser's side and absolute on the adapter's;
 *  - requests the adapter sends its client (start a child session, run in a terminal) are
 *    answered here.
 *
 * The session ends when the program ends, the socket closes, after 5 idle minutes, or at 15.
 */
import type { WebSocket, WebSocketServer } from 'ws';
import { isAbsolute, join } from 'node:path';
import type { Language, RunRequest } from '@doodle/rounds';
import { childEnv } from '../toolchains.ts';
import { relativize } from '../results.ts';
import { createWorkspace, type Workspace } from '../workspace.ts';
import { parseRunRequest } from '../run.ts';
import { CompileError, type AdapterSession, type DebugAdapter, type DebugTarget } from './adapter.ts';
import type { DapMessage } from './dap.ts';
import { goAdapter } from './go.ts';
import { tsAdapter } from './ts.ts';
import { javaAdapter } from './java.ts';

export const ADAPTERS: Record<Language, DebugAdapter> = { go: goAdapter, ts: tsAdapter, java: javaAdapter };

export interface DebugLimits {
  maxSessions: number;
  idleMs?: number;
  maxMs?: number;
}

export function attachDebug(wss: WebSocketServer, limits: DebugLimits) {
  let live = 0;
  wss.on('connection', (socket: WebSocket) => {
    const event = (name: string, body: object = {}) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ seq: 0, type: 'event', event: name, body }));
    };
    if (live >= limits.maxSessions) {
      event('doodle/error', { message: 'Too many debug sessions are running. Try again in a moment.' });
      socket.close();
      return;
    }
    live++;
    let ended = false;
    let ws: Workspace | null = null;
    let session: AdapterSession | null = null;
    const end = (message?: string) => {
      if (ended) return;
      ended = true;
      live--;
      clearTimeout(idle);
      clearTimeout(cap);
      if (message) event('doodle/ended', { message });
      session?.dispose();
      void ws?.dispose().catch(() => {});
      if (socket.readyState === socket.OPEN) setTimeout(() => socket.close(), 50);
    };
    const idleMs = limits.idleMs ?? 5 * 60_000;
    let idle = setTimeout(() => end('The debug session ended after 5 idle minutes.'), idleMs);
    const cap = setTimeout(() => end('Debug sessions last at most 15 minutes.'), limits.maxMs ?? 15 * 60_000);
    socket.on('close', () => end());
    socket.on('error', () => end());

    const pending: DapMessage[] = [];
    let toAdapter: ((m: DapMessage) => void) | null = null;

    socket.on('message', (data) => {
      clearTimeout(idle);
      idle = setTimeout(() => end('The debug session ended after 5 idle minutes.'), idleMs);
      let m: DapMessage & { request?: unknown; test?: { stage?: string; id?: string; name?: string } };
      try {
        m = JSON.parse(data.toString());
      } catch {
        return;
      }
      if ((m.type as string) === 'doodle/start') {
        if (ws || ended) return;
        void begin(m.request, m.test);
        return;
      }
      if (toAdapter) toAdapter(m);
      else pending.push(m);
    });

    const begin = async (raw: unknown, test?: { stage?: string; id?: string; name?: string }) => {
      try {
        const req = parseRunRequest(raw);
        const id = test?.id ?? test?.name;
        if (!test?.stage || !id) throw new Error('Pick a test to debug.');
        const picked = await pickTest(req, test.stage, id);
        ws = await createWorkspace(picked.request);
        if (ended) return void ws.dispose();
        const target: DebugTarget = { stage: test.stage, id, file: picked.file };
        session = await ADAPTERS[req.language].start(ws, target, childEnv(ws.dir));
        if (ended) return session.dispose();
        wire(ws, session);
        event('doodle/ready', {});
      } catch (e) {
        const output = e instanceof CompileError ? e.output : undefined;
        event('doodle/error', { message: (e as Error).message.split('\n')[0] || 'The debugger could not start', ...(output ? { output } : {}) });
        end();
      }
    };

    const wire = (w: Workspace, s: AdapterSession) => {
      const toAbs = (p: unknown) => (typeof p === 'string' && p && !isAbsolute(p) ? join(w.dir, p) : p);
      const fromAbs = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(fromAbs);
        if (v && typeof v === 'object') {
          const o: Record<string, unknown> = {};
          for (const [k, x] of Object.entries(v)) o[k] = (k === 'path' || k === 'name') && typeof x === 'string' && x.startsWith(`${w.dir}/`) ? x.slice(w.dir.length + 1) : fromAbs(x);
          return o;
        }
        return v;
      };
      toAdapter = (m) => {
        if (m.type === 'request') {
          const args = { ...(m.arguments ?? {}) };
          switch (m.command) {
            case 'initialize':
              Object.assign(args, { pathFormat: 'path', linesStartAt1: true, columnsStartAt1: true, ...s.initializeArgs });
              break;
            case 'launch':
            case 'attach':
              m = { ...m, command: 'launch' };
              Object.keys(args).forEach((k) => delete args[k]);
              Object.assign(args, s.launchArgs);
              break;
            case 'setBreakpoints':
            case 'source':
            case 'breakpointLocations': {
              const src = args.source as { path?: string } | undefined;
              if (src?.path) args.source = { ...src, path: toAbs(src.path) };
              break;
            }
          }
          m = { ...m, arguments: args };
        }
        s.connection.send(m);
      };
      const toClient = (m: DapMessage) => {
        // Noise the browser doesn't use (js-debug announces every Node internal it loads).
        if (m.type === 'event' && (m.event === 'loadedSource' || (m.event === 'output' && m.body?.category === 'telemetry'))) return;
        if (m.type === 'event' && m.event === 'output' && typeof m.body?.output === 'string') {
          m = { ...m, body: { ...m.body, output: relativize(w, m.body.output) } };
        }
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(fromAbs(m)));
      };
      s.sideEvents?.(toClient);
      s.connection.onMessage = (m) => {
        if (m.type === 'request') {
          if (!s.reverseRequest?.(m)) s.connection.respond(m, false, {}, `${m.command} is not supported here`);
          return;
        }
        toClient(m);
        if (m.type === 'event' && (m.event === 'terminated' || m.event === 'exited')) setTimeout(() => end('The test finished.'), 300);
      };
      s.connection.onClose = () => end('The test finished.');
      for (const m of pending.splice(0)) toAdapter(m);
    };
  });
}

/**
 * Narrows the request to your files and the one test file that holds the test: a test file of
 * another stage can't keep this one from compiling, and nothing else runs.
 */
export async function pickTest(req: RunRequest, stage: string, id: string): Promise<{ request: RunRequest; file: string }> {
  const groups = req.tests.filter((g) => g.stage === stage);
  let file: string | undefined;
  if (req.language === 'java') file = `${id.split('#')[0]}.java`;
  else if (req.language === 'ts') file = id.split('::')[0];
  else {
    const decl = new RegExp(`^func\\s+${id.replace(/[^\w]/g, '')}\\s*\\(`, 'm');
    file = groups.flatMap((g) => g.files).find((f) => decl.test(f.content))?.path;
  }
  const group = groups.find((g) => g.files.some((f) => f.path === file));
  if (!file || !group) throw new Error(`No test ${id} in stage ${stage}`);
  // Go test files share one package, so a test may use helpers from an earlier stage's file.
  if (req.language === 'go') return { request: { ...req, tests: req.tests.slice(0, req.tests.indexOf(group) + 1) }, file };
  return { request: { ...req, tests: [{ ...group, files: group.files.filter((f) => f.path === file) }] }, file };
}

