import clsx from 'clsx';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ROUND_IDS, ROUNDS, type ProblemSummary, type RoundId } from '@doodle/rounds';
import { Chip, DifficultyPill, PageMessage, Select, Spinner, TopNav } from '../components/ui';
import { useInsights, useProblems } from '../lib/api';
import { ratingColor, ratingLabel } from '../lib/format';

const STATUS = { any: 'Any', new: 'Not tried', tried: 'Tried', reviewed: 'Reviewed' } as const;
type Status = keyof typeof STATUS;

function matches(p: ProblemSummary, q: string): boolean {
  if (!q) return true;
  const hay = [p.title, ...p.aka, ...p.tags, p.summary, ...p.companies.map((c) => c.name)].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

export function Catalog() {
  const { data, isLoading, error } = useProblems();
  const insights = useInsights();
  const [params, setParams] = useSearchParams();
  // Filters live in state and are mirrored to the URL (so links and Back keep them).
  const [f, setF] = useState(() => ({
    round: (ROUND_IDS.includes(params.get('round') as RoundId) ? params.get('round') : 'hld') as RoundId,
    company: params.get('company') ?? '',
    q: params.get('q') ?? '',
    diff: params.get('diff') ?? '',
    status: (params.get('status') ?? 'any') as Status,
    topic: params.get('topic') ?? '',
  }));
  const { round, company, q, diff, status, topic } = f;
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v && !(k === 'status' && v === 'any') && !(k === 'round' && v === 'hld')) n.set(k, v);
    setParams(n, { replace: true });
  }, [f, setParams]);

  const set = (k: keyof typeof f, v: string) => setF((prev) => ({ ...prev, [k]: k === 'status' && !v ? 'any' : v }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const inRound = useMemo(() => (data ?? []).filter((p) => p.round === round), [data, round]);

  // Companies with problems in this round, FAANG first, then by how many problems they have.
  const companies = useMemo(() => {
    const m = new Map<string, { id: string; name: string; faang: boolean; count: number }>();
    for (const p of inRound)
      for (const c of p.companies) {
        const e = m.get(c.id) ?? { id: c.id, name: c.name, faang: c.faang, count: 0 };
        e.count++;
        m.set(c.id, e);
      }
    return [...m.values()].sort((a, b) => Number(b.faang) - Number(a.faang) || b.count - a.count || a.name.localeCompare(b.name));
  }, [inRound]);

  const topics = useMemo(() => [...new Set(inRound.flatMap((p) => p.tags))].sort(), [inRound]);

  const rows = inRound
    .filter((p) => !company || p.companies.some((c) => c.id === company))
    .filter((p) => !diff || p.difficulty === diff)
    .filter((p) => !topic || p.tags.includes(topic))
    .filter((p) => {
      const s = p.stats;
      if (status === 'new') return !s?.tries;
      if (status === 'tried') return !!s?.tries;
      if (status === 'reviewed') return !!s?.reviewed;
      return true;
    })
    .filter((p) => matches(p, q))
    .sort((a, b) => ['easy', 'medium', 'hard'].indexOf(a.difficulty) - ['easy', 'medium', 'hard'].indexOf(b.difficulty) || a.title.localeCompare(b.title));

  const practised = (r: RoundId) => {
    const all = (data ?? []).filter((p) => p.round === r);
    return `${all.filter((p) => p.stats?.tries).length}/${all.length}`;
  };

  return (
    <div className="min-h-full">
      <TopNav active="problems" />
      <main className="mx-auto flex max-w-[1320px] flex-col gap-6 p-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="m-0 text-[32px] font-semibold tracking-tight">Problems</h1>
            <p className="mt-1.5 mb-0 text-[15px] text-muted">Pick one, choose Practice or Interview, and start. Nothing to set up.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {ROUND_IDS.map((r) => (
              <div key={r} className="rounded-[10px] border border-line bg-panel px-3.5 py-2.5 text-[13px] text-muted">
                {ROUNDS[r].short} <span className="font-mono text-fg">{practised(r)}</span> practised
              </div>
            ))}
            <div className="rounded-[10px] border border-line bg-panel px-3.5 py-2.5 text-[13px] text-muted">
              Interview mocks <span className="font-mono text-fg">{insights.data?.interviews.taken ?? 0}</span>
            </div>
          </div>
        </div>

        <div role="tablist" aria-label="Round" className="flex flex-wrap items-center gap-1.5 border-b border-line-soft">
          {ROUND_IDS.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={round === r}
              onClick={() => setF((prev) => ({ ...prev, round: r, company: '', topic: '' }))}
              className={clsx(
                'flex items-baseline gap-2.5 border-b-2 px-3.5 pt-2.5 pb-3 text-[15px] font-medium',
                round === r ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg',
              )}
            >
              {ROUNDS[r].label}
              <span className="text-[13px] font-normal text-muted">{(data ?? []).filter((p) => p.round === r).length} problems</span>
            </button>
          ))}
          <div className="flex-1" />
          <label className="mb-2 flex h-10 w-80 max-w-full items-center gap-2 rounded-[10px] border border-line bg-panel px-3 focus-within:border-accent">
            <Search size={16} className="text-muted" aria-hidden />
            <span className="sr-only">Search problems</span>
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => set('q', e.target.value)}
              placeholder="Search problems, aliases, topics…"
              className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-faint"
            />
            <kbd className="rounded-[5px] border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted">⌘K</kbd>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="mr-1 text-[13px] text-muted">Company</span>
          {[{ id: '', name: 'All' }, ...companies.slice(0, 9)].map((c) => (
            <button
              key={c.id || 'all'}
              aria-pressed={company === c.id}
              onClick={() => set('company', c.id)}
              className={clsx(
                'h-[34px] rounded-full border px-3 text-[13px] font-medium',
                company === c.id ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-panel text-fg hover:bg-raised',
              )}
            >
              {c.name}
            </button>
          ))}
          <div className="flex-1" />
          {/* The dropdowns wrap as one group, never one stranded on its own line. */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Select label="Difficulty" value={diff} onChange={(v) => set('diff', v)} options={[['', 'Any'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]} />
            <Select label="Status" value={status === 'any' ? '' : status} onChange={(v) => set('status', v)} options={Object.entries(STATUS).map(([k, v]) => [k === 'any' ? '' : k, v])} />
            <Select label="Topic" value={topic} onChange={(v) => set('topic', v)} options={[['', 'Any'], ...topics.map((t) => [t, t] as [string, string])]} />
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center p-16 text-muted">
            <Spinner />
          </div>
        ) : error ? (
          <PageMessage title="Couldn't load problems">{(error as Error).message}</PageMessage>
        ) : (
          <div className="flex flex-wrap items-start gap-6">
            <div className="min-w-0 flex-[999_1_640px] overflow-x-auto">
              <table className="w-full min-w-[760px] border-separate border-spacing-0 overflow-clip rounded-xl border border-line">
                <thead>
                  <tr className="[&>th]:border-b [&>th]:border-line [&>th]:bg-panel [&>th]:px-4 [&>th]:py-2.5 [&>th]:text-left [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted">
                    <th scope="col" style={{ width: '34%' }}>Problem</th>
                    <th scope="col" style={{ width: '10%' }}>Difficulty</th>
                    <th scope="col" style={{ width: '9%' }}>Time</th>
                    <th scope="col" style={{ width: '27%' }}>Reported at</th>
                    <th scope="col" style={{ width: '12%' }}>Your best</th>
                    <th scope="col" style={{ width: '8%' }}>Tries</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.key} className="group [&>td]:border-b [&>td]:border-[#202227] [&>td]:px-4 [&>td]:py-3.5 [&>td]:align-middle last:[&>td]:border-b-0 hover:[&>td]:bg-[#131418]">
                      <td>
                        <Link to={`/p/${p.round}/${p.id}`} className="flex flex-col gap-0.5 hover:text-accent">
                          <span className="text-[15px] font-medium">{p.title}</span>
                          <span className="text-xs text-muted">
                            {p.round === 'lld' ? `${(p.stageCount ?? 1) - 1} follow-ups · ${p.languages?.map((l) => ({ java: 'Java', ts: 'TS', go: 'Go' })[l]).join(' · ')}` : p.aka.join(', ')}
                          </span>
                        </Link>
                      </td>
                      <td>
                        <DifficultyPill value={p.difficulty} />
                      </td>
                      <td className="font-mono text-[13px] text-muted">{p.minutes} min</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          {p.companies.slice(0, 5).map((c) => (
                            <Chip key={c.id}>{c.name}</Chip>
                          ))}
                          {p.companies.length > 5 && <span className="text-xs text-faint">+{p.companies.length - 5}</span>}
                        </div>
                      </td>
                      <td className={clsx('text-[13px]', ratingColor(p.stats?.bestRating))}>{ratingLabel(p.stats?.bestRating)}</td>
                      <td className="font-mono text-[13px] text-muted">{p.stats?.tries ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p className="px-1 py-6 text-sm text-muted">No problems match these filters.</p>}
            </div>

            <aside className="flex flex-[1_1_260px] flex-col gap-1 rounded-xl border border-line bg-panel p-[18px]">
              <h2 className="m-0 mb-1 text-sm font-semibold">By company</h2>
              <p className="m-0 mb-2.5 text-xs leading-normal text-muted">
                Reportedly asked, from candidate reports. Open a problem to see each source.
              </p>
              {companies.map((c) => (
                <button
                  key={c.id}
                  onClick={() => set('company', company === c.id ? '' : c.id)}
                  aria-pressed={company === c.id}
                  className={clsx('flex min-h-9 items-center justify-between rounded-lg px-2.5 text-left text-sm', company === c.id ? 'bg-accent-soft' : 'hover:bg-raised')}
                >
                  <span>
                    {c.name} {c.faang && <span className="text-[11px] text-muted">FAANG</span>}
                  </span>
                  <span className="font-mono text-xs text-muted">{c.count}</span>
                </button>
              ))}
              {companies.length === 0 && <p className="m-0 text-sm text-faint">No company tags yet.</p>}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
