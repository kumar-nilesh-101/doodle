import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { execFileSync } from 'node:child_process';
import type { Language, RunRequest } from '@doodle/rounds';
import { createRunnerServer } from '../src/server.ts';

/**
 * Drives a debug session the way the browser does: start, initialize, launch {}, breakpoints
 * by relative path, configurationDone, then stop at the breakpoint and look around.
 */
class Client {
  readonly ws: WebSocket;
  private seq = 1;
  private waiting = new Map<number, (m: any) => void>();
  events: any[] = [];
  private listeners: ((m: any) => void)[] = [];
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'response') this.waiting.get(m.request_seq)?.(m);
      else {
        this.events.push(m);
        for (const l of this.listeners) l(m);
      }
    });
  }
  opened() {
    return new Promise<void>((r, j) => (this.ws.once('open', () => r()), this.ws.once('error', j)));
  }
  send(m: object) {
    this.ws.send(JSON.stringify(m));
  }
  request(command: string, args: object = {}): Promise<any> {
    const seq = this.seq++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${command} timed out`)), 30_000);
      this.waiting.set(seq, (m) => {
        clearTimeout(t);
        m.success ? resolve(m.body ?? {}) : reject(new Error(`${command}: ${m.message}`));
      });
      this.send({ seq, type: 'request', command, arguments: args });
    });
  }
  event(name: string, timeoutMs = 30_000): Promise<any> {
    const found = this.events.find((e) => e.event === name);
    if (found) {
      this.events.splice(this.events.indexOf(found), 1);
      return Promise.resolve(found);
    }
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no ${name} event; saw ${JSON.stringify(this.events).slice(0, 1500)}`)), timeoutMs);
      const l = (m: any) => {
        if (m.event !== name) return;
        clearTimeout(t);
        this.listeners.splice(this.listeners.indexOf(l), 1);
        this.events.splice(this.events.indexOf(m), 1);
        resolve(m);
      };
      this.listeners.push(l);
    });
  }
}

const FIXTURES: Record<Language, { src: [string, string]; test: [string, string]; id: string; line: number }> = {
  go: {
    src: ['counter.go', 'package counter\n\ntype Counter struct{ n int }\n\nfunc (c *Counter) Add(k int) int {\n\tc.n += k\n\treturn c.n\n}\n'],
    test: ['counter_base_test.go', 'package counter\n\nimport (\n\t"fmt"\n\t"testing"\n)\n\nfunc TestAdds(t *testing.T) {\n\tc := &Counter{}\n\tfmt.Println("before add")\n\tif c.Add(41) != 41 {\n\t\tt.Fatal("bad")\n\t}\n}\n\nfunc TestOther(t *testing.T) {}\n'],
    id: 'TestAdds',
    line: 6,
  },
  ts: {
    src: ['counter.ts', 'export class Counter {\n  private n = 0;\n  add(k: number): number {\n    this.n += k;\n    return this.n;\n  }\n}\n'],
    test: ['counter.test.ts', "import { test, describe } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { Counter } from './counter.ts';\n\ndescribe('Counter', () => {\n  test('adds', () => {\n    const c = new Counter();\n    console.log('before add');\n    assert.equal(c.add(41), 41);\n  });\n  test('other', () => {});\n});\n"],
    id: 'counter.test.ts::adds',
    line: 4,
  },
  java: {
    src: ['Counter.java', 'public class Counter {\n  private int n;\n  public int add(int k) {\n    n += k;\n    return n;\n  }\n}\n'],
    test: ['CounterBaseTest.java', 'import org.junit.jupiter.api.Test;\nimport static org.junit.jupiter.api.Assertions.*;\n\nclass CounterBaseTest {\n  @Test void adds() {\n    Counter c = new Counter();\n    System.out.println("before add");\n    assertEquals(41, c.add(41));\n  }\n  @Test void other() {}\n}\n'],
    id: 'CounterBaseTest#adds',
    line: 4,
  },
};

