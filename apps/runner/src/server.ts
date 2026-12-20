/**
 * The code runner: compiles and tests LLD code, and hosts debug sessions.
 *
 *   GET  /health  → { ok }
 *   POST /run     → RunRequest in, RunnerResult out
 *   WS   /debug   → one debug session (see debug.ts)
 *
 * It runs in its own container with no network beyond the API, as a non-root user. RUNNER_TOKEN,
 * when set, must come as a bearer token (or ?token= for the WebSocket).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { attachDebug } from './debug/session.ts';
import { Limiter } from './proc.ts';
import { parseRunRequest, runTests } from './run.ts';
import { BadRequest, sweepWorkspaces } from './workspace.ts';
import { warmGoCache } from './warmup.ts';

const MAX_BODY = 4 * 1024 * 1024;

export interface RunnerServerOptions {
  token?: string;
  concurrency?: number;
  maxDebugSessions?: number;
}

export function createRunnerServer(o: RunnerServerOptions = {}) {
  const limiter = new Limiter(o.concurrency ?? 2);
  const authorized = (given: string | null | undefined) => {
    if (!o.token) return true;
    if (!given) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(o.token);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://runner');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      if (req.method === 'POST' && url.pathname === '/run') {
        if (!authorized(bearer(req))) return send(res, 401, { error: 'Unauthorized' });
        const request = parseRunRequest(JSON.parse(await readBody(req)));
        return send(res, 200, await limiter.use(() => runTests(request)));
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      if (e instanceof BadRequest || e instanceof SyntaxError) return send(res, 400, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Runner error' });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BODY });
  attachDebug(wss, { maxSessions: o.maxDebugSessions ?? 2 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://runner');
    if (url.pathname !== '/debug' || !authorized(url.searchParams.get('token') ?? bearer(req))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  return server;
}

function bearer(req: IncomingMessage): string | null {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new BadRequest('Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8788);
  const server = createRunnerServer({
    token: process.env.RUNNER_TOKEN || undefined,
    concurrency: Number(process.env.RUNNER_CONCURRENCY ?? 2),
    maxDebugSessions: Number(process.env.RUNNER_DEBUG_SESSIONS ?? 2),
  });
  void sweepWorkspaces();
  if (process.env.RUNNER_WARMUP === '1') warmGoCache().catch((e) => console.error('go warm-up failed:', e));
  setInterval(() => void sweepWorkspaces(), 10 * 60_000).unref();
  server.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`runner listening on :${port}`));
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => server.close(() => process.exit(0)));
}
