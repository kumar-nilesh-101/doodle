/**
 * Loads and validates everything under content/ (schemas, file layout, company tags) and
 * prints a summary. Exits 1 on any problem. LLD code is checked by verify-lld.ts.
 */
import { join } from 'node:path';
import { ContentError, loadCatalog } from '@doodle/content';

try {
  const c = loadCatalog(join(import.meta.dirname, '..', 'content'));
  const all = [...c.problems.values()];
  for (const round of ['hld', 'lld'] as const) {
    const ps = all.filter((p) => p.round === round);
    console.log(`${round.toUpperCase()}: ${ps.length} problem(s)${ps.length ? ` — ${ps.map((p) => p.id).join(', ')}` : ''}`);
  }
  for (const p of all.filter((p) => p.round === 'lld')) {
    console.log(`  ${p.id}: ${p.stages.length} stages; ${Object.keys(p.languages).join(', ')}`);
  }
  console.log(`Companies: ${c.companies.companies.length}; tags pointing at problems not written yet: ${c.pending.length}`);
} catch (e) {
  if (e instanceof ContentError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}
