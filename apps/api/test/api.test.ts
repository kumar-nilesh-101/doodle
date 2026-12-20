import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '@doodle/content';
import type { AttemptView, RunnerResult, RunRequest } from '@doodle/rounds';
import { buildApp } from '../src/app.ts';
import { Auth, makeSession, readSession } from '../src/auth.ts';
import { connect, migrate, type Sql } from '../src/db.ts';
import type { RunnerClient } from '../src/runner.ts';

const url = process.env.DATABASE_URL_TEST ?? 'postgres://localhost:5432/doodle_test';
if (!/_test$/.test(new URL(url).pathname)) throw new Error('Tests reset the database: DATABASE_URL_TEST must name a *_test database');

const catalog = loadCatalog(fileURLToPath(new URL('./fixtures/content', import.meta.url)));

/** Passes a stage's tests when the impl file contains "PASS:<stage>". */
const runs: RunRequest[] = [];
const fakeRunner: RunnerClient = {
  async run(req): Promise<RunnerResult> {
    runs.push(req);
    const impl = req.files.map((f) => f.content).join('\n');
    return {
      compiled: true,
      durationMs: 5,
      tests: req.tests.map((g) => ({
        stage: g.stage,
        hidden: g.hidden,
        name: `${g.stage}${g.hidden ? '-hidden' : ''}`,
        status: impl.includes(`PASS:${g.stage}`) ? 'passed' : 'failed',
      })),
    };
  },
};

let sql: Sql;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  sql = connect(url, { max: 4 });
  await sql`drop schema public cascade`;
  await sql`create schema public`;
  await migrate(sql);
  app = await buildApp({ sql, catalog, runner: fakeRunner, auth: new Auth({ mode: 'none' }) });
});
afterAll(async () => {
  await app?.close();
  await sql?.end();
});
beforeEach(async () => {
  await sql`truncate attempts cascade`;
  runs.length = 0;
});

async function call<T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) {
  const res = await app.inject({ method, url: path, ...(body !== undefined ? { payload: body as object } : {}) });
  return { status: res.statusCode, body: res.json() as T };
}

async function start(problemKey: string, mode: 'practice' | 'interview', language?: string) {
  const res = await call<{ id: string }>('POST', '/api/attempts', { problemKey, mode, language });
  expect(res.status).toBe(201);
  return res.body.id;
}

const settle = () => new Promise((r) => setTimeout(r, 150));

describe('problems', () => {
  it('lists problems with company tags and stats', async () => {
    const res = await call<{ key: string; companies: { name: string }[]; stats: { tries: number } }[]>('GET', '/api/problems');
    expect(res.status).toBe(200);
    const tiny = res.body.find((p) => p.key === 'hld/tiny')!;
    expect(tiny.companies.map((c) => c.name)).toEqual(['Google']);
    expect(tiny.stats.tries).toBe(0);
    await start('hld/tiny', 'practice');
    const again = await call<{ key: string; stats: { tries: number } }[]>('GET', '/api/problems');
    expect(again.body.find((p) => p.key === 'hld/tiny')!.stats.tries).toBe(1);
  });

  it('keeps tags for unwritten problems as pending', () => {
    expect(catalog.pending.map((p) => p.problem)).toEqual(['hld/not-written']);
  });

  it('hides the checklist and reference from the problem endpoint', async () => {
    const res = await call<{ problem: Record<string, unknown> }>('GET', '/api/problems/hld/tiny');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('First point');
    expect(JSON.stringify(res.body)).not.toContain('Reference notes');
  });
});

describe('practice attempts', () => {
  it('saves board and notes, and rejects unknown note sections', async () => {
    const id = await start('hld/tiny', 'practice');
    expect((await call('PUT', `/api/attempts/${id}`, { board: '{"elements":[]}', notes: { requirements: 'read heavy' } })).status).toBe(200);
    const view = (await call<AttemptView>('GET', `/api/attempts/${id}`)).body;
    expect(view.board).toBe('{"elements":[]}');
    expect(view.notes.requirements).toBe('read heavy');
    expect((await call('PUT', `/api/attempts/${id}`, { notes: { nope: 'x' } })).status).toBe(400);
  });

  it('runs a pausable timer', async () => {
    const id = await start('hld/tiny', 'practice');
    let t = (await call<{ running: boolean; elapsedMs: number }>('POST', `/api/attempts/${id}/timer`, { action: 'pause' })).body;
    expect(t.running).toBe(false);
    const paused = t.elapsedMs;
    await settle();
    t = (await call<{ running: boolean; elapsedMs: number }>('POST', `/api/attempts/${id}/timer`, { action: 'start' })).body;
    expect(t.running).toBe(true);
    expect(t.elapsedMs).toBe(paused);
    t = (await call<{ running: boolean; elapsedMs: number }>('POST', `/api/attempts/${id}/timer`, { action: 'reset' })).body;
    expect(t).toEqual({ running: false, elapsedMs: 0, since: null });
  });

  it('finishes without locking and can reopen', async () => {
    const id = await start('hld/tiny', 'practice');
    const done = (await call<AttemptView>('POST', `/api/attempts/${id}/finish`)).body;
    expect(done.status).toBe('finished');
    expect(done.locked).toBe(false);
    expect((await call('PUT', `/api/attempts/${id}`, { notes: { api: 'x' } })).status).toBe(409);
    expect((await call<AttemptView>('POST', `/api/attempts/${id}/reopen`)).body.status).toBe('open');
    expect((await call('PUT', `/api/attempts/${id}`, { notes: { api: 'x' } })).status).toBe(200);
  });
});

