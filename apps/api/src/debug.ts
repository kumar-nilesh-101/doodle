/**
 * Debug sessions: browser ⇄ (this WebSocket) ⇄ runner WebSocket ⇄ debug adapter.
 *
 * The browser opens /api/attempts/:id/debug?stage=<stage>&test=<test id>. The API checks the
 * attempt is yours and open, builds the same files + tests a run would use, and opens a
 * session on the runner with them. After that, messages are relayed both ways unchanged: they
 * are Debug Adapter Protocol messages (plus the runner's own `doodle/*` events, such as the
 * program's output and the session ending).
 */
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import type { Attempts } from './attempts.ts';
import type { RunnerClient } from './runner.ts';

/** One debug session per user: starting a new one ends the old. */
const live = new Map<string, () => void>();

export function registerDebug(app: FastifyInstance, attempts: Attempts, runner: RunnerClient) {
  app.get('/api/attempts/:id/debug', { websocket: true }, async (socket, req) => {
    const { id } = req.params as { id: string };
    const { stage, test } = req.query as { stage?: string; test?: string };
    const fail = (message: string) => {
      socket.send(JSON.stringify({ type: 'event', event: 'doodle/error', body: { message } }));
      socket.close(1011, message.slice(0, 120));
    };
    if (!runner.debugUrl) return fail('No code runner is configured.');
    if (!stage || !test) return fail('Pick a test to debug.');
    let request;
    try {
      request = await attempts.debugRequest(req.userKey, id);
    } catch (e) {
      return fail((e as Error).message);
    }
    live.get(req.userKey)?.();

    const upstream = new WebSocket(runner.debugUrl());
    const pending: string[] = [];
    let open = false;
    const close = () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
      if (socket.readyState === socket.OPEN) socket.close();
      if (live.get(req.userKey) === close) live.delete(req.userKey);
    };
    live.set(req.userKey, close);

    upstream.on('open', () => {
      upstream.send(JSON.stringify({ type: 'doodle/start', request, test: { stage, id: test } }));
      open = true;
      for (const m of pending.splice(0)) upstream.send(m);
    });
    upstream.on('message', (data) => {
      if (socket.readyState === socket.OPEN) socket.send(data.toString());
    });
    upstream.on('close', close);
    upstream.on('error', (e) => {
      fail(`Runner: ${e.message}`);
      close();
    });
    socket.on('message', (data: WebSocket.RawData) => {
      const text = data.toString();
      if (open) upstream.send(text);
      else pending.push(text);
    });
    socket.on('close', close);
  });
}
