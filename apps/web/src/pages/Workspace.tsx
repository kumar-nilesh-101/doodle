import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import type { AttemptView } from '@doodle/rounds';
import { PageMessage, Spinner } from '../components/ui';
import { finishAttempt, useAttempt } from '../lib/api';
import { useAutosave, type SaveState } from '../lib/autosave';
import { ConfirmFinish } from '../rounds/Shell';
import { ROUND_UI } from '../rounds/registry';
import type { SavePatch } from '../lib/api';

export interface WorkspaceProps {
  attempt: AttemptView;
  save: { state: SaveState; queue: (p: SavePatch) => void; flush: () => Promise<void> };
  finish: () => void;
  finishing: boolean;
  expire: () => void;
}

export default function Workspace() {
  const { id } = useParams() as { id: string };
  const { data: attempt, isLoading, error } = useAttempt(id);
  if (isLoading)
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner />
      </div>
    );
  if (error || !attempt) return <PageMessage title="Attempt not found">{(error as Error)?.message}</PageMessage>;
  if (attempt.status === 'finished') return <Navigate to={`/a/${id}/review`} replace />;
  return <OpenWorkspace attempt={attempt} />;
}

function OpenWorkspace({ attempt }: { attempt: AttemptView }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const toReview = useCallback(
    async () => {
      navigate(`/a/${attempt.id}/review`, { replace: true });
      qc.removeQueries({ queryKey: ['attempt', attempt.id] });
      qc.invalidateQueries({ queryKey: ['review', attempt.id] });
      qc.invalidateQueries({ queryKey: ['problems'] });
      qc.invalidateQueries({ queryKey: ['history'] });
    },
    [attempt.id, navigate, qc],
  );

  const save = useAutosave(attempt.id, { enabled: true, onLocked: () => void toReview() });

  const doFinish = useCallback(
    async () => {
      setFinishing(true);
      try {
        await save.flush();
        await finishAttempt(attempt.id);
      } catch {
        // Already finished by the server (the sweep, or another tab): the review shows what was saved.
      } finally {
        setFinishing(false);
      }
      await toReview();
    },
    [attempt.id, save, toReview],
  );

  const UI = ROUND_UI[attempt.round];
  return (
    <>
      <UI.Workspace
        attempt={attempt}
        save={save}
        finish={() => setConfirming(true)}
        finishing={finishing}
        expire={() => void doFinish()}
      />
      {confirming && (
        <ConfirmFinish
          attempt={attempt}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void doFinish();
          }}
        />
      )}
    </>
  );
}
