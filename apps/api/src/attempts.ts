/**
 * Attempts: creating them, saving work, the two timers, finishing, LLD runs and review.
 *
 * Timer rules
 * - Practice: the timer is yours (start/pause/reset), stored as {running, elapsedMs, since}.
 *   Finishing never locks; you can reopen.
 * - Interview: the deadline is set by the server at start. Writes are accepted until
 *   deadline + GRACE (so the save the client makes at 0:00 still lands), then the attempt is
 *   finished and locked — by the client's finish call, by the next request that touches it, or
 *   by the sweep, whichever comes first.
 */
import { givenFiles, toDetail, type Catalog, type FileEntry, type Problem } from '@doodle/content';
import {
  HLD_STEPS,
  LANGUAGES,
  THEMES,
  type AttemptView,
  type CodeFile,
  type HistoryRow,
  type Language,
  type Mode,
  type ProblemSummary,
  type ReviewView,
  type RunRequest,
  type RunResult,
  type StageView,
  type TimerState,
} from '@doodle/rounds';
import type { Sql } from './db.ts';
import type { RunnerClient } from './runner.ts';

export const GRACE_MS = 5_000;
const MAX_FILES = 40;
const MAX_FILE_BYTES = 200_000;
const MAX_BOARD_BYTES = 5_000_000;
const MAX_NOTE_BYTES = 100_000;
const EXT: Record<Language, string> = { java: '.java', ts: '.ts', go: '.go' };

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface AttemptRow {
  id: string;
  user_key: string;
  round: 'hld' | 'lld';
  problem_id: string;
  mode: Mode;
  language: Language | null;
  status: 'open' | 'finished';
  locked: boolean;
  auto_submitted: boolean;
  started_at: Date;
  deadline: Date | null;
  timer: TimerState;
  minutes: number;
  stage_unlocked: number;
  hidden_state: 'none' | 'pending' | 'done' | 'error';
  finished_at: Date | null;
  now: Date;
}

export interface Logger {
  error(obj: unknown, msg?: string): void;
  info(obj: unknown, msg?: string): void;
}

export interface SaveBody {
  board?: string;
  notes?: Record<string, string>;
  files?: { path: string; content: string }[];
  deleteFiles?: string[];
}

export class Attempts {
  private readonly sql: Sql;
  private readonly catalog: Catalog;
  private readonly runner: RunnerClient;
  private readonly log: Logger;

  constructor(sql: Sql, catalog: Catalog, runner: RunnerClient, log: Logger) {
    this.sql = sql;
    this.catalog = catalog;
    this.runner = runner;
    this.log = log;
  }

  problem(key: string): Problem {
    const p = this.catalog.problems.get(key);
    if (!p) throw new HttpError(404, `No problem ${key}`);
    return p;
  }

  // -------------------------------------------------------------------------------------------
  // Catalog with per-user stats
  // -------------------------------------------------------------------------------------------

  async listProblems(user: string, summarize: (p: Problem) => ProblemSummary): Promise<ProblemSummary[]> {
    const rows = await this.sql<{ round: string; problem_id: string; tries: number; best: number | null; last_at: Date; reviewed: boolean }[]>`
      select a.round, a.problem_id, count(*)::int as tries, max(r.rating)::int as best, max(a.started_at) as last_at,
             bool_or(r.rating is not null or r.checked <> '{}'::jsonb) as reviewed
      from attempts a left join reviews r on r.attempt_id = a.id
      where a.user_key = ${user}
      group by a.round, a.problem_id`;
    const stats = new Map(rows.map((r) => [`${r.round}/${r.problem_id}`, r]));
    return [...this.catalog.problems.values()].map((p) => {
      const s = stats.get(p.key);
      return {
        ...summarize(p),
        stats: { tries: s?.tries ?? 0, bestRating: s?.best ?? null, lastAt: s?.last_at?.toISOString() ?? null, reviewed: !!s?.reviewed },
      };
    });
  }