/** On macOS, Delve needs developer mode (DevToolsSecurity); without it, launching prompts for a password. */
function goDebugUsable() {
  if (process.platform !== 'darwin') return true;
  try {
    return /enabled/.test(execFileSync('DevToolsSecurity', ['-status'], { encoding: 'utf8' }));
  } catch {
    return false;
  }
}
/** RUNNER_URL + RUNNER_TOKEN test a runner elsewhere (the container) instead of in-process. */
const REMOTE = process.env.RUNNER_URL;
const TOKEN = REMOTE ? (process.env.RUNNER_TOKEN ?? '') : 'secret';
const LANGS: Language[] = REMOTE || goDebugUsable() ? ['go', 'ts', 'java'] : ['ts', 'java'];

let url = '';
const server = createRunnerServer({ token: 'secret', maxDebugSessions: 4 });
beforeAll(async () => {
  if (REMOTE) {
    url = `${REMOTE.replace(/^http/, 'ws').replace(/\/$/, '')}/debug?token=${encodeURIComponent(TOKEN)}`;
    return;
  }
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/debug?token=secret`;
});
afterAll(() => (REMOTE ? undefined : new Promise<void>((r) => server.close(() => r()))));

function startMessage(lang: Language, src?: string) {
  const f = FIXTURES[lang];
  const request: RunRequest = { language: lang, files: [{ path: f.src[0], content: src ?? f.src[1] }], tests: [{ stage: 'base', files: [{ path: f.test[0], content: f.test[1] }] }] };
  return { type: 'doodle/start', request, test: { stage: 'base', id: f.id } };
}

test('a wrong token is refused', async () => {
  const ws = new WebSocket(url.replace(/token=[^&]*/, 'token=nope'));
  const err = await new Promise<Error>((r) => ws.once('error', r));
  expect(err.message).toMatch(/401/);
});

describe.each(LANGS)('%s', (lang) => {
  test('stops at a breakpoint in your file, shows locals, steps and runs to the end', async () => {
    const f = FIXTURES[lang];
    const c = new Client(url);
    await c.opened();
    c.send(startMessage(lang));
    await c.event('doodle/ready', 90_000);
    await c.request('initialize', { clientID: 'doodle', adapterID: 'doodle', linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path' });
    const launched = c.request('launch', {});
    await c.event('initialized');
    const bp = await c.request('setBreakpoints', { source: { path: f.src[0] }, breakpoints: [{ line: f.line }] });
    expect(bp.breakpoints).toHaveLength(1);
    await c.request('configurationDone');
    await launched;

    const stopped = await c.event('stopped', 60_000);
    expect(stopped.body.reason).toMatch(/breakpoint/);
    const { stackFrames } = await c.request('stackTrace', { threadId: stopped.body.threadId, startFrame: 0, levels: 20 });
    expect(stackFrames[0].source.path).toBe(f.src[0]);
    expect(stackFrames[0].line).toBe(f.line);
    expect(stackFrames.some((s: any) => s.source?.path === f.test[0])).toBe(true);
    const { scopes } = await c.request('scopes', { frameId: stackFrames[0].id });
    const { variables } = await c.request('variables', { variablesReference: scopes[0].variablesReference });
    expect(variables.find((v: any) => v.name === 'k')?.value).toBe('41');

    await c.request('next', { threadId: stopped.body.threadId });
    const stepped = await c.event('stopped');
    expect(stepped.body.reason).toMatch(/step/);
    const after = await c.request('stackTrace', { threadId: stepped.body.threadId, startFrame: 0, levels: 1 });
    expect(after.stackFrames[0].line).toBe(f.line + 1);

    await c.request('continue', { threadId: stopped.body.threadId });
    await c.event('terminated', 60_000);
    const output = c.events.filter((e) => e.event === 'output').map((e) => e.body.output).join('');
    expect(output).toMatch(/before add/);
    expect(output).not.toMatch(/doodle-run-/);
    c.ws.close();
  }, 120_000);

  test("code that doesn't compile ends the session with the compiler's output", async () => {
    const c = new Client(url);
    await c.opened();
    c.send(startMessage(lang, FIXTURES[lang].src[1].replace(/return/, 'return return')));
    const e = await c.event('doodle/error', 60_000);
    expect(e.body.output ?? e.body.message).toMatch(new RegExp(FIXTURES[lang].src[0].replace('.', '\\.')));
    c.ws.close();
  }, 60_000);
});
