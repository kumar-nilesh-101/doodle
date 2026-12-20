import clsx from 'clsx';
import { ArrowDownToDot, ArrowUpFromDot, Bug, ChevronDown, ChevronRight, Pause, Play, RedoDot, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RunResult, StageView, TestResult } from '@doodle/rounds';
import { Select, Spinner } from '../../components/ui';
import { isOwnPath, type useDebugger, type Variable } from './debugger';

type Debugger = ReturnType<typeof useDebugger>;
export type PanelTab = 'tests' | 'output' | 'debug';

interface Props {
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  run: RunResult | null;
  running: boolean;
  stages: StageView[];
  dbg: Debugger;
  canDebug: boolean;
  onDebug: (t: TestResult) => void;
}

export function BottomPanel({ tab, setTab, run, running, stages, dbg, canDebug, onDebug }: Props) {
  const byStage = (id: string) => run?.tests.filter((t) => t.stage === id) ?? [];
  return (
    <div className="flex h-full flex-col bg-bg">
      <div className="flex min-h-10 flex-wrap items-center gap-1 border-b border-[#1c1d22] px-2">
        {(
          [
            ['tests', 'Tests'],
            ['output', 'Output'],
            ['debug', 'Debug'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            aria-pressed={tab === k}
            className={clsx('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px]', tab === k ? 'bg-raised font-semibold text-fg' : 'text-muted hover:text-fg')}
          >
            {label}
            {k === 'debug' && dbg.active && <span className={clsx('h-1.5 w-1.5 rounded-full', dbg.state.status === 'paused' ? 'bg-accent' : 'bg-pass')} />}
          </button>
        ))}
        <div className="flex-1" />
        {running && (
          <span className="flex items-center gap-2 px-2 text-xs text-muted">
            <Spinner /> Running tests…
          </span>
        )}
        {!running && run && (
          <div className="flex items-center gap-4 px-2">
            {stages
              .filter((s) => s.unlocked)
              .map((s) => {
                const ts = byStage(s.id);
                if (!ts.length) return null;
                const passed = ts.filter((t) => t.status === 'passed').length;
                return (
                  <span key={s.id} className={clsx('text-xs', passed === ts.length ? 'text-pass' : 'text-medium')}>
                    {s.index === 0 ? 'Base' : `Follow-up ${s.index}`} {passed}/{ts.length}
                  </span>
                );
              })}
            <span className="font-mono text-[11px] text-faint">{(run.durationMs / 1000).toFixed(1)} s</span>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'tests' && <TestsTab run={run} stages={stages} canDebug={canDebug} onDebug={onDebug} debugging={dbg.state.test} />}
        {tab === 'output' && <OutputTab run={run} />}
        {tab === 'debug' && <DebugTab dbg={dbg} />}
      </div>
    </div>
  );
}

function TestsTab({
  run,
  stages,
  canDebug,
  onDebug,
  debugging,
}: {
  run: RunResult | null;
  stages: StageView[];
  canDebug: boolean;
  onDebug: (t: TestResult) => void;
  debugging: { stage: string; name: string } | null;
}) {
  if (!run) return <p className="m-0 px-4 py-3 text-sm text-faint">Press Run tests (⌘↵) to run the public tests of every stage you've unlocked.</p>;
  if (!run.compiled)
    return (
      <div className="flex flex-col gap-2 p-3">
        <span className="text-sm font-medium text-fail">Didn't compile</span>
        <pre className="font-code m-0 rounded-lg border border-[#3a2220] bg-[#1d1414] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[#e9c3bd]">{run.compileOutput}</pre>
      </div>
    );
  const stageName = (id: string) => {
    const s = stages.find((x) => x.id === id);
    return s ? (s.index === 0 ? 'base' : `fu${s.index}`) : id;
  };
  return (
    <div className="flex flex-col py-1.5">
      {run.timedOut && <p className="m-0 px-4 py-1.5 text-sm text-fail">The run hit its time limit (an infinite loop or a deadlock?).</p>}
      {run.tests.length === 0 && <p className="m-0 px-4 py-1.5 text-sm text-faint">No tests reported.</p>}
      {run.tests.map((t) => {
        const ok = t.status === 'passed';
        const isDebugging = debugging?.stage === t.stage && debugging.name === t.name;
        return (
          <div key={`${t.stage}/${t.name}`} className="group flex flex-col px-4 py-1">
            <div className="flex items-center gap-2.5 font-code text-[12.5px]">
              <span className={clsx('w-3.5', ok ? 'text-pass' : t.status === 'skipped' ? 'text-faint' : 'text-fail')} aria-label={t.status}>
                {ok ? '✓' : t.status === 'skipped' ? '–' : '✗'}
              </span>
              <span className="flex-1 text-fg-2">
                <span className="text-faint">{stageName(t.stage)} · </span>
                {t.name}
              </span>
              {t.durationMs != null && <span className="text-faint">{Math.round(t.durationMs)} ms</span>}
              {canDebug && (
                <button
                  onClick={() => onDebug(t)}
                  title="Debug this test (stops at your breakpoints)"
                  aria-label={`Debug ${t.name}`}
                  className={clsx(
                    'flex h-7 w-7 items-center justify-center rounded-md hover:bg-raised',
                    isDebugging ? 'text-accent' : 'text-muted opacity-60 group-hover:opacity-100 focus:opacity-100',
                  )}
                >
                  <Bug size={14} />
                </button>
              )}
            </div>
            {!ok && t.message && (
              <pre className="font-code mt-1.5 mb-0.5 ml-6 rounded-lg border border-[#3a2220] bg-[#1d1414] px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-[#e9c3bd]">{t.message}</pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

function OutputTab({ run }: { run: RunResult | null }) {
  const text = [run?.compileOutput, run?.stdout].filter(Boolean).join('\n');
  return <pre className="font-code m-0 p-3 text-xs leading-relaxed whitespace-pre-wrap text-fg-2">{text || 'No output.'}</pre>;
}

function DebugTab({ dbg }: { dbg: Debugger }) {
  const s = dbg.state;
  if (s.status === 'idle')
    return (
      <div className="flex flex-col gap-1 px-4 py-3 text-sm text-muted">
        <span>Click the gutter left of a line number to set a breakpoint, then press the bug next to a test.</span>
        <span className="text-xs text-faint">F5 continue · F10 step over · F11 step into · ⇧F11 step out · ⇧F5 stop</span>
      </div>
    );
  const paused = s.status === 'paused';
  const live = s.status === 'running' || paused;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-[#1c1d22] px-2 py-1">
        <DbgButton label="Continue (F5)" disabled={!paused} onClick={() => dbg.step('continue')}>
          <Play size={15} />
        </DbgButton>
        <DbgButton label="Pause" disabled={s.status !== 'running'} onClick={() => dbg.step('pause')}>
          <Pause size={15} />
        </DbgButton>
        <DbgButton label="Step over (F10)" disabled={!paused} onClick={() => dbg.step('next')}>
          <RedoDot size={15} />
        </DbgButton>
        <DbgButton label="Step into (F11)" disabled={!paused} onClick={() => dbg.step('stepIn')}>
          <ArrowDownToDot size={15} />
        </DbgButton>
        <DbgButton label="Step out (⇧F11)" disabled={!paused} onClick={() => dbg.step('stepOut')}>
          <ArrowUpFromDot size={15} />
        </DbgButton>
        <DbgButton label="Stop (⇧F5)" disabled={!live && s.status !== 'starting'} onClick={dbg.stop}>
          <Square size={14} className="text-fail" />
        </DbgButton>
        <span className="ml-2 flex items-center gap-2 text-xs text-muted">
          {s.status === 'starting' && <Spinner />}
          {s.test && <span className="font-code text-fg-2">{s.test.name}</span>}
          <span>
            {
              {
                starting: 'starting…',
                running: 'running',
                paused: `paused${s.stopReason ? ` on ${s.stopReason}` : ''}`,
                ended: 'ended',
                error: 'error',
                idle: '',
              }[s.status]
            }
          </span>
        </span>
        <div className="flex-1" />
        {s.threads.length > 1 && (
          <Select
            size="sm"
            label="Thread"
            value={String(s.threadId ?? '')}
            onChange={(v) => void dbg.selectThread(Number(v))}
            options={s.threads.map((t) => [String(t.id), t.name])}
          />
        )}
      </div>
      {s.message && s.status !== 'paused' && (
        <p className={clsx('m-0 px-4 py-2 text-[13px] whitespace-pre-wrap', s.status === 'error' ? 'text-fail' : 'text-muted')}>{s.message}</p>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="w-[38%] min-w-[200px] overflow-auto border-r border-[#1c1d22]">
          <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Call stack</div>
          {s.frames.map((f) => (
            <button
              key={f.id}
              onClick={() => void dbg.selectFrame(f.id)}
              className={clsx(
                'flex w-full items-baseline justify-between gap-3 px-3 py-1 text-left font-code text-xs',
                f.id === s.frameId ? 'bg-accent-soft text-fg' : isOwnPath(f.path) ? 'text-fg-2 hover:bg-raised' : 'text-ghost hover:bg-raised',
              )}
            >
              <span className="truncate">{f.name}</span>
              <span className="shrink-0 text-faint">{f.path ? `${f.path.split('/').pop()}:${f.line}` : ''}</span>
            </button>
          ))}
          {!s.frames.length && <p className="m-0 px-3 py-1 text-xs text-ghost">{paused ? '' : 'Not paused'}</p>}
        </div>
        <div className="min-w-0 flex-1 overflow-auto">
          <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Variables</div>
          {s.scopes.map((sc, i) => (
            <ScopeTree key={`${s.frameId}-${sc.name}`} name={sc.name} refId={sc.variablesReference} load={dbg.variables} defaultOpen={i === 0} />
          ))}
          {!s.scopes.length && <p className="m-0 px-3 py-1 text-xs text-ghost">{paused ? 'No variables' : 'Not paused'}</p>}
        </div>
        <div className="w-[30%] min-w-[180px] overflow-auto border-l border-[#1c1d22]">
          <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Output</div>
          <pre className="font-code m-0 px-3 pb-2 text-[11.5px] leading-relaxed whitespace-pre-wrap text-fg-2">{s.output || ' '}</pre>
        </div>
      </div>
    </div>
  );
}

function DbgButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-md text-fg-2 hover:bg-raised disabled:text-ghost disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function ScopeTree({ name, refId, load, defaultOpen }: { name: string; refId: number; load: (ref: number) => Promise<Variable[]>; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-1 px-2 py-0.5 text-left text-xs font-medium text-muted hover:bg-raised">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {name}
      </button>
      {open && <VarList refId={refId} load={load} depth={1} />}
    </div>
  );
}

function VarList({ refId, load, depth }: { refId: number; load: (ref: number) => Promise<Variable[]>; depth: number }) {
  const [vars, setVars] = useState<Variable[] | null>(null);
  useEffect(() => {
    let live = true;
    load(refId).then(
      (v) => live && setVars(v),
      () => live && setVars([]),
    );
    return () => {
      live = false;
    };
  }, [refId, load]);
  if (!vars) return <div className="py-0.5 text-xs text-ghost" style={{ paddingLeft: depth * 14 + 8 }}>…</div>;
  if (!vars.length) return <div className="py-0.5 text-xs text-ghost" style={{ paddingLeft: depth * 14 + 8 }}>empty</div>;
  return (
    <>
      {vars.map((v, i) => (
        <VarRow key={`${v.name}-${i}`} v={v} load={load} depth={depth} />
      ))}
    </>
  );
}

function VarRow({ v, load, depth }: { v: Variable; load: (ref: number) => Promise<Variable[]>; depth: number }) {
  const [open, setOpen] = useState(false);
  const expandable = v.variablesReference > 0 && depth < 8;
  return (
    <div>
      <button
        onClick={() => expandable && setOpen(!open)}
        className={clsx('flex w-full items-baseline gap-1 py-0.5 pr-2 text-left font-code text-[12px]', expandable ? 'hover:bg-raised' : 'cursor-default')}
        style={{ paddingLeft: depth * 14 }}
      >
        <span className="inline-flex w-3 shrink-0 text-faint">{expandable ? open ? <ChevronDown size={11} /> : <ChevronRight size={11} /> : null}</span>
        <span className="text-[#8fb3ff]">{v.name}</span>
        <span className="text-faint">=</span>
        <span className="truncate text-fg-2" title={v.value}>
          {v.value}
        </span>
        {v.type && <span className="ml-auto shrink-0 pl-2 text-[11px] text-ghost">{v.type}</span>}
      </button>
      {open && <VarList refId={v.variablesReference} load={load} depth={depth + 1} />}
    </div>
  );
}
