/**
 * Loads problems from `content/` and checks them. Everything is read once into memory: the
 * whole catalog is a few megabytes at most.
 *
 *   content/companies.yaml       which companies reportedly ask which problems, with sources
 *   content/backlog.yaml         problems in the bank that are not written yet
 *   content/hld/<id>/problem.md, checklist.yaml, reference/notes.md, reference/board.excalidraw?
 *   content/lld/<id>/problem.md, checklist.yaml, stages.yaml, reference/notes.md,
 *     <lang>/starter/**            files you start with (editable)
 *     <lang>/given/<stage>/**      read-only files added when <stage> unlocks (a later stage's
 *                                  copy of a path replaces the earlier one)
 *     <lang>/tests/<stage>/public/**, <lang>/tests/<stage>/hidden/**
 *     <lang>/reference/**          a complete solution (editable files only)
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import {
  BacklogFile,
  ChecklistFile,
  CompaniesFile,
  LANGUAGES,
  ProblemFrontmatter,
  StagesFile,
  type BacklogEntry,
  type Checklist,
  type CompanyTag,
  type Language,
  type ProblemDetail,
  type ProblemSummary,
  type RoundId,
  type Stage,
} from '@doodle/rounds';

export interface FileEntry {
  path: string;
  content: string;
}

export interface LanguagePack {
  starter: FileEntry[];
  /** Read-only files per stage id. */
  given: Record<string, FileEntry[]>;
  tests: Record<string, { public: FileEntry[]; hidden: FileEntry[] }>;
  reference: FileEntry[];
}

export interface Problem {
  key: string;
  round: RoundId;
  id: string;
  meta: ProblemFrontmatter;
  brief: string;
  checklist: Checklist;
  referenceNotes: string;
  referenceBoard: string | null;
  companies: CompanyTag[];
  stages: Stage[];
  languages: Partial<Record<Language, LanguagePack>>;
}

export interface Catalog {
  root: string;
  problems: Map<string, Problem>;
  companies: CompaniesFile;
  /** Problems not written yet, by key. Company tags point at these or at written problems. */
  backlog: Map<string, BacklogEntry>;
  /** Company tags that point at problems not written yet (listed in docs/catalog.md). */
  pending: { company: string; problem: string; reportedAs: string }[];
}

export class ContentError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Content has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    this.problems = problems;
  }
}

function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

function readYaml<T extends z.ZodType>(path: string, schema: T, errors: string[], root: string): z.infer<T> | null {
  if (!existsSync(path)) {
    errors.push(`${relative(root, path)}: missing`);
    return null;
  }
  const parsed = schema.safeParse(parseYaml(readText(path)));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(`${relative(root, path)}: ${issue.path.join('.')} ${issue.message}`);
    return null;
  }
  return parsed.data;
}

/** Splits `---\nyaml\n---\nbody`. */
export function splitFrontmatter(text: string): { data: unknown; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  return { data: parseYaml(m[1]), body: m[2].trim() };
}

function listFiles(dir: string): FileEntry[] {
  if (!existsSync(dir)) return [];
  const out: FileEntry[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push({ path: relative(dir, full).split(sep).join('/'), content: readText(full) });
    }
  };
  walk(dir);
  return out;
}

function subdirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => !n.startsWith('.') && statSync(join(dir, n)).isDirectory())
    .sort();
}

