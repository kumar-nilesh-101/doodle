/**
 * A Debug Adapter Protocol client over the app's WebSocket, and a React hook that runs one
 * debug session of one test. The runner fills in the adapter-specific launch arguments and
 * translates file paths, so this side only ever sees paths like "ParkingLotImpl.java".
 */
import { useCallback, useEffect, useRef, useState } from 'react';

interface DapMessage {
  seq: number;
  type: 'request' | 'response' | 'event';
  command?: string;
  event?: string;
  request_seq?: number;
  success?: boolean;
  message?: string;
  body?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface StackFrame {
  id: number;
  name: string;
  line: number;
  column: number;
  path: string | null;
}

export interface Variable {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
}

export interface Scope {
  name: string;
  variablesReference: number;
  expensive?: boolean;
}

export type DebugStatus = 'idle' | 'starting' | 'running' | 'paused' | 'ended' | 'error';

class DapClient {
  private ws: WebSocket;
  private seq = 1;
  private waiting = new Map<number, { resolve: (m: DapMessage) => void; reject: (e: Error) => void }>();
  onEvent: (m: DapMessage) => void = () => {};
  onClose: (reason: string) => void = () => {};

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as DapMessage;
      if (m.type === 'response') {
        const w = this.waiting.get(m.request_seq!);
        if (!w) return;
        this.waiting.delete(m.request_seq!);
        if (m.success) w.resolve(m);
        else w.reject(new Error(m.message || `${m.command} failed`));
      } else if (m.type === 'event') this.onEvent(m);
    };
    this.ws.onclose = (e) => {
      for (const w of this.waiting.values()) w.reject(new Error('Debug session ended'));
      this.waiting.clear();
      this.onClose(e.reason);
    };
  }

  opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('close', () => reject(new Error('Could not connect to the debugger')), { once: true });
    });
  }

  request<T = any>(command: string, args?: unknown): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const seq = this.seq++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(seq, { resolve: (m) => resolve(m.body as T), reject });
      if (this.ws.readyState !== WebSocket.OPEN) {
        this.waiting.delete(seq);
        reject(new Error('Debug session ended'));
        return;
      }
      this.ws.send(JSON.stringify({ seq, type: 'request', command, arguments: args ?? {} }));
    });
  }

  close() {
    if (this.ws.readyState <= WebSocket.OPEN) this.ws.close();
  }
}

/** Your files are flat (Lot.java); anything with a folder is the JDK's, Node's or a library's. */
export const isOwnPath = (path: string | null | undefined): path is string => !!path && !path.includes('/');

export interface DebugState {
  status: DebugStatus;
  /** The test being debugged: its id selects it, its name is shown. */
  test: { stage: string; name: string; id: string } | null;
  message: string | null;
  output: string;
  threads: { id: number; name: string }[];
  threadId: number | null;
  frames: StackFrame[];
  frameId: number | null;
  scopes: Scope[];
  stopReason: string | null;
}

const EMPTY: DebugState = {
  status: 'idle',
  test: null,
  message: null,
  output: '',
  threads: [],
  threadId: null,
  frames: [],
  frameId: null,
  scopes: [],
  stopReason: null,
};

const MAX_OUTPUT = 64_000;

