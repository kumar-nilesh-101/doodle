import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ContentError, givenFiles, loadCatalog, problemBank, splitFrontmatter } from '../src/index.ts';

const root = fileURLToPath(new URL('../../../content', import.meta.url));

describe('content', () => {
  it('loads every problem without errors', () => {
    const cat = loadCatalog(root);
    expect(cat.problems.size).toBeGreaterThan(0);
    for (const p of cat.problems.values()) {
      expect(p.checklist.groups.length, p.key).toBeGreaterThan(0);
      expect(p.referenceNotes.length, p.key).toBeGreaterThan(0);
    }
  });

  it('attaches company tags, FAANG first', () => {
    const p = loadCatalog(root).problems.get('hld/url-shortener')!;
    expect(p.companies.map((c) => c.name)).toContain('Google');
    const firstNonFaang = p.companies.findIndex((c) => !c.faang);
    if (firstNonFaang >= 0) expect(p.companies.slice(firstNonFaang).every((c) => !c.faang)).toBe(true);
  });

  it('checklist item ids are unique within a problem', () => {
    for (const p of loadCatalog(root).problems.values()) {
      const ids = p.checklist.groups.flatMap((g) => g.items.map((i) => i.id));
      expect(new Set(ids).size, p.key).toBe(ids.length);
    }
  });

  it('ranks the problem bank by FAANG-weighted company count, 20 v1 picks per round', () => {
    const bank = problemBank(loadCatalog(root));
    for (const round of ['hld', 'lld'] as const) {
      const es = bank.filter((e) => e.round === round);
      expect(es.filter((e) => e.v1).length, round).toBe(20);
      for (let i = 1; i < es.length; i++) expect(es[i - 1].score, es[i].key).toBeGreaterThanOrEqual(es[i].score);
    }
    for (const e of bank) expect(e.score, e.key).toBe(e.companies.reduce((n, t) => n + (t.faang ? 2 : 1), 0));
    expect(bank.find((e) => e.key === 'lld/parking-lot')).toMatchObject({ written: true, v1: true });
  });

  it('rejects tags for unknown problems and backlog entries that are already written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'doodle-content-'));
    cpSync(join(root, 'hld', 'url-shortener'), join(dir, 'hld', 'url-shortener'), { recursive: true });
    writeFileSync(
      join(dir, 'companies.yaml'),
      [
        'sources: { s: { title: S, url: "https://example.com", kind: prep-site } }',
        'companies:',
        '  - id: acme',
        '    name: Acme',
        '    questions:',
        '      - { problem: hld/url-shortener, reported_as: x, source: s }',
        '      - { problem: hld/nowhere, reported_as: x, source: s }',
      ].join('\n'),
    );
    writeFileSync(
      join(dir, 'backlog.yaml'),
      'problems:\n  - { key: hld/url-shortener, title: U, difficulty: easy, minutes: 30, summary: s }\n',
    );
    let err: ContentError | undefined;
    try {
      loadCatalog(dir);
    } catch (e) {
      err = e as ContentError;
    }
    expect(err).toBeInstanceOf(ContentError);
    expect(err!.problems.join('\n')).toMatch(/hld\/nowhere: not written and not in backlog\.yaml/);
    expect(err!.problems.join('\n')).toMatch(/backlog\.yaml: hld\/url-shortener is written now/);
  });

  it('reports a broken problem with its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'doodle-content-'));
    cpSync(join(root, 'companies.yaml'), join(dir, 'companies.yaml'));
    mkdirSync(join(dir, 'hld', 'bad'), { recursive: true });
    writeFileSync(join(dir, 'hld', 'bad', 'problem.md'), '---\nid: bad\ntitle: Bad\n---\nbody');
    expect(() => loadCatalog(dir)).toThrow(ContentError);
    try {
      loadCatalog(dir);
    } catch (e) {
      expect((e as ContentError).problems.join('\n')).toMatch(/hld\/bad\/problem\.md: difficulty/);
    }
  });

  it('later stages replace given files by path', () => {
    const pack = {
      starter: [],
      reference: [],
      tests: {},
      given: { a: [{ path: 'X.java', content: '1' }], b: [{ path: 'X.java', content: '2' }, { path: 'Y.java', content: 'y' }] },
    };
    const stages = [{ id: 'a', title: '', brief: '' }, { id: 'b', title: '', brief: '' }];
    expect(givenFiles(pack, stages, 0)).toEqual([{ path: 'X.java', content: '1' }]);
    expect(givenFiles(pack, stages, 1).map((f) => f.content).sort()).toEqual(['2', 'y']);
  });

  it('splits frontmatter', () => {
    expect(splitFrontmatter('---\na: 1\n---\nhello')).toEqual({ data: { a: 1 }, body: 'hello' });
  });
});
