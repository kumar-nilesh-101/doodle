import clsx from 'clsx';
import { marked } from 'marked';
import { ChevronDown } from 'lucide-react';
import { useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Difficulty, Mode } from '@doodle/rounds';

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <path d="M4 17c3-8 6-11 8-7s-2 9 2 9 6-10 8-13" stroke="#f0b341" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TopNav({ active }: { active?: 'problems' | 'history' }) {
  return (
    <header className="flex flex-wrap items-center gap-7 border-b border-line-soft px-8 py-3.5">
      <Link to="/" className="flex items-center gap-2.5 text-lg font-bold">
        <Logo />
        doodle
      </Link>
      <nav className="flex gap-1">
        <Link to="/" className={clsx('rounded-lg px-3 py-2 text-sm', active === 'problems' ? 'bg-raised' : 'text-muted hover:text-fg')}>
          Problems
        </Link>
        <Link to="/history" className={clsx('rounded-lg px-3 py-2 text-sm', active === 'history' ? 'bg-raised' : 'text-muted hover:text-fg')}>
          History
        </Link>
      </nav>
    </header>
  );
}

const DIFF: Record<Difficulty, string> = {
  easy: 'text-easy bg-easy-bg',
  medium: 'text-medium bg-medium-bg',
  hard: 'text-hard bg-hard-bg',
};

export function DifficultyPill({ value }: { value: Difficulty }) {
  return <span className={clsx('rounded-md px-2 py-0.5 text-xs font-medium capitalize', DIFF[value])}>{value}</span>;
}

export function ModeBadge({ mode }: { mode: Mode }) {
  return (
    <span
      className={clsx(
        'rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide',
        mode === 'practice' ? 'bg-practice-bg text-practice' : 'bg-interview-bg text-interview',
      )}
    >
      {mode.toUpperCase()}
    </span>
  );
}

export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx('rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs text-fg-2', className)}>{children}</span>;
}

export function Button({
  variant = 'secondary',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' }) {
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex h-9 items-center justify-center gap-2 rounded-[9px] px-3.5 text-sm font-medium transition-colors disabled:opacity-50',
        variant === 'primary' && 'bg-accent font-semibold text-accent-ink hover:bg-[#f5c35f]',
        variant === 'secondary' && 'border border-line bg-raised text-fg hover:bg-hover',
        variant === 'ghost' && 'text-muted hover:bg-raised hover:text-fg',
        className,
      )}
    />
  );
}

export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={clsx('m-0 text-[13px] font-semibold uppercase tracking-[0.04em] text-muted', className)}>{children}</h2>;
}

/** Renders problem markdown. Content comes from the repo, so it is trusted. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }), [text]);
  return <div className={clsx('md', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={clsx('animate-spin motion-reduce:animate-none', className)} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function PageMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-2 p-8 text-center">
      <h1 className="m-0 text-xl font-semibold">{title}</h1>
      {children && <div className="text-sm text-muted">{children}</div>}
    </div>
  );
}

export function SaveIndicator({ state }: { state: 'saved' | 'dirty' | 'saving' | 'error' | 'locked' }) {
  const label = { saved: 'Saved', dirty: 'Unsaved', saving: 'Saving…', error: 'Offline, retrying', locked: 'Locked' }[state];
  const dot = { saved: 'bg-pass', dirty: 'bg-faint', saving: 'bg-accent', error: 'bg-fail', locked: 'bg-fail' }[state];
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
      <span className={clsx('h-[7px] w-[7px] rounded-full', dot)} />
      {label}
    </span>
  );
}

/** A labelled dropdown: native select (keyboard, mobile pickers) with our own chevron. */
export function Select({
  label,
  value,
  onChange,
  options,
  size = 'md',
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  options: [value: string, label: string][];
  size?: 'sm' | 'md';
}) {
  return (
    <label
      className={clsx(
        'relative flex items-center gap-1.5 rounded-lg border border-line bg-panel text-muted focus-within:border-accent',
        size === 'sm' ? 'h-7 pl-2 text-xs' : 'h-[34px] pl-3 text-[13px]',
      )}
    >
      {label && <span>{label}:</span>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={clsx('h-full cursor-pointer appearance-none bg-transparent text-fg outline-none', size === 'sm' ? 'pr-7' : 'pr-9')}
      >
        {options.map(([v, l]) => (
          <option key={v || '_'} value={v} className="bg-panel">
            {l}
          </option>
        ))}
      </select>
      <ChevronDown size={size === 'sm' ? 13 : 15} aria-hidden className={clsx('pointer-events-none absolute text-muted', size === 'sm' ? 'right-2' : 'right-3')} />
    </label>
  );
}