export function loadCatalog(root: string): Catalog {
  const errors: string[] = [];
  const companies = readYaml(join(root, 'companies.yaml'), CompaniesFile, errors, root) ?? { sources: {}, companies: [] };
  const problems = new Map<string, Problem>();
  // Optional: a content folder with nothing planned has no backlog.
  const backlogPath = join(root, 'backlog.yaml');
  const backlogFile = (existsSync(backlogPath) && readYaml(backlogPath, BacklogFile, errors, root)) || { problems: [] };

  for (const round of ['hld', 'lld'] as const) {
    for (const id of subdirs(join(root, round))) {
      const dir = join(root, round, id);
      const where = `${round}/${id}`;
      const mdPath = join(dir, 'problem.md');
      if (!existsSync(mdPath)) {
        errors.push(`${where}/problem.md: missing`);
        continue;
      }
      const { data, body } = splitFrontmatter(readText(mdPath));
      const fm = ProblemFrontmatter.safeParse(data);
      if (!fm.success) {
        for (const issue of fm.error.issues) errors.push(`${where}/problem.md: ${issue.path.join('.')} ${issue.message}`);
        continue;
      }
      if (fm.data.id !== id) errors.push(`${where}/problem.md: id "${fm.data.id}" does not match its folder`);
      if (!body) errors.push(`${where}/problem.md: the brief (markdown body) is empty`);

      const checklist = readYaml(join(dir, 'checklist.yaml'), ChecklistFile, errors, root);
      const notesPath = join(dir, 'reference', 'notes.md');
      if (!existsSync(notesPath)) errors.push(`${where}/reference/notes.md: missing`);
      const boardPath = join(dir, 'reference', 'board.excalidraw');

      let stages: Stage[] = [];
      const languages: Partial<Record<Language, LanguagePack>> = {};
      if (round === 'lld') {
        stages = readYaml(join(dir, 'stages.yaml'), StagesFile, errors, root)?.stages ?? [];
        for (const lang of LANGUAGES) {
          const ldir = join(dir, lang);
          if (!existsSync(ldir)) continue;
          const pack: LanguagePack = { starter: listFiles(join(ldir, 'starter')), given: {}, tests: {}, reference: listFiles(join(ldir, 'reference')) };
          for (const st of stages) {
            pack.given[st.id] = listFiles(join(ldir, 'given', st.id));
            pack.tests[st.id] = {
              public: listFiles(join(ldir, 'tests', st.id, 'public')),
              hidden: listFiles(join(ldir, 'tests', st.id, 'hidden')),
            };
            if (pack.tests[st.id].public.length === 0) errors.push(`${where}/${lang}/tests/${st.id}/public: no tests`);
          }
          for (const extra of subdirs(join(ldir, 'tests'))) {
            if (!stages.some((s) => s.id === extra)) errors.push(`${where}/${lang}/tests/${extra}: no stage with that id`);
          }
          // Everything runs from one flat folder (one Java package, one Go package), so names must not clash.
          const seen = new Map<string, string>();
          const claim = (path: string, from: string) => {
            const prev = seen.get(path);
            if (prev && prev !== from && !(prev.startsWith('given') && from.startsWith('given'))) errors.push(`${where}/${lang}: ${path} is in both ${prev} and ${from}`);
            seen.set(path, from);
          };
          for (const st of stages) {
            for (const f of pack.given[st.id]) claim(f.path, `given/${st.id}`);
            for (const f of pack.tests[st.id].public) claim(f.path, `tests/${st.id}/public`);
            for (const f of pack.tests[st.id].hidden) claim(f.path, `tests/${st.id}/hidden`);
          }
          for (const f of pack.starter) {
            if (seen.has(f.path) && !seen.get(f.path)!.startsWith('tests')) continue;
            claim(f.path, 'starter');
          }
          for (const [path, from] of seen) if (path.includes('/')) errors.push(`${where}/${lang}/${from}/${path}: keep files flat (no folders)`);
          if (pack.starter.length === 0) errors.push(`${where}/${lang}/starter: no files`);
          if (pack.reference.length === 0) errors.push(`${where}/${lang}/reference: no files`);
          languages[lang] = pack;
        }
        if (Object.keys(languages).length === 0) errors.push(`${where}: no language folders (java, ts, go)`);
      }

      if (!checklist) continue;
      problems.set(where, {
        key: where,
        round,
        id,
        meta: fm.data,
        brief: body,
        checklist,
        referenceNotes: existsSync(notesPath) ? readText(notesPath).trim() : '',
        referenceBoard: existsSync(boardPath) ? readText(boardPath) : null,
        companies: [],
        stages,
        languages,
      });
    }
  }

  const backlog = new Map<string, BacklogEntry>();
  for (const b of backlogFile.problems) {
    if (backlog.has(b.key)) errors.push(`backlog.yaml: ${b.key} is listed twice`);
    else if (problems.has(b.key)) errors.push(`backlog.yaml: ${b.key} is written now; remove it from the backlog`);
    backlog.set(b.key, b);
  }

  const pending: Catalog['pending'] = [];
  const companyIds = new Set<string>();
  for (const c of companies.companies) {
    if (companyIds.has(c.id)) errors.push(`companies.yaml: company ${c.id} is listed twice`);
    companyIds.add(c.id);
    const seen = new Set<string>();
    for (const q of c.questions) {
      if (seen.has(q.problem)) errors.push(`companies.yaml: ${c.id} tags ${q.problem} twice`);
      seen.add(q.problem);
      const src = companies.sources[q.source];
      if (!src) {
        errors.push(`companies.yaml: ${c.id} → ${q.problem}: unknown source "${q.source}"`);
        continue;
      }
      const p = problems.get(q.problem);
      if (!p && !backlog.has(q.problem)) {
        errors.push(`companies.yaml: ${c.id} → ${q.problem}: not written and not in backlog.yaml`);
        continue;
      }
      if (!p) {
        pending.push({ company: c.name, problem: q.problem, reportedAs: q.reported_as });
        continue;
      }
      if (p.companies.some((t) => t.id === c.id)) continue;
      p.companies.push({ id: c.id, name: c.name, faang: c.faang, reportedAs: q.reported_as, source: { title: src.title, url: src.url } });
    }
  }
  // FAANG first, then by name, so chips read the same everywhere.
  for (const p of problems.values()) p.companies.sort((a, b) => Number(b.faang) - Number(a.faang) || a.name.localeCompare(b.name));

  if (errors.length) throw new ContentError(errors);
  return { root, problems, companies, backlog, pending };
}

