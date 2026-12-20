import clsx from 'clsx';
import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LANGUAGE_LABEL, ROUNDS, type Language, type Mode, type RoundId } from '@doodle/rounds';
import { DifficultyPill, PageMessage, SectionTitle, Spinner, TopNav } from '../components/ui';
import { useProblem, useStartAttempt } from '../lib/api';
import { clock, ratingColor, ratingLabel, shortDate } from '../lib/format';

const LANG_KEY = 'doodle.language';

export function Start() {
  const { round, id } = useParams() as { round: RoundId; id: string };
  const { data, isLoading, error } = useProblem(round, id);
  const [mode, setMode] = useState<Mode>('practice');
  const [lang, setLang] = useState<Language>(() => (localStorage.getItem(LANG_KEY) as Language) || 'java');
  const start = useStartAttempt();
  const navigate = useNavigate();

  if (isLoading)
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner />
      </div>
    );
  if (error || !data) return <PageMessage title="Problem not found">{(error as Error)?.message}</PageMessage>;
  const p = data.problem;
  const langs = p.languages ?? [];
  const language = langs.includes(lang) ? lang : langs[0];
  const open = data.attempts.find((a) => a.status === 'open');

  const go = async () => {
    if (language) localStorage.setItem(LANG_KEY, language);
    const res = await start.mutateAsync({ problemKey: p.key, mode, language: p.round === 'lld' ? language : null });
    navigate(`/a/${res.id}`);
  };

  const modes: { id: Mode; name: string; time: string; desc: string }[] = [
    { id: 'practice', name: 'Practice', time: `Suggested ${p.minutes} min`, desc: 'Start, pause or reset the timer whenever you like. No lock: finish when you are ready.' },
    { id: 'interview', name: 'Interview', time: `${p.minutes}:00 countdown`, desc: 'The timer starts at once and cannot pause. At 0:00 your work submits itself and locks.' },
  ];

  return (
    <div className="min-h-full">
      <TopNav active="problems" />
      <main className="mx-auto flex max-w-[1180px] flex-wrap items-start gap-10 px-8 py-10">
        <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
          <Link to={`/?round=${p.round}`} className="text-sm text-muted hover:text-fg">
            ← All problems
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-line px-2 py-0.5 text-xs font-medium text-muted">{ROUNDS[p.round].label}</span>
            <DifficultyPill value={p.difficulty} />
            <span className="text-xs text-muted">{p.tags.join(' · ')}</span>
          </div>
          <div>
            <h1 className="m-0 text-4xl font-semibold tracking-tight">{p.title}</h1>
            {p.aka.length > 0 && <p className="mt-2 mb-0 text-[15px] text-muted">Also known as {p.aka.join(', ')}</p>}
          </div>
          <p className="m-0 max-w-[640px] text-base leading-relaxed text-fg-2">{p.summary}</p>

          <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel px-5 py-[18px]">
            <SectionTitle>What you'll be asked</SectionTitle>
            {p.asks.map((a) => (
              <div key={a} className="flex gap-2.5 text-sm leading-normal">
                <span className="text-accent">•</span>
                <span>{a}</span>
              </div>
            ))}
            <p className="mt-1 mb-0 text-xs text-faint">The full brief opens in the workspace. The checklist and reference stay hidden until you finish.</p>
          </div>

          <div className="flex flex-col gap-2.5">
            <SectionTitle>Reportedly asked at</SectionTitle>
            {p.companies.length === 0 ? (
              <p className="m-0 text-sm text-faint">No reports collected yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {p.companies.map((c) => (
                  <a
                    key={c.id}
                    href={c.source.url}
                    target="_blank"
                    rel="noreferrer"
                    title={`“${c.reportedAs}” — ${c.source.title}`}
                    className="flex items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 py-1 text-[13px] hover:border-accent"
                  >
                    {c.name}
                    <ArrowUpRight size={12} className="text-muted" aria-hidden />
                  </a>
                ))}
              </div>
            )}
          </div>

          {data.attempts.length > 0 && (
            <div className="flex flex-col gap-2">
              <SectionTitle>Your attempts</SectionTitle>
              {data.attempts.map((a) => (
                <Link
                  key={a.id}
                  to={a.status === 'open' ? `/a/${a.id}` : `/a/${a.id}/review`}
                  className="flex flex-wrap items-center gap-4 rounded-[10px] border border-[#202227] px-3.5 py-2.5 text-sm hover:border-line"
                >
                  <span className="w-[70px] font-mono text-xs text-muted">{shortDate(a.startedAt)}</span>
                  <span className="w-[84px] capitalize">{a.mode}</span>
                  <span className="w-[110px] font-mono text-[13px] text-muted">
                    {clock(a.usedMs)}
                    {a.autoSubmitted ? ' · auto' : ''}
                  </span>
                  <span className="flex-1 text-muted">
                    {a.status === 'open'
                      ? 'In progress'
                      : a.tests
                        ? `Tests ${a.tests.passed}/${a.tests.total}`
                        : a.checklist
                          ? `Checklist ${a.checklist.done}/${a.checklist.total}`
                          : 'Not reviewed'}
                  </span>
                  <span className={ratingColor(a.rating)}>{ratingLabel(a.rating)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <aside className="flex flex-[1_1_380px] flex-col gap-[18px] rounded-2xl border border-line bg-panel p-6">
          <h2 className="m-0 text-lg font-semibold">Start an attempt</h2>
          <div role="radiogroup" aria-label="Mode" className="flex flex-col gap-2.5">
            {modes.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={mode === m.id}
                onClick={() => setMode(m.id)}
                className={clsx(
                  'flex flex-col gap-1.5 rounded-xl border-[1.5px] px-4 py-3.5 text-left',
                  mode === m.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-raised',
                )}
              >
                <span className="flex w-full items-center justify-between">
                  <span className="text-[15px] font-semibold">{m.name}</span>
                  <span className={clsx('font-mono text-[13px]', m.id === 'interview' ? 'text-interview' : 'text-muted')}>{m.time}</span>
                </span>
                <span className="text-[13px] leading-normal text-muted">{m.desc}</span>
              </button>
            ))}
          </div>

          {p.round === 'lld' && (
            <div className="flex flex-col gap-2">
              <span className="text-[13px] text-muted">Language</span>
              <div role="radiogroup" aria-label="Language" className="grid grid-cols-3 gap-1.5">
                {(['java', 'ts', 'go'] as Language[]).map((l) => (
                  <button
                    key={l}
                    role="radio"
                    aria-checked={language === l}
                    disabled={!langs.includes(l)}
                    onClick={() => setLang(l)}
                    className={clsx(
                      'h-10 rounded-[9px] border-[1.5px] text-sm font-medium disabled:opacity-40',
                      language === l ? 'border-accent bg-accent-soft' : 'border-line hover:bg-raised',
                    )}
                  >
                    {LANGUAGE_LABEL[l]}
                  </button>
                ))}
              </div>
              <span className="text-xs leading-normal text-faint">
                You get an interface to implement and public tests for each stage. Follow-ups unlock as you pass.
              </span>
            </div>
          )}

          {open && (
            <Link to={`/a/${open.id}`} className="rounded-[10px] border border-line px-3.5 py-2.5 text-[13px] text-muted hover:text-fg">
              You have an attempt in progress ({open.mode}, started {shortDate(open.startedAt)}). <span className="text-accent">Continue it →</span>
            </Link>
          )}

          <button
            onClick={go}
            disabled={start.isPending}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-accent text-[15px] font-semibold text-accent-ink hover:bg-[#f5c35f] disabled:opacity-60"
          >
            {start.isPending && <Spinner />}
            {mode === 'interview' ? `Start interview · ${p.minutes}:00` : 'Start practice'}
          </button>
          {start.error && <p className="m-0 text-sm text-fail">{(start.error as Error).message}</p>}
          <p className="m-0 text-center text-xs leading-normal text-faint">
            {mode === 'interview' ? 'The clock is kept on the server, so closing the tab does not stop it.' : 'Your work autosaves as you go. Come back to it any time.'}
          </p>
        </aside>
      </main>
    </div>
  );
}
