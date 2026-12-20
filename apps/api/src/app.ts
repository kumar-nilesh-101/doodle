import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { z } from 'zod';
import { toDetail, toSummary, type Catalog } from '@doodle/content';
import { LANGUAGES, MODES } from '@doodle/rounds';
import { Attempts, HttpError } from './attempts.ts';
import type { Auth } from './auth.ts';
import type { Sql } from './db.ts';
import { RunnerUnavailable, type RunnerClient } from './runner.ts';
import { registerDebug } from './debug.ts';

export interface AppOptions {
  sql: Sql;
  catalog: Catalog;
  runner: RunnerClient;
  auth: Auth;
  webDist?: string;
  logger?: boolean;
}

const CreateBody = z.object({
  problemKey: z.string(),
  mode: z.enum(MODES),
  language: z.enum(LANGUAGES).nullish(),
});
const SaveBody = z.object({
  board: z.string().optional(),
  notes: z.record(z.string(), z.string()).optional(),
  files: z.array(z.object({ path: z.string(), content: z.string() })).max(40).optional(),
  deleteFiles: z.array(z.string()).max(40).optional(),
});
const TimerBody = z.object({ action: z.enum(['start', 'pause', 'reset']) });
const ReviewBody = z.object({
  checked: z.record(z.string(), z.boolean()).optional(),
  rating: z.number().int().min(0).max(3).nullable().optional(),
  notes: z.string().optional(),
});

declare module 'fastify' {
  interface FastifyRequest {
    userKey: string;
  }
  interface FastifyInstance {
    attempts: Attempts;
  }
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 8 * 1024 * 1024, trustProxy: true });
  const attempts = new Attempts(opts.sql, opts.catalog, opts.runner, app.log);
  app.decorate('attempts', attempts);
  await app.register(fastifyCookie);
  await app.register(fastifyWebsocket, { options: { maxPayload: 4 * 1024 * 1024 } });

  app.decorateRequest('userKey', '');
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, code: err.code });
    if (err instanceof z.ZodError) return reply.status(400).send({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    if (err instanceof RunnerUnavailable) return reply.status(503).send({ error: err.message, code: 'runner' });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    req.log.error(err);
    return reply.status(500).send({ error: 'Something went wrong' });
  });

  const PUBLIC = new Set(['/api/health', '/api/login', '/api/me']);
  app.addHook('onRequest', async (req: FastifyRequest, reply) => {
    if (!req.url.startsWith('/api/')) return;
    const user = opts.auth.user(req);
    if (user) req.userKey = user;
    else if (!PUBLIC.has(req.url.split('?')[0])) return reply.status(401).send({ error: 'Sign in first', code: 'auth' });
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/me', async (req) => ({ user: req.userKey || null, authMode: opts.auth.mode }));
  app.post('/api/login', async (req, reply) => {
    const { password } = z.object({ password: z.string() }).parse(req.body);
    if (!opts.auth.login(password, reply)) return reply.status(401).send({ error: 'Wrong password' });
    return { ok: true };
  });
  app.post('/api/logout', async (_req, reply) => {
    opts.auth.logout(reply);
    return { ok: true };
  });

  app.get('/api/problems', async (req) => attempts.listProblems(req.userKey, toSummary));
  app.get('/api/problems/:round/:id', async (req) => {
    const { round, id } = req.params as { round: string; id: string };
    const key = `${round}/${id}`;
    const p = attempts.problem(key);
    return { problem: toDetail(p), attempts: await attempts.problemAttempts(req.userKey, key) };
  });

  app.post('/api/attempts', async (req, reply) => {
    const id = await attempts.create(req.userKey, CreateBody.parse(req.body));
    return reply.status(201).send({ id });
  });
  app.get('/api/attempts/:id', async (req) => attempts.view(req.userKey, (req.params as { id: string }).id));
  app.put('/api/attempts/:id', async (req) => attempts.save(req.userKey, (req.params as { id: string }).id, SaveBody.parse(req.body)));
  app.post('/api/attempts/:id/timer', async (req) =>
    attempts.timer(req.userKey, (req.params as { id: string }).id, TimerBody.parse(req.body).action),
  );
  app.post('/api/attempts/:id/finish', async (req) => attempts.finish(req.userKey, (req.params as { id: string }).id));
  app.post('/api/attempts/:id/reopen', async (req) => attempts.reopen(req.userKey, (req.params as { id: string }).id));
  app.post('/api/attempts/:id/run', async (req) => attempts.run(req.userKey, (req.params as { id: string }).id));
  app.get('/api/attempts/:id/review', async (req) => attempts.review(req.userKey, (req.params as { id: string }).id));
  app.put('/api/attempts/:id/review', async (req) => {
    await attempts.saveReview(req.userKey, (req.params as { id: string }).id, ReviewBody.parse(req.body));
    return { ok: true };
  });
  app.post('/api/attempts/:id/hidden/retry', async (req) => {
    await attempts.retryHidden(req.userKey, (req.params as { id: string }).id);
    return { ok: true };
  });
  app.get('/api/history', async (req) => {
    const { round } = req.query as { round?: string };
    return attempts.history(req.userKey, { round });
  });
  app.get('/api/insights', async (req) => {
    const rows = await attempts.history(req.userKey);
    const interviews = rows.filter((r) => r.mode === 'interview' && r.status === 'finished');
    return {
      weakSpots: await attempts.weakSpots(req.userKey),
      interviews: { taken: interviews.length, autoSubmitted: interviews.filter((r) => r.autoSubmitted).length },
    };
  });

  registerDebug(app, attempts, opts.runner);

  if (opts.webDist && existsSync(opts.webDist)) {
    // Looked up per request (wildcard), so a rebuilt web app is served without a restart.
    await app.register(fastifyStatic, {
      root: opts.webDist,
      wildcard: true,
      setHeaders: (res, path) => {
        // Hashed file names never change; index.html must be fetched fresh to pick up a deploy.
        res.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0];
      if (path.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
      // A missing file (an old asset after a deploy) is a 404, not the app's HTML.
      if (path.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(path)) return reply.status(404).send('Not found');
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  }

  return app as unknown as FastifyInstance;
}
