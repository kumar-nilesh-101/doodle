import clsx from 'clsx';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { HLD_STEPS } from '@doodle/rounds';
import { Markdown, SectionTitle, Spinner } from '../../components/ui';
import type { WorkspaceProps } from '../../pages/Workspace';
import { WorkspaceShell } from '../Shell';

const Whiteboard = lazy(() => import('../Whiteboard'));
const BRIEF_KEY = 'doodle.briefOpen';

export function BriefPanel({ title, brief, onHide }: { title?: string; brief: string; onHide?: () => void }) {
  return (
    <aside className="flex w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-line-soft px-[18px] pt-[18px] pb-6 text-[13px] text-fg-2">
      <div className="flex items-center justify-between">
        <SectionTitle>{title ?? 'Brief'}</SectionTitle>
        {onHide && (
          <button onClick={onHide} aria-label="Hide brief" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg">
            <ChevronsLeft size={16} />
          </button>
        )}
      </div>
      <Markdown text={brief} />
    </aside>
  );
}

export function CollapsedBrief({ onShow }: { onShow: () => void }) {
  return (
    <button
      onClick={onShow}
      className="flex w-10 shrink-0 flex-col items-center gap-2 border-r border-line-soft pt-4 text-xs tracking-widest text-muted hover:text-fg"
      aria-label="Show brief"
    >
      <ChevronsRight size={16} />
      <span style={{ writingMode: 'vertical-rl' }}>BRIEF</span>
    </button>
  );
}

function AutoTextarea({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(96, el.scrollHeight + 2)}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      spellCheck={false}
      className="font-code w-full resize-none rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[12.5px] leading-[1.7] text-fg-2 outline-none placeholder:text-ghost focus:border-accent"
    />
  );
}

export function HldWorkspace({ attempt, save, finish, finishing, expire }: WorkspaceProps) {
  const [briefOpen, setBriefOpen] = useState(() => localStorage.getItem(BRIEF_KEY) !== '0');
  const [notes, setNotes] = useState<Record<string, string>>(attempt.notes);
  // Open every section you've written in, plus the next empty one.
  const [open, setOpen] = useState<Set<string>>(() => {
    const filled = HLD_STEPS.filter((s) => attempt.notes[s.id]?.trim()).map((s) => s.id);
    const next = HLD_STEPS.find((s) => !attempt.notes[s.id]?.trim())?.id;
    return new Set(next ? [...filled, next] : filled);
  });

  const toggleBrief = (v: boolean) => {
    setBriefOpen(v);
    localStorage.setItem(BRIEF_KEY, v ? '1' : '0');
  };
  const toggle = (id: string) =>
    setOpen((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <WorkspaceShell attempt={attempt} saveState={save.state} onFinish={finish} finishing={finishing} onExpire={expire}>
      {briefOpen ? <BriefPanel brief={attempt.problem.brief} onHide={() => toggleBrief(false)} /> : <CollapsedBrief onShow={() => toggleBrief(true)} />}

      <section aria-label="Whiteboard" className="relative min-w-0 flex-1 bg-board">
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center text-muted">
              <Spinner />
            </div>
          }
        >
          <Whiteboard initial={attempt.board} onChange={(json) => save.queue({ board: json })} />
        </Suspense>
      </section>

      <aside className="flex w-[360px] shrink-0 flex-col overflow-y-auto border-l border-line-soft">
        <div className="flex items-baseline justify-between px-[18px] pt-4 pb-2">
          <SectionTitle>Notes</SectionTitle>
          <span className="text-xs text-faint">Plain text or markdown</span>
        </div>
        {HLD_STEPS.map((s, i) => {
          const text = notes[s.id] ?? '';
          const lines = text.trim() ? text.trim().split('\n').length : 0;
          const isOpen = open.has(s.id);
          return (
            <div key={s.id} className="border-t border-[#1c1d22]">
              <button
                onClick={() => toggle(s.id)}
                aria-expanded={isOpen}
                className="flex min-h-11 w-full items-center gap-2.5 px-[18px] text-left text-sm hover:bg-[#131418]"
              >
                <span className="w-4 font-mono text-xs text-faint">{i + 1}</span>
                <span className={clsx('flex-1', isOpen && 'font-semibold')}>{s.label}</span>
                <span className={clsx('text-xs', lines ? 'text-muted' : 'text-ghost')}>{lines ? `${lines} line${lines > 1 ? 's' : ''}` : 'empty'}</span>
              </button>
              {isOpen && (
                <div className="px-3.5 pb-3.5">
                  <AutoTextarea
                    label={s.label}
                    value={text}
                    placeholder={PLACEHOLDER[s.id]}
                    onChange={(v) => {
                      setNotes((n) => ({ ...n, [s.id]: v }));
                      save.queue({ notes: { [s.id]: v } });
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </aside>
    </WorkspaceShell>
  );
}

const PLACEHOLDER: Record<string, string> = {
  requirements: 'Functional and non-functional requirements, what is out of scope…',
  estimates: 'QPS, storage, bandwidth, memory…',
  api: 'POST /things → …',
  'data-model': 'Entities, keys, which store and why…',
  design: 'The flow through your board, component by component…',
  'deep-dives': 'Bottlenecks, hot spots, failure cases…',
  'trade-offs': 'What you chose and what you gave up…',
};