  async problemAttempts(user: string, key: string) {
    const p = this.problem(key);
    return this.history(user, { round: p.round, problemId: p.id });
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------------------------

  async create(user: string, body: { problemKey: string; mode: Mode; language?: Language | null }): Promise<string> {
    const p = this.problem(body.problemKey);
    let language: Language | null = null;
    if (p.round === 'lld') {
      language = body.language ?? null;
      if (!language || !LANGUAGES.includes(language)) throw new HttpError(400, 'Pick a language');
      if (!p.languages[language]) throw new HttpError(400, `${p.meta.title} has no ${language} version yet`);
    }
    const minutes = p.meta.minutes;
    return this.sql.begin(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into attempts (user_key, round, problem_id, mode, language, minutes, deadline, timer)
        values (${user}, ${p.round}, ${p.id}, ${body.mode}, ${language}, ${minutes},
                ${body.mode === 'interview' ? tx`now() + make_interval(mins => ${minutes})` : null},
                ${body.mode === 'practice' ? tx`jsonb_build_object('running', true, 'elapsedMs', 0, 'since', now())` : tx`'{"running": false, "elapsedMs": 0, "since": null}'::jsonb`})
        returning id`;
      if (language) {
        const pack = p.languages[language]!;
        for (const f of pack.starter) {
          await tx`insert into artifacts (attempt_id, kind, path, content) values (${row.id}, 'file', ${f.path}, ${f.content})`;
        }
      }
      return row.id;
    });
  }

  /** Finishes interview attempts whose time ran out. Returns the ids it finished. */
  async expireDue(onlyId?: string): Promise<string[]> {
    const rows = await this.sql<{ id: string; round: string }[]>`
      update attempts set status = 'finished', locked = true, auto_submitted = true,
        finished_at = deadline, updated_at = now(),
        hidden_state = case when round = 'lld' then 'pending' else hidden_state end
      where status = 'open' and mode = 'interview'
        and deadline + make_interval(secs => ${GRACE_MS / 1000}) < now()
        ${onlyId ? this.sql`and id = ${onlyId}` : this.sql``}
      returning id, round`;
    for (const r of rows) if (r.round === 'lld') this.runHiddenLater(r.id);
    return rows.map((r) => r.id);
  }

  private async row(user: string, id: string): Promise<AttemptRow> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'No such attempt');
    await this.expireDue(id);
    const [row] = await this.sql<AttemptRow[]>`select *, now() as now from attempts where id = ${id} and user_key = ${user}`;
    if (!row) throw new HttpError(404, 'No such attempt');
    return row;
  }

  async view(user: string, id: string): Promise<AttemptView> {
    return this.toView(await this.row(user, id));
  }

  private async toView(row: AttemptRow): Promise<AttemptView> {
    const p = this.problem(`${row.round}/${row.problem_id}`);
    const arts = await this.sql<{ kind: string; path: string; content: string }[]>`
      select kind, path, content from artifacts where attempt_id = ${row.id} order by kind, path`;
    const notes: Record<string, string> = {};
    let board: string | null = null;
    const own: CodeFile[] = [];
    for (const a of arts) {
      if (a.kind === 'board') board = a.content;
      else if (a.kind === 'notes') notes[a.path] = a.content;
      else own.push({ path: a.path, content: a.content, readonly: false });
    }
    let files: CodeFile[] = own;
    let stages: StageView[] | undefined;
    let lastRun: RunResult | null = null;
    if (row.round === 'lld' && row.language) {
      const pack = p.languages[row.language]!;
      const given = givenFiles(pack, p.stages, row.stage_unlocked).map((f) => ({ ...f, readonly: true }));
      const givenPaths = new Set(given.map((f) => f.path));
      files = [...own.filter((f) => !givenPaths.has(f.path)), ...given].sort((a, b) => Number(a.readonly) - Number(b.readonly) || a.path.localeCompare(b.path));
      stages = p.stages.map((s, i) => ({ index: i, id: s.id, title: s.title, unlocked: i <= row.stage_unlocked, ...(i <= row.stage_unlocked ? { brief: s.brief } : {}) }));
      const [run] = await this.sql<{ id: string; result: RunResult; created_at: Date }[]>`
        select id, result, created_at from runs where attempt_id = ${row.id} and scope = 'public' order by created_at desc limit 1`;
      if (run) lastRun = { ...run.result, id: run.id, createdAt: run.created_at.toISOString() };
    }
    return {
      id: row.id,
      problemKey: p.key,
      round: row.round,
      mode: row.mode,
      language: row.language,
      status: row.status,
      locked: row.locked,
      autoSubmitted: row.auto_submitted,
      startedAt: row.started_at.toISOString(),
      deadline: row.deadline?.toISOString() ?? null,
      finishedAt: row.finished_at?.toISOString() ?? null,
      timer: row.timer,
      serverNow: row.now.toISOString(),
      problem: toDetail(p),
      board,
      notes,
      files,
      stages,
      stageUnlocked: row.stage_unlocked,
      lastRun,
    };
  }

  private assertWritable(row: AttemptRow) {
    if (row.locked) throw new HttpError(409, 'This attempt is locked.', 'locked');
    if (row.status !== 'open') throw new HttpError(409, 'This attempt is finished. Reopen it to keep working.', 'finished');
    if (row.deadline && row.now.getTime() > row.deadline.getTime() + GRACE_MS) throw new HttpError(409, "Time's up: this attempt is locked.", 'locked');
  }

  private validatePath(row: AttemptRow, p: Problem, path: string) {
    const lang = row.language!;
    // Files sit in one folder (one Java package, one Go package), so no subfolders.
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(path) || path.includes('..') || path.length > 80) {
      throw new HttpError(400, `Bad file name: ${path} (letters, digits, _ . - only; no folders)`);
    }
    if (!path.endsWith(EXT[lang])) throw new HttpError(400, `${path}: ${lang} files end in ${EXT[lang]}`);
    if (/_test\.go$|\.test\.ts$|Test\.java$/.test(path)) throw new HttpError(400, `${path}: test file names are reserved for the problem's tests`);
    const given = givenFiles(p.languages[lang]!, p.stages, p.stages.length - 1);
    if (given.some((g) => g.path === path)) throw new HttpError(400, `${path} is given by the problem and can't be changed`);
  }

  async save(user: string, id: string, body: SaveBody): Promise<{ savedAt: string }> {
    return this.sql.begin(async (tx) => {
      const [row] = await tx<AttemptRow[]>`select *, now() as now from attempts where id = ${id} and user_key = ${user} for update`;
      if (!row) throw new HttpError(404, 'No such attempt');
      this.assertWritable(row);
      const p = this.problem(`${row.round}/${row.problem_id}`);
      if (body.board !== undefined) {
        if (body.board.length > MAX_BOARD_BYTES) throw new HttpError(413, 'The board is too large to save');
        await tx`insert into artifacts (attempt_id, kind, path, content) values (${id}, 'board', '', ${body.board})
                 on conflict (attempt_id, kind, path) do update set content = excluded.content, updated_at = now()`;
      }
      for (const [step, text] of Object.entries(body.notes ?? {})) {
        if (row.round !== 'hld' || !HLD_STEPS.some((s) => s.id === step)) throw new HttpError(400, `Unknown notes section ${step}`);
        if (text.length > MAX_NOTE_BYTES) throw new HttpError(413, 'A notes section is too long');
        await tx`insert into artifacts (attempt_id, kind, path, content) values (${id}, 'notes', ${step}, ${text})
                 on conflict (attempt_id, kind, path) do update set content = excluded.content, updated_at = now()`;
      }
      if (body.files?.length || body.deleteFiles?.length) {
        if (row.round !== 'lld') throw new HttpError(400, 'Only LLD attempts have files');
        for (const path of body.deleteFiles ?? []) await tx`delete from artifacts where attempt_id = ${id} and kind = 'file' and path = ${path}`;
        for (const f of body.files ?? []) {
          this.validatePath(row, p, f.path);
          if (f.content.length > MAX_FILE_BYTES) throw new HttpError(413, `${f.path} is too large`);
          await tx`insert into artifacts (attempt_id, kind, path, content) values (${id}, 'file', ${f.path}, ${f.content})
                   on conflict (attempt_id, kind, path) do update set content = excluded.content, updated_at = now()`;
        }
        const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from artifacts where attempt_id = ${id} and kind = 'file'`;
        if (n > MAX_FILES) throw new HttpError(400, `At most ${MAX_FILES} files`);
      }
      const [{ now }] = await tx<{ now: Date }[]>`update attempts set updated_at = now() where id = ${id} returning now() as now`;
      return { savedAt: now.toISOString() };
    });
  }

  async timer(user: string, id: string, action: 'start' | 'pause' | 'reset'): Promise<TimerState> {
    const row = await this.row(user, id);
    if (row.mode !== 'practice') throw new HttpError(400, "The interview timer can't be paused or reset");
    if (row.status !== 'open') throw new HttpError(409, 'This attempt is finished');
    const t = row.timer;
    const now = row.now.getTime();
    const elapsed = t.elapsedMs + (t.running && t.since ? now - Date.parse(t.since) : 0);
    const next: TimerState =
      action === 'start' ? { running: true, elapsedMs: elapsed, since: row.now.toISOString() }
      : action === 'pause' ? { running: false, elapsedMs: elapsed, since: null }
      : { running: false, elapsedMs: 0, since: null };
    await this.sql`update attempts set timer = ${this.sql.json(next as never)}, updated_at = now() where id = ${id}`;
    return next;
  }

  async finish(user: string, id: string): Promise<AttemptView> {
    const row = await this.row(user, id);
    if (row.status === 'finished') return this.toView(row);
    const t = row.timer;
    const elapsed = t.elapsedMs + (t.running && t.since ? row.now.getTime() - Date.parse(t.since) : 0);
    const [updated] = await this.sql<AttemptRow[]>`
      update attempts set status = 'finished', updated_at = now(),
        -- Finishing at or after 0:00 is the clock running out, not you finishing early.
        auto_submitted = (mode = 'interview' and now() >= deadline),
        finished_at = case when mode = 'interview' and now() >= deadline then deadline else now() end,
        locked = (mode = 'interview'),
        timer = case when mode = 'practice' then ${this.sql.json({ running: false, elapsedMs: elapsed, since: null } as never)} else timer end,
        hidden_state = case when round = 'lld' then 'pending' else hidden_state end
      where id = ${id} and status = 'open'
      returning *, now() as now`;
    if (updated?.round === 'lld') this.runHiddenLater(id);
    return this.toView(updated ?? (await this.row(user, id)));
  }

  async reopen(user: string, id: string): Promise<AttemptView> {
    const row = await this.row(user, id);
    if (row.mode !== 'practice') throw new HttpError(409, 'Interview attempts stay locked', 'locked');
    const [updated] = await this.sql<AttemptRow[]>`
      update attempts set status = 'open', finished_at = null, updated_at = now() where id = ${id} returning *, now() as now`;
    return this.toView(updated);
  }

  // -------------------------------------------------------------------------------------------
  // LLD runs
  // -------------------------------------------------------------------------------------------

  private async runRequest(row: AttemptRow, scope: 'public' | 'hidden'): Promise<RunRequest> {
    const p = this.problem(`${row.round}/${row.problem_id}`);
    const pack = p.languages[row.language!]!;
    const own = await this.sql<FileEntry[]>`select path, content from artifacts where attempt_id = ${row.id} and kind = 'file'`;
    const given = givenFiles(pack, p.stages, row.stage_unlocked);
    const givenPaths = new Set(given.map((g) => g.path));
    const tests: RunRequest['tests'] = [];
    for (const st of p.stages.slice(0, row.stage_unlocked + 1)) {
      tests.push({ stage: st.id, files: pack.tests[st.id].public });
      if (scope === 'hidden' && pack.tests[st.id].hidden.length) tests.push({ stage: st.id, hidden: true, files: pack.tests[st.id].hidden });
    }
    return { language: row.language!, files: [...own.filter((f) => !givenPaths.has(f.path)), ...given], tests };
  }

  /** Runs the public tests of every unlocked stage; unlocks the next stage when the current one passes. */
  async run(user: string, id: string): Promise<{ run: RunResult; unlocked: boolean; attempt: AttemptView }> {
    const row = await this.row(user, id);
    if (row.round !== 'lld') throw new HttpError(400, 'Only LLD attempts have tests');
    this.assertWritable(row);
    const result = await this.runner.run(await this.runRequest(row, 'public'));
    const run: RunResult = { ...result, scope: 'public' };
    const [saved] = await this.sql<{ id: string; created_at: Date }[]>`
      insert into runs (attempt_id, scope, result) values (${id}, 'public', ${this.sql.json(run as never)}) returning id, created_at`;
    const p = this.problem(`${row.round}/${row.problem_id}`);
    const current = p.stages[row.stage_unlocked];
    const currentTests = run.tests.filter((t) => t.stage === current.id);
    const passed = run.compiled && currentTests.length > 0 && currentTests.every((t) => t.status === 'passed');
    let unlocked = false;
    if (passed && row.stage_unlocked < p.stages.length - 1) {
      const res = await this.sql`update attempts set stage_unlocked = ${row.stage_unlocked + 1}, updated_at = now()
                                 where id = ${id} and stage_unlocked = ${row.stage_unlocked}`;
      unlocked = res.count === 1;
    }
    return { run: { ...run, id: saved.id, createdAt: saved.created_at.toISOString() }, unlocked, attempt: await this.view(user, id) };
  }

  /** Hidden tests run in the background after finishing; the review page polls for them. */
  private runHiddenLater(id: string) {
    void (async () => {
      try {
        const [row] = await this.sql<AttemptRow[]>`select *, now() as now from attempts where id = ${id}`;
        const result = await this.runner.run(await this.runRequest(row, 'hidden'));
        await this.sql.begin(async (tx) => {
          await tx`insert into runs (attempt_id, scope, result) values (${id}, 'hidden', ${tx.json({ ...result, scope: 'hidden' } as never)})`;
          await tx`update attempts set hidden_state = 'done' where id = ${id}`;
        });
      } catch (e) {
        this.log.error({ err: e, attempt: id }, 'hidden test run failed');
        await this.sql`update attempts set hidden_state = 'error' where id = ${id}`.catch(() => {});
      }
    })();
  }

  async retryHidden(user: string, id: string) {
    const row = await this.row(user, id);
    if (row.round !== 'lld' || row.status !== 'finished') throw new HttpError(400, 'Nothing to run');
    await this.sql`update attempts set hidden_state = 'pending' where id = ${id}`;
    this.runHiddenLater(id);
  }

  // -------------------------------------------------------------------------------------------
  // Review and history
  // -------------------------------------------------------------------------------------------

  async review(user: string, id: string): Promise<ReviewView & { hiddenState: AttemptRow['hidden_state'] }> {
    const row = await this.row(user, id);
    if (row.status !== 'finished') throw new HttpError(409, 'Finish the attempt to see the checklist and reference', 'open');
    const p = this.problem(`${row.round}/${row.problem_id}`);
    const [rev] = await this.sql<{ checked: Record<string, boolean>; rating: number | null; notes: string }[]>`
      select checked, rating, notes from reviews where attempt_id = ${id}`;
    const [hidden] = await this.sql<{ result: RunResult; created_at: Date }[]>`
      select result, created_at from runs where attempt_id = ${id} and scope = 'hidden' order by created_at desc limit 1`;
    const [prev] = await this.sql<{ best: number | null }[]>`
      select max(r.rating)::int as best from attempts a join reviews r on r.attempt_id = a.id
      where a.user_key = ${user} and a.round = ${row.round} and a.problem_id = ${row.problem_id} and a.id <> ${id}`;
    const refFiles: CodeFile[] = row.language ? (p.languages[row.language]?.reference ?? []).map((f) => ({ ...f, readonly: true })) : [];
    return {
      attempt: await this.toView(row),
      checklist: p.checklist,
      reference: { notes: p.referenceNotes, board: p.referenceBoard, files: refFiles },
      review: rev ?? { checked: {}, rating: null, notes: '' },
      hiddenRun: hidden ? { ...hidden.result, createdAt: hidden.created_at.toISOString() } : null,
      hiddenState: row.hidden_state,
      previousBest: prev?.best ?? null,
    };
  }

  async saveReview(user: string, id: string, body: { checked?: Record<string, boolean>; rating?: number | null; notes?: string }) {
    const row = await this.row(user, id);
    if (row.status !== 'finished') throw new HttpError(409, 'Finish the attempt first', 'open');
    const p = this.problem(`${row.round}/${row.problem_id}`);
    const ids = new Set(p.checklist.groups.flatMap((g) => g.items.map((i) => i.id)));
    const checked = Object.fromEntries(Object.entries(body.checked ?? {}).filter(([k, v]) => ids.has(k) && v === true));
    if (body.rating != null && ![0, 1, 2, 3].includes(body.rating)) throw new HttpError(400, 'Rating is 0–3');
    if ((body.notes ?? '').length > MAX_NOTE_BYTES) throw new HttpError(413, 'Notes are too long');
    await this.sql`
      insert into reviews (attempt_id, checked, rating, notes) values (${id}, ${this.sql.json(checked)}, ${body.rating ?? null}, ${body.notes ?? ''})
      on conflict (attempt_id) do update set
        checked = case when ${body.checked !== undefined} then excluded.checked else reviews.checked end,
        rating = case when ${body.rating !== undefined} then excluded.rating else reviews.rating end,
        notes = case when ${body.notes !== undefined} then excluded.notes else reviews.notes end,
        updated_at = now()`;
  }

  async history(user: string, filter: { round?: string; problemId?: string } = {}): Promise<HistoryRow[]> {
    const rows = await this.sql<(AttemptRow & { checked: Record<string, boolean> | null; rating: number | null; hidden: RunResult | null })[]>`
      select a.*, now() as now, r.checked, r.rating,
        (select result from runs where attempt_id = a.id and scope = 'hidden' order by created_at desc limit 1) as hidden
      from attempts a left join reviews r on r.attempt_id = a.id
      where a.user_key = ${user}
        ${filter.round ? this.sql`and a.round = ${filter.round}` : this.sql``}
        ${filter.problemId ? this.sql`and a.problem_id = ${filter.problemId}` : this.sql``}
      order by a.started_at desc limit 500`;
    return rows.flatMap((r) => {
      const p = this.catalog.problems.get(`${r.round}/${r.problem_id}`);
      if (!p) return [];
      const end = (r.finished_at ?? r.now).getTime();
      const usedMs =
        r.mode === 'interview'
          ? Math.min(end, r.deadline!.getTime()) - r.started_at.getTime()
          : r.timer.elapsedMs + (r.timer.running && r.timer.since ? r.now.getTime() - Date.parse(r.timer.since) : 0);
      const total = p.checklist.groups.reduce((n, g) => n + g.items.length, 0);
      return [
        {
          id: r.id,
          problemKey: p.key,
          title: p.meta.title,
          round: r.round,
          mode: r.mode,
          language: r.language,
          startedAt: r.started_at.toISOString(),
          usedMs: Math.max(0, usedMs),
          minutes: r.minutes,
          autoSubmitted: r.auto_submitted,
          status: r.status,
          checklist: r.checked ? { done: Object.values(r.checked).filter(Boolean).length, total } : null,
          tests: r.hidden ? { passed: r.hidden.tests.filter((t) => t.status === 'passed').length, total: r.hidden.tests.length } : null,
          rating: r.rating,
        },
      ];
    });
  }

  /** The user's checklist items missed most often, across reviewed attempts. */
  async weakSpots(user: string, limit = 6) {
    const rows = await this.sql<{ round: string; problem_id: string; checked: Record<string, boolean> }[]>`
      select a.round, a.problem_id, r.checked from attempts a join reviews r on r.attempt_id = a.id
      where a.user_key = ${user} and a.status = 'finished'`;
    const tally = new Map<string, { text: string; theme: string | null; missed: number; seen: number }>();
    for (const r of rows) {
      const p = this.catalog.problems.get(`${r.round}/${r.problem_id}`);
      if (!p) continue;
      for (const g of p.checklist.groups)
        for (const it of g.items) {
          const key = it.theme ?? `${p.key}:${it.id}`;
          const t = tally.get(key) ?? { text: it.theme ? THEMES[it.theme] : it.text, theme: it.theme ?? null, missed: 0, seen: 0 };
          t.seen++;
          if (!r.checked[it.id]) t.missed++;
          tally.set(key, t);
        }
    }
    return [...tally.values()].filter((t) => t.missed > 0).sort((a, b) => b.missed / b.seen - a.missed / a.seen || b.missed - a.missed).slice(0, limit);
  }

  /** Files and tests for a debug session of one test. */
  async debugRequest(user: string, id: string): Promise<RunRequest> {
    const row = await this.row(user, id);
    if (row.round !== 'lld') throw new HttpError(400, 'Only LLD attempts can be debugged');
    if (row.status !== 'open') throw new HttpError(409, 'This attempt is finished', 'finished');
    return this.runRequest(row, 'public');
  }
}
