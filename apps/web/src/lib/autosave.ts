import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, saveAttempt, type SavePatch } from './api';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'locked';

const DELAY_MS = 1200;

function merge(a: SavePatch, b: SavePatch): SavePatch {
  const out: SavePatch = { ...a };
  if (b.board !== undefined) out.board = b.board;
  if (b.notes) out.notes = { ...a.notes, ...b.notes };
  if (b.files || b.deleteFiles) {
    const files = new Map((a.files ?? []).map((f) => [f.path, f.content]));
    const deletes = new Set(a.deleteFiles ?? []);
    for (const p of b.deleteFiles ?? []) {
      files.delete(p);
      deletes.add(p);
    }
    for (const f of b.files ?? []) {
      files.set(f.path, f.content);
      deletes.delete(f.path);
    }
    out.files = [...files].map(([path, content]) => ({ path, content }));
    out.deleteFiles = [...deletes];
  }
  return out;
}

/**
 * Collects changes and saves them a moment after the last one, when the tab is hidden, and on
 * demand (before finishing or running tests). A 409 means the attempt is locked or finished.
 */
export function useAutosave(attemptId: string, opts: { enabled: boolean; onLocked?: () => void }) {
  const [state, setState] = useState<SaveState>('saved');
  const pending = useRef<SavePatch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const enabled = useRef(opts.enabled);
  enabled.current = opts.enabled;
  const onLocked = useRef(opts.onLocked);
  onLocked.current = opts.onLocked;

  const flush = useCallback(
    async (keepalive = false): Promise<void> => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (inflight.current) await inflight.current;
      const patch = pending.current;
      if (!patch || !enabled.current) return;
      pending.current = null;
      setState('saving');
      inflight.current = (async () => {
        try {
          await saveAttempt(attemptId, patch, keepalive);
          setState(pending.current ? 'dirty' : 'saved');
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            setState('locked');
            onLocked.current?.();
          } else {
            // Put it back so the next attempt retries it.
            pending.current = merge(patch, pending.current ?? {});
            setState('error');
          }
        } finally {
          inflight.current = null;
        }
      })();
      await inflight.current;
      if (pending.current && state !== 'locked') void flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attemptId],
  );

  const queue = useCallback(
    (patch: SavePatch) => {
      if (!enabled.current) return;
      pending.current = merge(pending.current ?? {}, patch);
      setState('dirty');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush(true);
    };
    const onUnload = () => void flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onUnload);
      void flush(true);
    };
  }, [flush]);

  // Retry failed saves every few seconds.
  useEffect(() => {
    if (state !== 'error') return;
    const t = setTimeout(() => void flush(), 4000);
    return () => clearTimeout(t);
  }, [state, flush]);

  return { state, queue, flush };
}
