import clsx from 'clsx';
import { lazy, Suspense, useState } from 'react';
import { HLD_STEPS } from '@doodle/rounds';
import { Spinner } from '../../components/ui';
import type { ReviewData } from '../../lib/api';

const Whiteboard = lazy(() => import('../Whiteboard'));

export function HldAttemptView({ data }: { data: ReviewData }) {
  const a = data.attempt;
  const [tab, setTab] = useState<'board' | 'notes'>(a.board ? 'board' : 'notes');
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center gap-1 border-b border-line bg-panel px-2.5 py-2">
        <span className="px-1.5 text-[13px] font-semibold">Your attempt</span>
        <span className="text-xs text-faint">read-only</span>
        <div className="flex-1" />
        {(['board', 'notes'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={clsx('rounded-md px-2.5 py-1 text-xs capitalize', tab === t ? 'bg-line text-fg' : 'text-muted hover:text-fg')}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'board' ? (
        <div className="relative h-[460px] bg-board">
          {a.board ? (
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-muted">
                  <Spinner />
                </div>
              }
            >
              <Whiteboard initial={a.board} readOnly />
            </Suspense>
          ) : (
            <p className="m-0 p-6 text-sm text-faint">You didn't draw anything.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-line-soft">
          {HLD_STEPS.map((s) => (
            <div key={s.id} className="flex flex-col gap-1.5 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-[0.04em] text-muted">{s.label}</span>
              {a.notes[s.id]?.trim() ? (
                <pre className="font-code m-0 text-[12.5px] leading-[1.7] whitespace-pre-wrap text-fg-2">{a.notes[s.id]}</pre>
              ) : (
                <span className="text-sm text-ghost">empty</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
