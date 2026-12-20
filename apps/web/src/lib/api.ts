import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AttemptView,
  HistoryRow,
  Language,
  Mode,
  ProblemDetail,
  ProblemSummary,
  ReviewView,
  RunResult,
  TimerState,
} from '@doodle/rounds';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (!res.ok) {
    let msg = res.statusText;
    let code: string | undefined;
    try {
      const b = (await res.json()) as { error?: string; code?: string };
      msg = b.error ?? msg;
      code = b.code;
    } catch {
      /* not JSON */
    }
    if (res.status === 401 && code === 'auth' && !location.pathname.startsWith('/login')) {
      location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    }
    throw new ApiError(res.status, msg, code);
  }
  return (await res.json()) as T;
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: string | null; authMode: string }>('/me') });

export const useProblems = () => useQuery({ queryKey: ['problems'], queryFn: () => api<ProblemSummary[]>('/problems') });

export const useProblem = (round: string, id: string) =>
  useQuery({
    queryKey: ['problem', round, id],
    queryFn: () => api<{ problem: ProblemDetail; attempts: HistoryRow[] }>(`/problems/${round}/${id}`),
  });

export const useAttempt = (id: string) =>
  useQuery({ queryKey: ['attempt', id], queryFn: () => api<AttemptView>(`/attempts/${id}`), refetchOnWindowFocus: false, staleTime: Infinity });

export type ReviewData = ReviewView & { hiddenState: 'none' | 'pending' | 'done' | 'error' };

export const useReview = (id: string) =>
  useQuery({
    queryKey: ['review', id],
    queryFn: () => api<ReviewData>(`/attempts/${id}/review`),
    refetchInterval: (q) => (q.state.data?.hiddenState === 'pending' ? 1500 : false),
  });

export const useHistory = () => useQuery({ queryKey: ['history'], queryFn: () => api<HistoryRow[]>('/history') });

export const useInsights = () =>
  useQuery({
    queryKey: ['insights'],
    queryFn: () =>
      api<{ weakSpots: { text: string; missed: number; seen: number }[]; interviews: { taken: number; autoSubmitted: number } }>('/insights'),
  });

export function useStartAttempt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { problemKey: string; mode: Mode; language?: Language | null }) =>
      api<{ id: string }>('/attempts', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['problems'] }),
  });
}

export const timerAction = (id: string, action: 'start' | 'pause' | 'reset') =>
  api<TimerState>(`/attempts/${id}/timer`, { method: 'POST', json: { action } });

export const finishAttempt = (id: string) => api<AttemptView>(`/attempts/${id}/finish`, { method: 'POST' });
export const reopenAttempt = (id: string) => api<AttemptView>(`/attempts/${id}/reopen`, { method: 'POST' });
export const runTests = (id: string) =>
  api<{ run: RunResult; unlocked: boolean; attempt: AttemptView }>(`/attempts/${id}/run`, { method: 'POST' });

export interface SavePatch {
  board?: string;
  notes?: Record<string, string>;
  files?: { path: string; content: string }[];
  deleteFiles?: string[];
}

export const saveAttempt = (id: string, patch: SavePatch, keepalive = false) =>
  api<{ savedAt: string }>(`/attempts/${id}`, { method: 'PUT', json: patch, keepalive });
