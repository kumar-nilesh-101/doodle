import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentError, loadCatalog } from '@doodle/content';
import { buildApp } from './app.ts';
import { Auth, type AuthMode } from './auth.ts';
import { connect, migrate } from './db.ts';
import { httpRunner, noRunner } from './runner.ts';

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;

const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? '0.0.0.0';
const databaseUrl = env.DATABASE_URL ?? 'postgres://localhost:5432/doodle';
const contentRoot = env.CONTENT_DIR ?? resolve(here, '../../../content');
const webDist = env.WEB_DIST ?? resolve(here, '../../web/dist');

let catalog;
try {
  catalog = loadCatalog(contentRoot);
} catch (e) {
  if (e instanceof ContentError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}

const sql = connect(databaseUrl);
const applied = await migrate(sql);
const auth = new Auth({ mode: (env.AUTH_MODE ?? 'none') as AuthMode, password: env.AUTH_PASSWORD, sessionSecret: env.SESSION_SECRET });
const runner = env.RUNNER_URL ? httpRunner(env.RUNNER_URL, env.RUNNER_TOKEN) : noRunner;

const app = await buildApp({ sql, catalog, runner, auth, webDist, logger: true });
if (applied.length) app.log.info({ applied }, 'migrations applied');
app.log.info({ problems: catalog.problems.size, pendingTags: catalog.pending.length, auth: auth.mode, runner: env.RUNNER_URL ?? null }, 'content loaded');

// Interview attempts that ran out while nobody was looking.
const sweep = setInterval(() => {
  app.attempts.expireDue().then(
    (ids) => ids.length && app.log.info({ ids }, 'auto-submitted expired interviews'),
    (e) => app.log.error(e, 'sweep failed'),
  );
}, 30_000);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, async () => {
    clearInterval(sweep);
    await app.close();
    await sql.end({ timeout: 5 });
    process.exit(0);
  });
}

await app.listen({ port, host });