describe('interview attempts', () => {
  it('has a server deadline and no pause', async () => {
    const id = await start('hld/tiny', 'interview');
    const view = (await call<AttemptView>('GET', `/api/attempts/${id}`)).body;
    expect(Date.parse(view.deadline!) - Date.parse(view.startedAt)).toBe(20 * 60_000);
    expect((await call('POST', `/api/attempts/${id}/timer`, { action: 'pause' })).status).toBe(400);
  });

  it('accepts the 0:00 save inside the grace period', async () => {
    const id = await start('hld/tiny', 'interview');
    await sql`update attempts set deadline = now() - interval '2 seconds' where id = ${id}`;
    expect((await call('PUT', `/api/attempts/${id}`, { notes: { api: 'last words' } })).status).toBe(200);
  });

  it('locks itself after the deadline, keeping the last save', async () => {
    const id = await start('hld/tiny', 'interview');
    await call('PUT', `/api/attempts/${id}`, { notes: { api: 'saved in time' } });
    await sql`update attempts set deadline = now() - interval '1 minute' where id = ${id}`;
    const put = await call<{ code: string }>('PUT', `/api/attempts/${id}`, { notes: { api: 'too late' } });
    expect(put.status).toBe(409);
    const view = (await call<AttemptView>('GET', `/api/attempts/${id}`)).body;
    expect(view).toMatchObject({ status: 'finished', locked: true, autoSubmitted: true });
    expect(view.notes.api).toBe('saved in time');
    expect(Date.parse(view.finishedAt!)).toBe(Date.parse(view.deadline!));
  });

  it('the sweep finishes attempts nobody is looking at', async () => {
    const id = await start('hld/tiny', 'interview');
    const other = await start('hld/tiny', 'interview');
    await sql`update attempts set deadline = now() - interval '1 minute' where id = ${id}`;
    expect(await app.attempts.expireDue()).toEqual([id]);
    const [row] = await sql`select status, locked from attempts where id = ${other}`;
    expect(row).toEqual({ status: 'open', locked: false });
  });

  it('finishing by hand locks it and cannot reopen', async () => {
    const id = await start('hld/tiny', 'interview');
    const done = (await call<AttemptView>('POST', `/api/attempts/${id}/finish`)).body;
    expect(done).toMatchObject({ status: 'finished', locked: true, autoSubmitted: false });
    expect((await call('POST', `/api/attempts/${id}/reopen`)).status).toBe(409);
  });
});

describe('review', () => {
  it('is only available once finished, and saves ticks, rating and notes', async () => {
    const id = await start('hld/tiny', 'practice');
    expect((await call('GET', `/api/attempts/${id}/review`)).status).toBe(409);
    await call('POST', `/api/attempts/${id}/finish`);
    const rv = await call<{ checklist: { groups: unknown[] }; reference: { notes: string } }>('GET', `/api/attempts/${id}/review`);
    expect(rv.status).toBe(200);
    expect(rv.body.reference.notes).toBe('Reference notes.');
    expect((await call('PUT', `/api/attempts/${id}/review`, { checked: { one: true, bogus: true }, rating: 2 })).status).toBe(200);
    expect((await call('PUT', `/api/attempts/${id}/review`, { notes: 'faster estimates' })).status).toBe(200);
    const again = await call<{ review: { checked: Record<string, boolean>; rating: number; notes: string } }>('GET', `/api/attempts/${id}/review`);
    expect(again.body.review).toEqual({ checked: { one: true }, rating: 2, notes: 'faster estimates' });
  });

  it('history and weak spots reflect reviews', async () => {
    const id = await start('hld/tiny', 'practice');
    await call('POST', `/api/attempts/${id}/finish`);
    await call('PUT', `/api/attempts/${id}/review`, { checked: { two: true }, rating: 1 });
    const hist = (await call<{ checklist: { done: number; total: number }; rating: number }[]>('GET', '/api/history')).body;
    expect(hist[0]).toMatchObject({ checklist: { done: 1, total: 2 }, rating: 1 });
    const ins = (await call<{ weakSpots: { text: string; missed: number }[] }>('GET', '/api/insights')).body;
    expect(ins.weakSpots).toEqual([expect.objectContaining({ text: 'Caching', missed: 1 })]);
  });

  it("can't see other users' attempts", async () => {
    const id = await start('hld/tiny', 'practice');
    await sql`update attempts set user_key = 'someone-else' where id = ${id}`;
    expect((await call('GET', `/api/attempts/${id}`)).status).toBe(404);
  });
});

