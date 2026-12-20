import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Lock, Play, Plus, Trash2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AttemptView, CodeFile, RunResult, StageView, TestResult } from '@doodle/rounds';
import { Button, Markdown, SectionTitle, Spinner } from '../../components/ui';
import { ApiError, runTests } from '../../lib/api';
import type { WorkspaceProps } from '../../pages/Workspace';
import { WorkspaceShell } from '../Shell';
import { BottomPanel, type PanelTab } from './BottomPanel';
import { CodeEditor } from './CodeEditor';
import { useDebugger } from './debugger';

const Whiteboard = lazy(() => import('../Whiteboard'));

const EXT = { java: '.java', ts: '.ts', go: '.go' } as const;

function newFileTemplate(lang: 'java' | 'ts' | 'go', path: string): string {
  const base = path.split('/').pop()!.replace(/\.\w+$/, '');
  if (lang === 'java') return `public class ${base} {\n}\n`;
  if (lang === 'go') return 'package lld\n';
  return '';
}

function stageLabel(s: StageView) {
  return s.index === 0 ? 'Base' : `Follow-up ${s.index}`;
}

function useBreakpoints(attemptId: string) {
  const key = `doodle.bp.${attemptId}`;
  const [bps, setBps] = useState<Record<string, number[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, number[]>;
    } catch {
      return {};
    }
  });
  const set = useCallback(
    (path: string, lines: number[]) =>
      setBps((prev) => {
        const cur = prev[path] ?? [];
        if (cur.length === lines.length && cur.every((l, i) => l === lines[i])) return prev;
        const next = { ...prev, [path]: lines };
        if (!lines.length) delete next[path];
        localStorage.setItem(key, JSON.stringify(next));
        return next;
      }),
    [key],
  );
  return [bps, set] as const;
}

