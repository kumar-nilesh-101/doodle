import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ContentError, givenFiles, loadCatalog, splitFrontmatter } from '../src/index.ts';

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
