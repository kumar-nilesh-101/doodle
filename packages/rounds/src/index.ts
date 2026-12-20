/**
 * Rounds are the interview round types (HLD, LLD, …). Each one says which panes its workspace
 * shows, what its problems hold on disk, and what its review shows. To add a round: add its id
 * here, a schema for its extra problem files, and its panes in the web app's round registry.
 */
import { z } from 'zod';

export const ROUND_IDS = ['hld', 'lld'] as const;
export type RoundId = (typeof ROUND_IDS)[number];

export const LANGUAGES = ['java', 'ts', 'go'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<Language, string> = { java: 'Java', ts: 'TypeScript', go: 'Go' };

export type PaneKind = 'brief' | 'whiteboard' | 'stepNotes' | 'codeEditor' | 'testPanel';

export interface RoundDefinition {
  id: RoundId;
  label: string;
  short: string;
  /** Workspace panes, in order. */
  panes: PaneKind[];
  /** Note sections for rounds with step notes. */
  steps?: { id: string; label: string }[];
  /** Whether an attempt needs a language. */
  needsLanguage: boolean;
}

export const HLD_STEPS = [
  { id: 'requirements', label: 'Requirements' },
  { id: 'estimates', label: 'Estimates' },
  { id: 'api', label: 'API' },
  { id: 'data-model', label: 'Data model' },
  { id: 'design', label: 'High-level design' },
  { id: 'deep-dives', label: 'Deep dives' },
  { id: 'trade-offs', label: 'Trade-offs' },
];

export const ROUNDS: Record<RoundId, RoundDefinition> = {
  hld: {
    id: 'hld',
    label: 'High level design',
    short: 'HLD',
    panes: ['brief', 'whiteboard', 'stepNotes'],
    steps: HLD_STEPS,
    needsLanguage: false,
  },
  lld: {
    id: 'lld',
    label: 'Low level design',
    short: 'LLD',
    panes: ['brief', 'codeEditor', 'testPanel', 'whiteboard'],
    needsLanguage: true,
  },
};

export const MODES = ['practice', 'interview'] as const;
export type Mode = (typeof MODES)[number];

export const RATINGS = ['No hire', 'Lean no', 'Lean hire', 'Strong hire'] as const;

// ---------------------------------------------------------------------------------------------
// Problem content on disk
// ---------------------------------------------------------------------------------------------

export const Difficulty = z.enum(['easy', 'medium', 'hard']);
export type Difficulty = z.infer<typeof Difficulty>;

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'lower-case words joined by dashes');

/** Frontmatter of problem.md. The markdown body is the brief. */
export const ProblemFrontmatter = z.object({
  id: slug,
  title: z.string().min(1),
  aka: z.array(z.string()).default([]),
  difficulty: Difficulty,
  minutes: z.number().int().min(10).max(120),
  tags: z.array(z.string()).default([]),
  summary: z.string().min(1),
  /** Bullet points shown on the start screen, before the brief opens. */
  asks: z.array(z.string()).min(1).max(6),
});
export type ProblemFrontmatter = z.infer<typeof ProblemFrontmatter>;

/** Cross-problem themes a checklist item can belong to. */
export const THEMES: Record<string, string> = {
  'requirements': 'Clarifying requirements and scope',
  'estimation': 'Back-of-envelope estimates',
  'api': 'API design',
  'data-model': 'Data model and storage choice',
  'caching': 'Caching',
  'hot-keys': 'Hot keys and hot partitions',
  'async': 'Moving work off the request path',
  'consistency': 'Consistency and ordering',
  'idempotency': 'Idempotency and duplicates',
  'failure-modes': 'Failure modes and recovery',
  'scaling': 'Horizontal scaling and partitioning',
  'multi-region': 'Multi-region',
  'oop-modelling': 'Modelling entities and responsibilities',
  'extensibility': 'Designing for change (patterns, interfaces)',
  'concurrency': 'Thread safety on shared state',
  'validation': 'Input validation and errors',
  'testing': 'Edge cases',
};

