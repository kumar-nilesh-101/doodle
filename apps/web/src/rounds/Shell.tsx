import clsx from 'clsx';
import { Lock } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { LANGUAGE_LABEL, ROUNDS, type AttemptView, type TimerState } from '@doodle/rounds';
import { Button, Logo, ModeBadge, SaveIndicator, Spinner } from '../components/ui';
import { timerAction } from '../lib/api';
import type { SaveState } from '../lib/autosave';
import { clock } from '../lib/format';

/** Server time minus local time, so timers agree with the server's deadline. */
export function useServerOffset(attempt: AttemptView): number {
  const [offset] = useState(() => Date.parse(attempt.serverNow) - Date.now());
  return offset;
}

function useTick(ms = 250) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

function PracticeTimer({ attempt, offset }: { attempt: AttemptView; offset: number }) {
  useTick();
  const [timer, setTimer] = useState<TimerState>(attempt.timer);
  const [busy, setBusy] = useState(false);
  const now = Date.now() + offset;
  const elapsed = timer.elapsedMs + (timer.running && timer.since ? now - Date.parse(timer.since) : 0);
  const over = elapsed > attempt.problem.minutes * 60_000;
  const act = async (a: 'start' | 'pause' | 'reset') => {
    setBusy(true);
    try {
      setTimer(await timerAction(attempt.id, a));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] border border-line bg-panel py-1 pr-1 pl-3">
      <span className="text-xs text-muted">Suggested {attempt.problem.minutes}:00</span>
      <span className={clsx('min-w-16 text-right font-mono text-lg font-medium tabular', over ? 'text-fail' : 'text-fg')} aria-label="Elapsed time">
        {clock(elapsed)}
      </span>
      <button
        disabled={busy || attempt.status !== 'open'}
        onClick={() => act(timer.running ? 'pause' : 'start')}
        className="h-8 rounded-[7px] bg-[#26282e] px-3 text-[13px] font-medium hover:bg-hover disabled:opacity-50"
      >
        {timer.running ? 'Pause' : elapsed > 0 ? 'Resume' : 'Start'}
      </button>
      <button disabled={busy || attempt.status !== 'open'} onClick={() => act('reset')} className="h-8 rounded-[7px] px-2.5 text-[13px] text-muted hover:text-fg disabled:opacity-50">
        Reset
      </button>
    </div>
  );
}

function InterviewTimer({ attempt, offset, onExpire }: { attempt: AttemptView; offset: number; onExpire: () => void }) {
  useTick();
  const fired = useRef(false);
  const left = Date.parse(attempt.deadline!) - (Date.now() + offset);
  useEffect(() => {
    if (left <= 0 && !fired.current && attempt.status === 'open') {
      fired.current = true;
      onExpire();
    }
  }, [left, attempt.status, onExpire]);
  const urgent = left < 5 * 60_000;
  return (
    <div className={clsx('flex items-center gap-2.5 rounded-[10px] border px-3.5 py-1.5', urgent ? 'border-[#6a2c26] bg-[#2a1514]' : 'border-[#4a2522] bg-[#1d1414]')}>
      <Lock size={14} className="text-interview" aria-hidden />
      <span className="font-mono text-lg font-medium text-[#ffb3a8] tabular" role="timer" aria-label="Time left">
        {clock(left)}
      </span>
      <span className="text-xs text-[#c99a94]">left · can't pause</span>
    </div>
  );
}

interface ShellProps {
  attempt: AttemptView;
  saveState: SaveState;
  onFinish: () => void;
  finishing: boolean;
  onExpire: () => void;
  actions?: ReactNode;
  children: ReactNode;
}

export function WorkspaceShell({ attempt, saveState, onFinish, finishing, onExpire, actions, children }: ShellProps) {
  const offset = useServerOffset(attempt);
  return (
    <div className="flex h-full min-h-[600px] flex-col">
      <header className="flex min-h-14 flex-wrap items-center gap-4 border-b border-line-soft px-4">
        <Link to={`/p/${attempt.round}/${attempt.problem.id}`} aria-label="Back to the problem">
          <Logo size={24} />
        </Link>
        <span className="text-[15px] font-semibold">{attempt.problem.title}</span>
        <span className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-muted">
          {ROUNDS[attempt.round].short}
          {attempt.language ? ` · ${LANGUAGE_LABEL[attempt.language]}` : ''}
        </span>
        <ModeBadge mode={attempt.mode} />
        <div className="flex-1" />
        {attempt.mode === 'practice' ? <PracticeTimer attempt={attempt} offset={offset} /> : <InterviewTimer attempt={attempt} offset={offset} onExpire={onExpire} />}
        <div className="flex-1" />
        <SaveIndicator state={saveState} />
        {actions}
        <Button variant="primary" onClick={onFinish} disabled={finishing}>
          {finishing && <Spinner />}
          Finish
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">{children}</div>
    </div>
  );
}

export function ConfirmFinish({ attempt, onConfirm, onCancel }: { attempt: AttemptView; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Finish this attempt"
        onClick={(e) => e.stopPropagation()}
        className="flex w-[440px] max-w-full flex-col gap-3.5 rounded-2xl border border-line bg-panel p-7"
      >
        <h2 className="m-0 text-xl font-semibold">Finish and review?</h2>
        <p className="m-0 text-sm leading-relaxed text-muted">
          {attempt.mode === 'interview'
            ? 'Your work will be submitted and locked. Then you can compare it with the checklist and reference.'
            : 'You will see the checklist and reference. In practice mode you can reopen the attempt afterwards.'}
          {attempt.round === 'lld' ? ' Hidden tests run for every stage you reached.' : ''}
        </p>
        <div className="mt-1.5 flex gap-2.5">
          <Button variant="primary" className="h-11 flex-1" onClick={onConfirm} autoFocus>
            Finish
          </Button>
          <Button variant="secondary" className="h-11" onClick={onCancel}>
            Keep working
          </Button>
        </div>
      </div>
    </div>
  );
}
