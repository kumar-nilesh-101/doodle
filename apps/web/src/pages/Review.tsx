import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Lock } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { RATINGS, ROUNDS, type CodeFile } from '@doodle/rounds';
import { Button, Logo, Markdown, ModeBadge, PageMessage, Spinner } from '../components/ui';
import { api, reopenAttempt, useReview, type ReviewData } from '../lib/api';
import { clock, ratingLabel, shortDate } from '../lib/format';
import { ROUND_UI } from '../rounds/registry';
import { CodeView } from '../rounds/lld/CodeView';

const Whiteboard = lazy(() => import('../rounds/Whiteboard'));

export default function Review() {
  const { id } = useParams() as { id: string };
  const { data, isLoading, error } = useReview(id);
  const navigate = useNavigate();
  if (isLoading)
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner />
      </div>
    );
  if (error) {
    if ((error as { code?: string }).code === 'open') {
      navigate(`/a/${id}`, { replace: true });
      return null;
    }
    return <PageMessage title="Review not available">{(error as Error).message}</PageMessage>;
  }
  return <ReviewPage data={data!} />;
}

function usedMs(d: ReviewData): number {
  const a = d.attempt;
  if (a.mode === 'interview') return Math.min(Date.parse(a.finishedAt ?? a.serverNow), Date.parse(a.deadline!)) - Date.parse(a.startedAt);
  return a.timer.elapsedMs;
}

