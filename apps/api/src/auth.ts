/**
 * Who is asking. Three modes, chosen by AUTH_MODE:
 * - none:      everything belongs to "local" (development, or a private network).
 * - password:  one shared password (AUTH_PASSWORD), a signed session cookie; the user is "owner".
 *              Use this when the app is reachable through a tunnel, as Tackboard does.
 * - cf-access: Cloudflare Access in front; the user is the Cf-Access-Authenticated-User-Email
 *              header. Only safe when nothing can reach the app except through Access.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export type AuthMode = 'none' | 'password' | 'cf-access';

export interface AuthConfig {
  mode: AuthMode;
  password?: string;
  sessionSecret?: string;
}

const COOKIE = 'doodle_session';
const MAX_AGE_S = 60 * 60 * 24 * 30;

function sign(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function makeSession(secret: string, now = Date.now()): string {
  const payload = `owner.${Math.floor(now / 1000) + MAX_AGE_S}`;
  return `${payload}.${sign(secret, payload)}`;
}

export function readSession(secret: string, token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const payload = token.slice(0, i);
  if (!safeEqual(token.slice(i + 1), sign(secret, payload))) return null;
  const [user, exp] = payload.split('.');
  if (!user || !(Number(exp) * 1000 > now)) return null;
  return user;
}

export class Auth {
  private readonly cfg: AuthConfig;

  constructor(cfg: AuthConfig) {
    this.cfg = cfg;
    if (cfg.mode === 'password' && (!cfg.password || !cfg.sessionSecret || cfg.sessionSecret.length < 32)) {
      throw new Error('AUTH_MODE=password needs AUTH_PASSWORD and a SESSION_SECRET of at least 32 characters');
    }
  }

  get mode() {
    return this.cfg.mode;
  }

  /** The user key, or null when the request is not signed in. */
  user(req: FastifyRequest): string | null {
    switch (this.cfg.mode) {
      case 'none':
        return 'local';
      case 'cf-access': {
        const email = req.headers['cf-access-authenticated-user-email'];
        return typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null;
      }
      case 'password':
        return readSession(this.cfg.sessionSecret!, req.cookies?.[COOKIE]);
    }
  }

  login(password: string, reply: FastifyReply): boolean {
    if (this.cfg.mode !== 'password') return true;
    if (!safeEqual(password, this.cfg.password!)) return false;
    reply.setCookie(COOKIE, makeSession(this.cfg.sessionSecret!), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      maxAge: MAX_AGE_S,
    });
    return true;
  }

  logout(reply: FastifyReply) {
    reply.clearCookie(COOKIE, { path: '/' });
  }
}