export function toSummary(p: Problem): ProblemSummary {
  return {
    key: p.key,
    round: p.round,
    id: p.id,
    title: p.meta.title,
    aka: p.meta.aka,
    difficulty: p.meta.difficulty,
    minutes: p.meta.minutes,
    tags: p.meta.tags,
    summary: p.meta.summary,
    companies: p.companies,
    ...(p.round === 'lld' ? { stageCount: p.stages.length, languages: Object.keys(p.languages) as Language[] } : {}),
  };
}

export function toDetail(p: Problem): ProblemDetail {
  return { ...toSummary(p), asks: p.meta.asks, brief: p.brief };
}

/** Read-only files a language has once stages 0..unlocked are open; a later stage wins a path. */
export function givenFiles(pack: LanguagePack, stages: Stage[], unlocked: number): FileEntry[] {
  const byPath = new Map<string, FileEntry>();
  for (const st of stages.slice(0, unlocked + 1)) for (const f of pack.given[st.id] ?? []) byPath.set(f.path, f);
  return [...byPath.values()];
}

// ---------------------------------------------------------------------------------------------
// The problem bank: written and backlog problems together, ranked by how widely they are asked
// ---------------------------------------------------------------------------------------------

export interface BankTag {
  companyId: string;
  company: string;
  faang: boolean;
  reportedAs: string;
  source: { id: string; title: string; url: string; kind: 'candidate-reports' | 'prep-site' };
}

export interface BankEntry {
  key: string;
  round: RoundId;
  id: string;
  title: string;
  aka: string[];
  difficulty: ProblemFrontmatter['difficulty'];
  minutes: number;
  tags: string[];
  summary: string;
  written: boolean;
  /** Written, or picked for the first 20 + 20. */
  v1: boolean;
  /** FAANG first, then by name. */
  companies: BankTag[];
  /** One point per company that reportedly asks it, two for FAANG. */
  score: number;
}

/** Every problem in the bank, ranked per round: score, then tags backed by candidate reports, then title. */
export function problemBank(c: Catalog): BankEntry[] {
  const tags = new Map<string, BankTag[]>();
  for (const co of c.companies.companies) {
    for (const q of co.questions) {
      const s = c.companies.sources[q.source];
      const list = tags.get(q.problem) ?? [];
      list.push({ companyId: co.id, company: co.name, faang: co.faang, reportedAs: q.reported_as, source: { id: q.source, ...s } });
      tags.set(q.problem, list);
    }
  }
  const entries: BankEntry[] = [];
  const push = (key: string, m: Omit<BankEntry, 'key' | 'round' | 'id' | 'companies' | 'score'>) => {
    const [round, id] = key.split('/') as [RoundId, string];
    const companies = (tags.get(key) ?? []).sort((a, b) => Number(b.faang) - Number(a.faang) || a.company.localeCompare(b.company));
    entries.push({ key, round, id, ...m, companies, score: companies.reduce((n, t) => n + (t.faang ? 2 : 1), 0) });
  };
  for (const p of c.problems.values()) {
    const { title, aka, difficulty, minutes, tags: topics, summary } = p.meta;
    push(p.key, { title, aka, difficulty, minutes, tags: topics, summary, written: true, v1: true });
  }
  for (const b of c.backlog.values()) {
    const { title, aka, difficulty, minutes, tags: topics, summary, v1 } = b;
    push(b.key, { title, aka, difficulty, minutes, tags: topics, summary, written: false, v1 });
  }
  const candidate = (e: BankEntry) => e.companies.filter((t) => t.source.kind === 'candidate-reports').length;
  return entries.sort(
    (a, b) => a.round.localeCompare(b.round) || b.score - a.score || candidate(b) - candidate(a) || a.title.localeCompare(b.title),
  );
}