function ReviewPage({ data }: { data: ReviewData }) {
  const a = data.attempt;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'check' | 'ref'>('check');
  const [checked, setChecked] = useState<Record<string, boolean>>(data.review.checked);
  const [rating, setRating] = useState<number | null>(data.review.rating);
  const [notes, setNotes] = useState(data.review.notes);
  const [showRefBoard, setShowRefBoard] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveReview = (patch: Record<string, unknown>) =>
    api(`/attempts/${a.id}/review`, { method: 'PUT', json: patch }).then(() => {
      qc.invalidateQueries({ queryKey: ['history'] });
      qc.invalidateQueries({ queryKey: ['problems'] });
      qc.invalidateQueries({ queryKey: ['insights'] });
    });

  useEffect(() => () => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
  }, []);

  const total = data.checklist.groups.reduce((n, g) => n + g.items.length, 0);
  const done = Object.values(checked).filter(Boolean).length;
  const UI = ROUND_UI[a.round];
  const used = usedMs(data);

  const ended = a.autoSubmitted
    ? `Auto-submitted at ${clock(used)} · ${shortDate(a.startedAt)}`
    : `Finished after ${clock(used)} · ${shortDate(a.startedAt)}`;

  const stats = useMemo(() => {
    const s: { k: string; v: string; tone?: string }[] = [{ k: 'Time used', v: `${clock(used)} / ${a.problem.minutes}:00`, tone: used > a.problem.minutes * 60_000 ? 'text-fail' : '' }];
    if (a.round === 'hld') {
      let items = 0;
      try {
        items = ((JSON.parse(a.board ?? '{}') as { elements?: { isDeleted?: boolean }[] }).elements ?? []).filter((e) => !e.isDeleted).length;
      } catch {
        /* empty board */
      }
      s.push({ k: 'Notes sections', v: `${Object.values(a.notes).filter((t) => t.trim()).length}/7` }, { k: 'Board items', v: String(items) });
    } else {
      const reached = (a.stages ?? []).filter((st) => st.unlocked).length;
      s.push({ k: 'Stages reached', v: `${reached}/${a.stages?.length ?? 0}` });
      const hidden = data.hiddenRun?.tests ?? [];
      s.push({
        k: 'All tests at finish',
        v: data.hiddenState === 'pending' ? 'running…' : hidden.length ? `${hidden.filter((t) => t.status === 'passed').length}/${hidden.length}` : '—',
        tone: hidden.length && hidden.every((t) => t.status === 'passed') ? 'text-pass' : hidden.length ? 'text-medium' : '',
      });
    }
    s.push({ k: 'Previous best', v: ratingLabel(data.previousBest), tone: data.previousBest == null ? 'text-faint' : 'text-medium' });
    return s;
  }, [a, data, used]);

  return (
    <div className="min-h-full">
      <header className="flex flex-wrap items-center gap-4 border-b border-line-soft px-6 py-3">
        <Link to="/" aria-label="All problems">
          <Logo size={24} />
        </Link>
        <span className="text-[13px] text-muted">Review</span>
        <Link to={`/p/${a.round}/${a.problem.id}`} className="text-base font-semibold hover:text-accent">
          {a.problem.title}
        </Link>
        <span className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-muted">{ROUNDS[a.round].short}</span>
        <ModeBadge mode={a.mode} />
        <span className="flex items-center gap-1.5 text-[13px] text-muted">
          {a.locked && <Lock size={13} aria-hidden />}
          {ended}
        </span>
        <div className="flex-1" />
        {a.mode === 'practice' && (
          <Button
            variant="ghost"
            onClick={async () => {
              await reopenAttempt(a.id);
              await qc.invalidateQueries({ queryKey: ['attempt', a.id] });
              navigate(`/a/${a.id}`);
            }}
          >
            Reopen
          </Button>
        )}
        <Link to={`/p/${a.round}/${a.problem.id}`} className="flex h-9 items-center rounded-[9px] border border-line px-3.5 text-sm hover:bg-raised">
          Try again
        </Link>
      </header>

      {a.autoSubmitted && (
        <div className="flex items-center gap-2.5 border-b border-[#4a2522] bg-[#1d1414] px-6 py-2.5 text-sm text-[#ffb3a8]" role="status">
          <Lock size={14} aria-hidden /> Time ran out: your last save was submitted automatically and the attempt is locked.
        </div>
      )}

      <main className="mx-auto flex max-w-[1400px] flex-wrap items-start gap-6 p-6">
        <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            {stats.map((s) => (
              <div key={s.k} className="flex flex-[1_1_140px] flex-col gap-1 rounded-xl border border-line bg-panel px-4 py-3.5">
                <span className="text-xs text-muted">{s.k}</span>
                <span className={clsx('font-mono text-xl font-medium', s.tone)}>{s.v}</span>
              </div>
            ))}
          </div>

          <UI.AttemptView data={data} />

          <div className="flex flex-col gap-3.5 rounded-xl border border-line bg-panel p-[18px]">
            <h2 className="m-0 text-[15px] font-semibold">How did it go?</h2>
            <div role="radiogroup" aria-label="Self rating" className="grid grid-cols-4 gap-2">
              {RATINGS.map((r, i) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={rating === i}
                  onClick={() => {
                    const next = rating === i ? null : i;
                    setRating(next);
                    void saveReview({ rating: next });
                  }}
                  className={clsx('min-h-11 rounded-[10px] border-[1.5px] text-sm font-medium', rating === i ? 'border-accent bg-accent-soft' : 'border-line hover:bg-raised')}
                >
                  {r}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1.5 text-[13px] text-muted">
              Your notes for next time
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  if (noteTimer.current) clearTimeout(noteTimer.current);
                  const v = e.target.value;
                  noteTimer.current = setTimeout(() => void saveReview({ notes: v }), 800);
                }}
                placeholder="What to do differently next time…"
                className="resize-y rounded-[10px] border border-line bg-bg px-3 py-2.5 text-sm text-fg outline-none focus:border-accent"
              />
            </label>
          </div>
        </section>

        <aside className="flex min-w-0 flex-[1_1_440px] flex-col rounded-xl border border-line bg-panel">
          <div role="tablist" className="flex border-b border-line px-2">
            {(
              [
                ['check', 'Checklist'],
                ['ref', 'Reference'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={clsx('border-b-2 px-3 pt-3.5 pb-3 text-sm font-medium', tab === k ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg')}
              >
                {label}
              </button>
            ))}
            <div className="flex-1" />
            <span className="self-center pr-2.5 font-mono text-[13px] text-accent">
              {done}/{total} covered
            </span>
          </div>
          {tab === 'check' ? (
            <div className="flex flex-col px-[18px] pt-2 pb-[18px]">
              <p className="mt-2 mb-0 text-xs text-faint">Tick what your answer covered. Be honest — this is only for you.</p>
              {data.checklist.groups.map((g) => (
                <div key={g.name} className="flex flex-col gap-0.5 pt-3">
                  <h3 className="m-0 mb-1 text-xs font-semibold uppercase tracking-[0.04em] text-muted">{g.name}</h3>
                  {g.items.map((it) => (
                    <label key={it.id} className="flex cursor-pointer items-start gap-3 rounded-lg px-1.5 py-2 hover:bg-raised">
                      <input
                        type="checkbox"
                        checked={!!checked[it.id]}
                        onChange={(e) => {
                          const next = { ...checked, [it.id]: e.target.checked };
                          setChecked(next);
                          void saveReview({ checked: next });
                        }}
                        className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-accent"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm text-fg">{it.text}</span>
                        <span className="text-xs leading-snug text-muted">{it.why}</span>
                      </span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-3 p-[18px] text-sm text-fg-2">
              <p className="m-0 text-xs text-faint">One good answer, not the only one.</p>
              <Markdown text={data.reference.notes} />
              {data.reference.board && (
                <Button variant="secondary" className="h-10" onClick={() => setShowRefBoard(true)}>
                  Open the reference board
                </Button>
              )}
              {data.reference.files.length > 0 && <ReferenceCode files={data.reference.files} />}
            </div>
          )}
        </aside>
      </main>

      {showRefBoard && data.reference.board && (
        <div className="fixed inset-0 z-50 flex flex-col bg-bg" role="dialog" aria-label="Reference board">
          <div className="flex items-center justify-between border-b border-line-soft px-4 py-2.5">
            <span className="text-sm font-semibold">Reference board · {a.problem.title}</span>
            <Button variant="secondary" onClick={() => setShowRefBoard(false)}>
              Close
            </Button>
          </div>
          <div className="relative flex-1">
            <Suspense fallback={<Spinner />}>
              <Whiteboard initial={data.reference.board} readOnly />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}

function ReferenceCode({ files }: { files: CodeFile[] }) {
  const [sel, setSel] = useState(files[0].path);
  const f = files.find((x) => x.path === sel) ?? files[0];
  return (
    <div className="overflow-hidden rounded-[10px] border border-line">
      <div className="flex overflow-x-auto border-b border-line-soft bg-bg">
        {files.map((x) => (
          <button
            key={x.path}
            onClick={() => setSel(x.path)}
            className={clsx('h-9 border-r border-line-soft px-3 font-mono text-xs whitespace-nowrap', x.path === sel ? 'bg-sunken text-fg' : 'text-muted hover:text-fg')}
          >
            {x.path}
          </button>
        ))}
      </div>
      <CodeView path={f.path} content={f.content} maxHeight={520} />
    </div>
  );
}
