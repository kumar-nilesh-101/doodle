/**
 * The web side of a round: its workspace and what the review shows of your attempt. A new
 * round adds an entry here (and its definition in @doodle/rounds).
 */
import type { ComponentType } from 'react';
import type { RoundId } from '@doodle/rounds';
import type { WorkspaceProps } from '../pages/Workspace';
import type { ReviewData } from '../lib/api';
import { HldWorkspace } from './hld/HldWorkspace';
import { HldAttemptView } from './hld/HldReview';
import { LldWorkspace } from './lld/LldWorkspace';
import { LldAttemptView } from './lld/LldReview';

export interface RoundUI {
  Workspace: ComponentType<WorkspaceProps>;
  /** Your attempt, read-only, on the review page. */
  AttemptView: ComponentType<{ data: ReviewData }>;
}

export const ROUND_UI: Record<RoundId, RoundUI> = {
  hld: { Workspace: HldWorkspace, AttemptView: HldAttemptView },
  lld: { Workspace: LldWorkspace, AttemptView: LldAttemptView },
};
