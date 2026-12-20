import { RATINGS } from '@doodle/rounds';

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ratingLabel(r: number | null | undefined): string {
  return r == null ? '—' : RATINGS[r];
}

export const RATING_COLOR = ['text-fail', 'text-medium', 'text-lean', 'text-pass'];

export function ratingColor(r: number | null | undefined): string {
  return r == null ? 'text-faint' : RATING_COLOR[r];
}
