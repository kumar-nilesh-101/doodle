import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { LANGUAGE_LABEL, ROUNDS, type HistoryRow } from '@doodle/rounds';
import { ModeBadge, PageMessage, Select, Spinner, TopNav } from '../components/ui';
import { useHistory, useInsights } from '../lib/api';
import { clock, ratingColor, ratingLabel, shortDate } from '../lib/format';

function result(r: HistoryRow): string {
  if (r.status === 'open') return 'In progress';
  const parts: string[] = [];
  if (r.tests) parts.push(`Tests ${r.tests.passed}/${r.tests.total}`);
  if (r.checklist) parts.push(`Checklist ${r.checklist.done}/${r.checklist.total}`);
  return parts.join(' · ') || 'Not reviewed';
}

export function History() {
  const { data, isLoading, error } = useHistory();
  const insights = useInsights();
  const [round, setRound] = useState('');
  const [mode, setMode] = useState('');
  const rows = (data ?? []).filter((r) => (!round || r.round === round) && (!mode || r.mode === mode));

  return (
    <div className="min-h-full">
      <TopNav active="history" />
      <main className="mx-auto flex max-w-[1320px] flex-col gap-[22px] p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="m-0 text-[32px] font-semibold tracking-tight">History</h1>
            <p className="mt-1.5 mb-0 text-[15px] text-muted">Every attempt, newest first. Open one to see your work next to the reference.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select label="Round" value={round} onChange={setRound} options={[['', 'All'], ['hld', 'HLD'], ['lld', 'LLD']]} />
            <Select label="Mode" value={mode} onChange={setMode} options={[['', 'All'], ['practice', 'Practice'], ['interview', 'Interview']]} />
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center p-16 text-muted">
            <Spinner />
          </div>
        ) : error ? (
          <PageMessage title="Couldn't load history">{(error as Error).message}</PageMessage>
        ) : (
          <div className="flex flex-wrap items-start gap-6">
            <div className="min-w-0 flex-[999_1_680px] overflow-x-auto">
              {rows.length === 0 ? (
                <div className="rounded-xl border border-line bg-panel p-8 text-center text-sm text-muted">
                  No attempts yet. <Link to="/" className="text-accent">Pick a problem</Link> to start.
                </div>
              ) : (
                <table className="w-full min-w-[820px] border-separate border-spacing-0 overflow-clip rounded-xl border border-line">
                  <thead>
                    <tr className="[&>th]:border-b [&>th]:border-line [&>th]:bg-panel [&>th]:px-3.5 [&>th]:py-2.5 [&>th]:text-left [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted">
                      <th scope="col" style={{ width: '10%' }}>Date</th>
                      <th scope="col" style={{ width: '22%' }}>Problem</th>
                      <th scope="col" style={{ width: '10%' }}>Round</th>
                      <th scope="col" style={{ width: '12%' }}>Mode</th>
                      <th scope="col" style={{ width: '13%' }}>Time</th>
                      <th scope="col" style={{ width: '20%' }}>Result</th>
                      <th scope="col" style={{ width: '13%' }}>Your rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="[&>td]:border-b [&>td]:border-[#202227] [&>td]:px-3.5 [&>td]:py-3 [&>td]:text-sm last:[&>td]:border-b-0 [&>th]:border-b [&>th]:border-[#202227] [&>th]:px-3.5 last:[&>th]:border-b-0 hover:[&>*]:bg-[#131418]">
                        <td className="font-mono text-[13px] text-muted">{shortDate(r.startedAt)}</td>
                        <th scope="row" className="text-left font-medium">
                          <Link to={r.status === 'open' ? `/a/${r.id}` : `/a/${r.id}/review`} className="hover:text-accent">
                            {r.title}
                          </Link>
                        </th>
                        <td className="text-muted">
                          {ROUNDS[r.round].short}
                          {r.language ? ` · ${LANGUAGE_LABEL[r.language]}` : ''}
                        </td>
                        <td>
                          <ModeBadge mode={r.mode} />
                        </td>
                        <td className="font-mono text-[13px]">
                          {clock(r.usedMs)} <span className="text-muted">{r.autoSubmitted ? '· auto' : `/ ${r.minutes}`}</span>
                        </td>
                        <td className="text-fg-2">{result(r)}</td>
                        <td className={clsx(ratingColor(r.rating))}>{ratingLabel(r.rating)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <aside className="flex flex-[1_1_300px] flex-col gap-4">
              <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-[18px]">
                <h2 className="m-0 text-sm font-semibold">Checklist items you miss most</h2>
                <p className="m-0 text-xs leading-normal text-muted">Counted from your own ticks, across all reviewed attempts.</p>
                {(insights.data?.weakSpots ?? []).length === 0 ? (
                  <p className="m-0 text-sm text-faint">Review a few attempts to see patterns here.</p>
                ) : (
                  insights.data!.weakSpots.map((w) => (
                    <div key={w.text} className="flex justify-between gap-3 text-sm">
                      <span>{w.text}</span>
                      <span className={clsx('font-mono text-[13px] whitespace-nowrap', w.missed / w.seen >= 0.6 ? 'text-fail' : 'text-medium')}>
                        {w.missed} of {w.seen}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel p-[18px]">
                <h2 className="m-0 text-sm font-semibold">Interview mode</h2>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Mocks finished</span>
                  <span className="font-mono">{insights.data?.interviews.taken ?? 0}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Finished before time</span>
                  <span className="font-mono">{(insights.data?.interviews.taken ?? 0) - (insights.data?.interviews.autoSubmitted ?? 0)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted">Auto-submitted</span>
                  <span className="font-mono">{insights.data?.interviews.autoSubmitted ?? 0}</span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