describe('LLD attempts', () => {
  it('needs a language the problem has', async () => {
    expect((await call('POST', '/api/attempts', { problemKey: 'lld/counter', mode: 'practice' })).status).toBe(400);
    expect((await call('POST', '/api/attempts', { problemKey: 'lld/counter', mode: 'practice', language: 'go' })).status).toBe(400);
  });

  it('starts with starter files plus read-only given files, and hides locked stages', async () => {
    const id = await start('lld/counter', 'practice', 'ts');
    const v = (await call<AttemptView>('GET', `/api/attempts/${id}`)).body;
    expect(v.files.map((f) => [f.path, f.readonly])).toEqual([['impl.ts', false], ['counter.ts', true]]);
    expect(v.stages!.map((s) => [s.id, s.unlocked, !!s.brief])).toEqual([['base', true, true], ['reset', false, false]]);
  });

  it('protects given and test file names', async () => {
    const id = await start('lld/counter', 'practice', 'ts');
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'counter.ts', content: 'x' }] })).status).toBe(400);
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'evil.test.ts', content: 'x' }] })).status).toBe(400);
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: '../x.ts', content: 'x' }] })).status).toBe(400);
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'x.java', content: 'x' }] })).status).toBe(400);
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'model/spot.ts', content: 'x' }] })).status).toBe(400);
    expect((await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'spot.ts', content: 'x' }] })).status).toBe(200);
  });

  it('unlocks the next stage when the current stage passes', async () => {
    const id = await start('lld/counter', 'practice', 'ts');
    let res = (await call<{ unlocked: boolean; attempt: AttemptView }>('POST', `/api/attempts/${id}/run`)).body;
    expect(res.unlocked).toBe(false);
    expect(runs[0].tests.map((t) => t.stage)).toEqual(['base']);
    expect(runs[0].tests.some((t) => t.hidden)).toBe(false);
    await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'impl.ts', content: '// PASS:base' }] });
    res = (await call<{ unlocked: boolean; attempt: AttemptView }>('POST', `/api/attempts/${id}/run`)).body;
    expect(res.unlocked).toBe(true);
    expect(res.attempt.stageUnlocked).toBe(1);
    expect(res.attempt.files.find((f) => f.path === 'counter.ts')!.content).toContain('reset');
    expect(res.attempt.stages![1].brief).toContain('reset');
  });

  it('runs hidden tests when it finishes', async () => {
    const id = await start('lld/counter', 'interview', 'ts');
    await call('PUT', `/api/attempts/${id}`, { files: [{ path: 'impl.ts', content: '// PASS:base' }] });
    await call('POST', `/api/attempts/${id}/finish`);
    await settle();
    const rv = (await call<{ hiddenState: string; hiddenRun: { tests: { name: string; status: string }[] } }>('GET', `/api/attempts/${id}/review`)).body;
    expect(rv.hiddenState).toBe('done');
    expect(rv.hiddenRun.tests).toEqual([
      expect.objectContaining({ name: 'base', status: 'passed' }),
      expect.objectContaining({ name: 'base-hidden', status: 'passed' }),
    ]);
  });
});

describe('auth', () => {
  it('signs and checks sessions', () => {
    const secret = 'x'.repeat(32);
    const tok = makeSession(secret, 0);
    expect(readSession(secret, tok, 1000)).toBe('owner');
    expect(readSession(secret, tok + 'x', 1000)).toBeNull();
    expect(readSession(secret, tok, 31 * 24 * 3600 * 1000)).toBeNull();
  });

  it('password mode rejects requests without a session', async () => {
    const locked = await buildApp({ sql, catalog, runner: fakeRunner, auth: new Auth({ mode: 'password', password: 'pw', sessionSecret: 's'.repeat(32) }) });
    expect((await locked.inject({ method: 'GET', url: '/api/problems' })).statusCode).toBe(401);
    expect((await locked.inject({ method: 'POST', url: '/api/login', payload: { password: 'nope' } })).statusCode).toBe(401);
    const ok = await locked.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw' } });
    const cookie = ok.cookies[0];
    expect((await locked.inject({ method: 'GET', url: '/api/problems', cookies: { [cookie.name]: cookie.value } })).statusCode).toBe(200);
    await locked.close();
  });
});
