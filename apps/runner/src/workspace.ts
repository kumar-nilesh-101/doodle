import { mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunFile, RunRequest } from '@doodle/rounds';

export interface TestGroup {
  stage: string;
  hidden: boolean;
  files: string[];
}

export interface Workspace {
  dir: string;
  sources: string[];
  groups: TestGroup[];
  /** Test file path → its group. */
  groupOf: Map<string, TestGroup>;
  dispose(): Promise<void>;
}

const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const MAX_FILES = 200;
const MAX_BYTES = 2_000_000;

export class BadRequest extends Error {}

function check(f: RunFile) {
  if (!NAME.test(f.path) || f.path.includes('..')) throw new BadRequest(`Bad file name: ${f.path}`);
}

/** Writes sources and tests into a fresh folder, flat. */
export async function createWorkspace(req: RunRequest, root = process.env.RUNNER_TMP ?? tmpdir()): Promise<Workspace> {
  const all = [...req.files, ...req.tests.flatMap((g) => g.files)];
  if (all.length > MAX_FILES) throw new BadRequest('Too many files');
  if (all.reduce((n, f) => n + f.content.length, 0) > MAX_BYTES) throw new BadRequest('Files are too large');
  // realpath: on macOS the temp folder is behind a symlink, and tools report the real path.
  const dir = await realpath(await mkdtemp(join(root, 'doodle-run-')));
  await mkdir(join(dir, '.tmp'));
  const written = new Set<string>();
  const put = async (f: RunFile) => {
    check(f);
    if (written.has(f.path)) throw new BadRequest(`Two files named ${f.path}`);
    written.add(f.path);
    await writeFile(join(dir, f.path), f.content);
  };
  for (const f of req.files) await put(f);
  const groups: TestGroup[] = [];
  const groupOf = new Map<string, TestGroup>();
  for (const g of req.tests) {
    const group = { stage: g.stage, hidden: !!g.hidden, files: g.files.map((f) => f.path) };
    groups.push(group);
    for (const f of g.files) {
      await put(f);
      groupOf.set(f.path, group);
    }
  }
  return { dir, sources: req.files.map((f) => f.path), groups, groupOf, dispose: () => rm(dir, { recursive: true, force: true }) };
}

/** Removes workspaces a crashed or killed runner left behind. */
export async function sweepWorkspaces(root = process.env.RUNNER_TMP ?? tmpdir(), olderThanMs = 30 * 60_000) {
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (!name.startsWith('doodle-run-')) continue;
    const dir = join(root, name);
    const s = await stat(dir).catch(() => null);
    if (s && Date.now() - s.mtimeMs > olderThanMs) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