export function useDebugger(attemptId: string, breakpoints: Record<string, number[]>) {
  const [state, setState] = useState<DebugState>(EMPTY);
  const client = useRef<DapClient | null>(null);
  const bps = useRef(breakpoints);
  bps.current = breakpoints;
  const sentPaths = useRef(new Set<string>());

  const patch = (p: Partial<DebugState>) => setState((s) => ({ ...s, ...p }));
  const appendOutput = (text: string) => setState((s) => ({ ...s, output: (s.output + text).slice(-MAX_OUTPUT) }));

  const sendBreakpoints = useCallback(async (c: DapClient, paths: string[]) => {
    for (const path of paths) {
      const lines = bps.current[path] ?? [];
      sentPaths.current.add(path);
      await c.request('setBreakpoints', { source: { path, name: path.split('/').pop() }, breakpoints: lines.map((line) => ({ line })), lines }).catch(() => {});
    }
  }, []);

  const loadFrames = useCallback(async (c: DapClient, threadId: number) => {
    const [{ threads }, { stackFrames }] = await Promise.all([
      c.request<{ threads: { id: number; name: string }[] }>('threads'),
      c.request<{ stackFrames: { id: number; name: string; line: number; column: number; source?: { path?: string } }[] }>('stackTrace', { threadId, startFrame: 0, levels: 50 }),
    ]);
    const frames: StackFrame[] = stackFrames.map((f) => ({ id: f.id, name: f.name, line: f.line, column: f.column, path: f.source?.path ?? null }));
    // Show your code's frames first-class: the top frame that is in one of your files.
    const top = frames.find((f) => isOwnPath(f.path)) ?? frames[0];
    const scopes = top ? (await c.request<{ scopes: Scope[] }>('scopes', { frameId: top.id })).scopes : [];
    patch({ status: 'paused', threads, threadId, frames, frameId: top?.id ?? null, scopes });
  }, []);

  const stop = useCallback(() => {
    const c = client.current;
    client.current = null;
    if (!c) return;
    void c.request('disconnect', { terminateDebuggee: true }).catch(() => {}).finally(() => c.close());
    setTimeout(() => c.close(), 1000);
  }, []);

  const start = useCallback(
    async (test: { stage: string; name: string; id: string }) => {
      stop();
      sentPaths.current.clear();
      setState({ ...EMPTY, status: 'starting', test, message: 'Compiling and starting the debugger…' });
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${proto}://${location.host}/api/attempts/${attemptId}/debug?stage=${encodeURIComponent(test.stage)}&test=${encodeURIComponent(test.id)}`;
      const c = new DapClient(url);
      client.current = c;
      let initialized: () => void = () => {};
      const initializedP = new Promise<void>((r) => (initialized = r));
      let ready: () => void = () => {};
      let failed: (e: Error) => void = () => {};
      const readyP = new Promise<void>((res, rej) => {
        ready = res;
        failed = rej;
      });

      c.onEvent = (m) => {
        if (client.current !== c) return;
        switch (m.event) {
          case 'doodle/ready':
            ready();
            break;
          case 'doodle/error':
            failed(new Error(m.body?.message ?? 'The debugger could not start'));
            patch({ status: 'error', message: m.body?.message ?? 'The debugger could not start' });
            if (m.body?.output) appendOutput(m.body.output);
            break;
          case 'initialized':
            initialized();
            break;
          case 'output':
            if (m.body?.category !== 'telemetry') appendOutput(m.body?.output ?? '');
            break;
          case 'stopped':
            patch({ stopReason: m.body?.reason ?? null });
            void loadFrames(c, m.body?.threadId ?? 1).catch((e) => patch({ message: e.message }));
            break;
          case 'continued':
            patch({ status: 'running', frames: [], scopes: [], frameId: null, stopReason: null });
            break;
          case 'terminated':
          case 'exited':
          case 'doodle/ended':
            patch({ status: 'ended', frames: [], scopes: [], frameId: null, message: m.body?.message ?? 'The test finished.' });
            break;
        }
      };
      c.onClose = (reason) => {
        if (client.current === c) client.current = null;
        setState((s) => (s.status === 'error' || s.status === 'ended' ? s : { ...s, status: 'ended', frames: [], scopes: [], message: reason || 'The debug session ended.' }));
      };

      try {
        await c.opened();
        await readyP;
        await c.request('initialize', {
          clientID: 'doodle',
          adapterID: 'doodle',
          linesStartAt1: true,
          columnsStartAt1: true,
          pathFormat: 'path',
          supportsVariableType: true,
          supportsRunInTerminalRequest: false,
        });
        const launched = c.request('launch', {});
        await Promise.race([initializedP, launched.then(() => initializedP)]);
        await sendBreakpoints(c, Object.keys(bps.current));
        await c.request('setExceptionBreakpoints', { filters: [] }).catch(() => {});
        await c.request('configurationDone').catch(() => {});
        await launched;
        if (client.current === c) patch({ status: 'running', message: null });
      } catch (e) {
        if (client.current === c) patch({ status: 'error', message: (e as Error).message });
        c.close();
      }
    },
    [attemptId, loadFrames, sendBreakpoints, stop],
  );

  // Breakpoints added or removed during a session go to the adapter at once.
  useEffect(() => {
    const c = client.current;
    if (!c || state.status === 'idle' || state.status === 'starting' || state.status === 'ended' || state.status === 'error') return;
    const paths = new Set([...Object.keys(breakpoints), ...sentPaths.current]);
    void sendBreakpoints(c, [...paths]);
  }, [breakpoints, state.status, sendBreakpoints]);

  useEffect(() => stop, [stop]);

  const step = (command: 'continue' | 'next' | 'stepIn' | 'stepOut' | 'pause') => {
    const c = client.current;
    if (!c || state.threadId == null) {
      if (c && command === 'pause') void c.request('pause', { threadId: 1 }).catch(() => {});
      return;
    }
    if (command !== 'pause') patch({ status: 'running', frames: [], scopes: [], frameId: null });
    void c.request(command, { threadId: state.threadId }).catch((e) => patch({ message: e.message }));
  };

  const selectFrame = async (frameId: number) => {
    const c = client.current;
    if (!c) return;
    const { scopes } = await c.request<{ scopes: Scope[] }>('scopes', { frameId });
    patch({ frameId, scopes });
  };

  const selectThread = async (threadId: number) => {
    const c = client.current;
    if (!c) return;
    await loadFrames(c, threadId).catch(() => {});
  };

  const variables = useCallback(async (ref: number): Promise<Variable[]> => {
    const c = client.current;
    if (!c) return [];
    const { variables } = await c.request<{ variables: Variable[] }>('variables', { variablesReference: ref });
    return variables;
  }, []);

  const frame = state.frames.find((f) => f.id === state.frameId) ?? null;
  return {
    state,
    start,
    stop,
    step,
    selectFrame,
    selectThread,
    variables,
    paused: state.status === 'paused' && isOwnPath(frame?.path) ? { path: frame.path, line: frame.line } : null,
    active: state.status !== 'idle',
    reset: () => setState(EMPTY),
  };
}