export const ChecklistFile = z.object({
  groups: z
    .array(
      z.object({
        name: z.string(),
        items: z
          .array(
            z.object({
              id: slug,
              text: z.string(),
              why: z.string(),
              /** Groups the same weakness across problems for "items you miss most". */
              theme: z.enum(Object.keys(THEMES) as [string, ...string[]]).optional(),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});
export type Checklist = z.infer<typeof ChecklistFile>;

/** stages.yaml of an LLD problem: the base stage, then follow-ups in the order they unlock. */
export const StagesFile = z.object({
  stages: z
    .array(
      z.object({
        id: slug,
        title: z.string(),
        /** What the interviewer says, in markdown. */
        brief: z.string(),
      }),
    )
    .min(1)
    .max(5),
});
export type Stage = z.infer<typeof StagesFile>['stages'][number];

export const CompaniesFile = z.object({
  sources: z.record(
    z.string(),
    z.object({ title: z.string(), url: z.url(), kind: z.enum(['candidate-reports', 'prep-site']) }),
  ),
  companies: z.array(
    z.object({
      id: slug,
      name: z.string(),
      faang: z.boolean().default(false),
      /** Caveat shown with the company, e.g. when every tag is low confidence. */
      note: z.string().optional(),
      questions: z.array(
        z.object({
          /** `<round>/<problem id>`. */
          problem: z.string().regex(/^(hld|lld)\/[a-z0-9-]+$/),
          reported_as: z.string(),
          source: z.string(),
        }),
      ),
    }),
  ),
});
export type CompaniesFile = z.infer<typeof CompaniesFile>;

/** Problems in the bank that are not written yet (content/backlog.yaml). */
export const BacklogFile = z.object({
  problems: z.array(
    z.object({
      /** `<round>/<problem id>`. */
      key: z.string().regex(/^(hld|lld)\/[a-z0-9]+(-[a-z0-9]+)*$/),
      title: z.string().min(1),
      aka: z.array(z.string()).default([]),
      difficulty: Difficulty,
      minutes: z.number().int().min(10).max(120),
      tags: z.array(z.string()).default([]),
      summary: z.string().min(1),
      /** Picked for the first 20 + 20 to write. */
      v1: z.boolean().default(false),
    }),
  ),
});
export type BacklogFile = z.infer<typeof BacklogFile>;
export type BacklogEntry = BacklogFile['problems'][number];

// ---------------------------------------------------------------------------------------------
// API shapes shared by the server and the web app
// ---------------------------------------------------------------------------------------------

export interface CompanyTag {
  id: string;
  name: string;
  faang: boolean;
  reportedAs: string;
  source: { title: string; url: string };
}

export interface ProblemSummary {
  key: string; // `${round}/${id}`
  round: RoundId;
  id: string;
  title: string;
  aka: string[];
  difficulty: Difficulty;
  minutes: number;
  tags: string[];
  summary: string;
  companies: CompanyTag[];
  /** LLD: stage count and languages with tests. */
  stageCount?: number;
  languages?: Language[];
  /** Filled per user. */
  stats?: { tries: number; bestRating: number | null; lastAt: string | null; reviewed: boolean };
}

export interface ProblemDetail extends ProblemSummary {
  asks: string[];
  brief: string;
}

export interface CodeFile {
  path: string;
  content: string;
  /** Given by the problem and not editable (the facade, shared types). */
  readonly: boolean;
}

export interface StageView {
  index: number;
  id: string;
  title: string;
  /** Only present once the stage is unlocked. */
  brief?: string;
  unlocked: boolean;
}

export type TimerState = { running: boolean; elapsedMs: number; since: string | null };

export interface AttemptView {
  id: string;
  problemKey: string;
  round: RoundId;
  mode: Mode;
  language: Language | null;
  status: 'open' | 'finished';
  locked: boolean;
  autoSubmitted: boolean;
  startedAt: string;
  deadline: string | null;
  finishedAt: string | null;
  timer: TimerState;
  serverNow: string;
  problem: ProblemDetail;
  board: string | null;
  notes: Record<string, string>;
  files: CodeFile[];
  stages?: StageView[];
  stageUnlocked: number;
  lastRun?: RunResult | null;
}

export type TestStatus = 'passed' | 'failed' | 'error' | 'skipped';

export interface TestResult {
  stage: string;
  name: string;
  /** Hidden tests only run when the attempt finishes. */
  hidden?: boolean;
  /** How the runner selects this one test (for debugging it). */
  id?: string;
  status: TestStatus;
  message?: string;
  durationMs?: number;
}

export interface RunResult {
  id?: string;
  scope: 'public' | 'hidden';
  /** Did the code compile / load at all. */
  compiled: boolean;
  compileOutput?: string;
  tests: TestResult[];
  stdout?: string;
  durationMs: number;
  timedOut?: boolean;
  createdAt?: string;
}

export interface ReviewView {
  attempt: AttemptView;
  checklist: Checklist;
  reference: { notes: string; board: string | null; files: CodeFile[] };
  review: { checked: Record<string, boolean>; rating: number | null; notes: string };
  hiddenRun: RunResult | null;
  previousBest: number | null;
}

export interface HistoryRow {
  id: string;
  problemKey: string;
  title: string;
  round: RoundId;
  mode: Mode;
  language: Language | null;
  startedAt: string;
  usedMs: number;
  minutes: number;
  autoSubmitted: boolean;
  status: 'open' | 'finished';
  checklist: { done: number; total: number } | null;
  tests: { passed: number; total: number } | null;
  rating: number | null;
}

export function problemKey(round: RoundId, id: string): string {
  return `${round}/${id}`;
}

// ---------------------------------------------------------------------------------------------
// Runner contract (API → runner)
// ---------------------------------------------------------------------------------------------

export interface RunFile {
  path: string;
  content: string;
}

export interface RunRequest {
  language: Language;
  /** Your files plus the problem's given files. */
  files: RunFile[];
  /** Test files per stage, in stage order. */
  tests: { stage: string; hidden?: boolean; files: RunFile[] }[];
  timeoutMs?: number;
}

export type RunnerResult = Omit<RunResult, 'scope' | 'id' | 'createdAt'>;