export function LldWorkspace({ attempt: initial, save, finish, finishing, expire }: WorkspaceProps) {
  const qc = useQueryClient();
  const [attempt, setAttempt] = useState<AttemptView>(initial);
  const [files, setFiles] = useState<CodeFile[]>(initial.files);
  const [active, setActive] = useState(() => initial.files.find((f) => !f.readonly)?.path ?? initial.files[0]?.path ?? '');
  const [view, setView] = useState<'code' | 'sketch'>('code');
  const [run, setRun] = useState<RunResult | null>(initial.lastRun ?? null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>('tests');
  const [selectedStage, setSelectedStage] = useState(initial.stageUnlocked);
  const [unlockedNote, setUnlockedNote] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [bps, setBp] = useBreakpoints(attempt.id);
  const dbg = useDebugger(attempt.id, bps);
  const lang = attempt.language!;
  const stages = attempt.stages ?? [];

  const onChange = useCallback(
    (path: string, content: string) => {
      setFiles((fs) => fs.map((f) => (f.path === path ? { ...f, content } : f)));
      save.queue({ files: [{ path, content }] });
    },
    [save],
  );

  const applyAttempt = (next: AttemptView) => {
    setAttempt(next);
    // Keep your local edits; take given files (which can change with a stage) from the server.
    setFiles((cur) => {
      const own = cur.filter((f) => !f.readonly);
      const ownPaths = new Set(own.map((f) => f.path));
      return [...own, ...next.files.filter((f) => f.readonly && !ownPaths.has(f.path))];
    });
    qc.setQueryData(['attempt', next.id], next);
  };

  const doRun = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setRunError(null);
    setTab('tests');
    try {
      await save.flush();
      const res = await runTests(attempt.id);
      setRun(res.run);
      if (res.unlocked) {
        applyAttempt(res.attempt);
        const st = res.attempt.stages![res.attempt.stageUnlocked];
        setSelectedStage(st.index);
        setUnlockedNote(`${stageLabel(st)} unlocked: ${st.title}`);
      }
    } catch (e) {
      setRunError(e instanceof ApiError ? e.message : 'Could not run the tests');
    } finally {
      setRunning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.id, running, save]);

  const debugTest = async (t: TestResult) => {
    await save.flush();
    setTab('debug');
    void dbg.start({ stage: t.stage, name: t.name, id: t.id ?? t.name });
  };

  // Jump to the paused file.
  useEffect(() => {
    if (dbg.paused && files.some((f) => f.path === dbg.paused!.path)) {
      setView('code');
      setActive(dbg.paused.path);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dbg.paused?.path, dbg.paused?.line]);

  // Debugger keys, as in VS Code.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!dbg.active) return;
      const k = e.key;
      if (k === 'F5' && e.shiftKey) dbg.stop();
      else if (k === 'F5') dbg.step('continue');
      else if (k === 'F10') dbg.step('next');
      else if (k === 'F11' && e.shiftKey) dbg.step('stepOut');
      else if (k === 'F11') dbg.step('stepIn');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dbg]);

  const own = files.filter((f) => !f.readonly);
  const given = files.filter((f) => f.readonly);
  const shownStage = stages[selectedStage] ?? stages[0];

  const addFile = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = new FormData(e.currentTarget).get('name') as string;
    let name = input.trim();
    if (!name) return setAdding(false);
    if (!name.endsWith(EXT[lang])) name += EXT[lang];
    if (files.some((f) => f.path === name)) return setActive(name);
    const content = newFileTemplate(lang, name);
    setFiles((fs) => [...fs, { path: name, content, readonly: false }]);
    save.queue({ files: [{ path: name, content }] });
    setActive(name);
    setAdding(false);
  };

  const removeFile = (path: string) => {
    if (!confirm(`Delete ${path}?`)) return;
    setFiles((fs) => fs.filter((f) => f.path !== path));
    save.queue({ deleteFiles: [path] });
    if (active === path) setActive(files.find((f) => f.path !== path)?.path ?? '');
  };

  const lastRunTestsFor = useMemo(() => {
    const m = new Map<string, { passed: number; total: number }>();
    for (const t of run?.tests ?? []) {
      const e = m.get(t.stage) ?? { passed: 0, total: 0 };
      e.total++;
      if (t.status === 'passed') e.passed++;
      m.set(t.stage, e);
    }
    return m;
  }, [run]);

  return (
    <WorkspaceShell
      attempt={attempt}
      saveState={save.state}
      onFinish={finish}
      finishing={finishing}
      onExpire={expire}
      actions={
        <Button variant="secondary" onClick={() => void doRun()} disabled={running}>
          {running ? <Spinner /> : <Play size={14} />}
          Run tests <kbd className="font-mono text-[11px] text-muted">⌘↵</kbd>
        </Button>
      }
    >
      <aside className="flex w-[330px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line-soft p-[18px]">
        <details className="group rounded-xl border border-line bg-panel">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">
            <span className="text-muted group-open:hidden">▸ </span>
            <span className="hidden text-muted group-open:inline">▾ </span>
            The problem
          </summary>
          <div className="px-4 pb-4 text-[13px] text-fg-2">
            <Markdown text={attempt.problem.brief} />
          </div>
        </details>

        <SectionTitle>Stages</SectionTitle>
        <div className="flex flex-col gap-1.5">
          {stages.map((s) => {
            const score = lastRunTestsFor.get(s.id);
            const done = score && score.passed === score.total && s.index < attempt.stageUnlocked;
            return (
              <button
                key={s.id}
                disabled={!s.unlocked}
                onClick={() => setSelectedStage(s.index)}
                className={clsx(
                  'flex min-h-11 items-center gap-2.5 rounded-[10px] border px-3 text-left text-sm',
                  selectedStage === s.index ? 'border-accent bg-[#1d1a13]' : 'border-line',
                  s.unlocked ? 'hover:bg-raised' : 'text-faint',
                )}
              >
                <span
                  className={clsx(
                    'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs',
                    !s.unlocked ? 'bg-raised text-faint' : s.index < attempt.stageUnlocked ? 'bg-easy-bg text-easy' : 'bg-medium-bg text-medium',
                  )}
                >
                  {!s.unlocked ? <Lock size={11} /> : s.index < attempt.stageUnlocked || done ? '✓' : s.index}
                </span>
                <span className="flex-1">
                  {stageLabel(s)}: {s.unlocked ? s.title : 'locked'}
                </span>
                {score && <span className="font-mono text-xs text-muted">{`${score.passed}/${score.total}`}</span>}
              </button>
            );
          })}
        </div>

        {unlockedNote && (
          <div className="rounded-[10px] border border-[#3d3418] bg-[#1d1a13] px-3.5 py-2.5 text-[13px] text-accent" role="status">
            {unlockedNote}
          </div>
        )}

        {shownStage?.brief && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel p-4 text-sm leading-relaxed">
            <span className="text-xs font-semibold text-accent">
              {shownStage.index === 0 ? 'BASE' : `FOLLOW-UP ${shownStage.index} · FROM THE INTERVIEWER`}
            </span>
            <Markdown text={shownStage.brief} className="text-fg-2" />
          </div>
        )}
        <p className="m-0 text-xs leading-normal text-faint">
          The next follow-up unlocks when this stage's public tests pass. Hidden tests for every stage you reach run when you finish.
        </p>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center overflow-x-auto border-b border-line-soft">
          {[...own, ...given].map((f) => (
            <div
              key={f.path}
              className={clsx('group flex h-10 shrink-0 items-center border-r border-line-soft', active === f.path && view === 'code' ? 'bg-sunken' : '')}
            >
              <button
                onClick={() => {
                  setActive(f.path);
                  setView('code');
                }}
                className={clsx('flex h-full items-center gap-1.5 pr-2 pl-3.5 font-mono text-[12.5px] whitespace-nowrap', active === f.path && view === 'code' ? 'text-fg' : 'text-muted hover:text-fg')}
              >
                {f.path}
                {f.readonly && <span className="text-[10px] text-faint">given</span>}
              </button>
              {!f.readonly && own.length > 1 && (
                <button
                  onClick={() => removeFile(f.path)}
                  aria-label={`Delete ${f.path}`}
                  className="mr-1.5 flex h-6 w-6 items-center justify-center rounded text-faint opacity-0 group-hover:opacity-100 hover:bg-raised hover:text-fail focus:opacity-100"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
          {adding ? (
            <form onSubmit={addFile} className="flex items-center px-2">
              <input
                name="name"
                autoFocus
                placeholder={`Name${EXT[lang]}`}
                onBlur={(e) => e.currentTarget.form?.requestSubmit()}
                onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
                className="h-7 w-44 rounded-md border border-line bg-panel px-2 font-mono text-xs text-fg outline-none focus:border-accent"
              />
            </form>
          ) : (
            <button onClick={() => setAdding(true)} aria-label="New file" className="flex h-10 w-10 shrink-0 items-center justify-center text-muted hover:text-fg">
              <Plus size={16} />
            </button>
          )}
          <div className="flex-1" />
          <div className="mr-2.5 flex shrink-0 gap-0.5 rounded-lg border border-line bg-panel p-0.5">
            {(['code', 'sketch'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={clsx('rounded-md px-2.5 py-1 text-xs', view === v ? 'bg-line text-fg' : 'text-muted hover:text-fg')}>
                {v === 'code' ? 'Code' : 'Class sketch'}
              </button>
            ))}
          </div>
        </div>

        {dbg.active && view === 'code' && dbg.state.status !== 'idle' && (
          <div className="border-b border-line-soft bg-[#15140f] px-4 py-1 text-xs text-muted">
            Debugging <span className="font-code text-fg-2">{dbg.state.test?.name}</span> on the code as it was when you pressed debug. Edits apply to the next run.
          </div>
        )}

        <div className="relative min-h-0 flex-1 bg-sunken">
          <div className={clsx('absolute inset-0', view !== 'code' && 'invisible')}>
            {active && (
              <CodeEditor files={files} active={active} onChange={onChange} breakpoints={bps} onBreakpoints={setBp} paused={dbg.paused} onRun={() => void doRun()} />
            )}
          </div>
          {view === 'sketch' && (
            <div className="absolute inset-0 bg-board">
              <Suspense fallback={<Spinner />}>
                <Whiteboard initial={attempt.board} onChange={(json) => save.queue({ board: json })} />
              </Suspense>
            </div>
          )}
        </div>

        {runError && <div className="border-t border-[#4a2522] bg-[#1d1414] px-4 py-2 text-[13px] text-[#ffb3a8]">{runError}</div>}
        <div className="h-[260px] shrink-0 border-t border-line-soft">
          <BottomPanel tab={tab} setTab={setTab} run={run} running={running} stages={stages} dbg={dbg} canDebug={!running} onDebug={(t) => void debugTest(t)} />
        </div>
      </section>
    </WorkspaceShell>
  );
}
