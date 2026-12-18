import type { Context, Next } from 'hono';
import { verify } from 'hono/jwt';
import { env } from '../config/env';
import { errorCodes, errorMessages } from '../constants/messages';
import { sendResult } from '../types/response';
import userRepository from '../repositories/userRepository';

export interface AuthUserPayload {
  id: string;
  email: string | null;
  role: string;
  collegeId?: string | null;
  isActive?: boolean;
  exp?: number;
  [key: string]: unknown;
}

type CachedAuthState = {
  state: Awaited<ReturnType<typeof userRepository.findAuthState>>;
  expiresAt: number;
};

/**
 * Short-lived cache of the authorization row behind each token.
 *
 * Re-reading users on every request is correct but does not survive exam load:
 * the client polls a running submission every 1.2s, so a few hundred concurrent
 * students generate hundreds of requests per second and this lookup alone would
 * saturate the connection pool, starving the queries that actually serve the
 * request.
 *
 * A few seconds of staleness is the trade. Deactivating or demoting a user
 * takes effect within AUTH_CACHE_TTL_MS (default 15s) rather than instantly;
 * set it to 0 to restore per-request reads. In-process on purpose — a Redis
 * round-trip per request is cheaper than Postgres but still a round-trip.
 */
const authCache = new Map<string, CachedAuthState>();
const AUTH_CACHE_MAX_ENTRIES = 20_000;

/** Drops a user's cached authorization immediately (use after a role change). */
export function invalidateAuthCache(userId: string): void {
  authCache.delete(userId);
}

async function loadAuthState(userId: string) {
  if (env.authCacheTtlMs === 0) return await userRepository.findAuthState(userId);

  const now = Date.now();
  const hit = authCache.get(userId);
  if (hit && hit.expiresAt > now) return hit.state;

  const state = await userRepository.findAuthState(userId);

  // Bounded so a token-guessing flood cannot grow this without limit. Entries
  // are short-lived, so clearing wholesale is cheaper than tracking LRU order.
  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) authCache.clear();
  authCache.set(userId, { state, expiresAt: now + env.authCacheTtlMs });
  return state;
}

export async function verifyToken(token: string): Promise<AuthUserPayload | null> {
  try {
    const payload = await verify(token, env.jwtSecret, 'HS256');
    if (!payload || typeof payload.id !== 'string') return null;
    const authState = await loadAuthState(payload.id);
    if (!authState || !authState.isActive) return null;

    // Never retain authorization claims from the login moment. Role and
    // tenant membership are refreshed from the current database row so a
    // demotion, deactivation, or college move takes effect immediately.
    return {
      ...(payload as unknown as AuthUserPayload),
      id: authState.id,
      email: authState.email,
      role: authState.role,
      collegeId: authState.collegeId ?? null,
      isActive: authState.isActive,
    };
  } catch {
    return null;
  }
}

export async function authenticateJWT(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendResult(c, {
      success: false,
      message: errorMessages[errorCodes.unauthorized],
      code: errorCodes.unauthorized,
    });
  }

  const payload = await verifyToken(authHeader.slice(7));
  if (!payload) {
    return sendResult(c, {
      success: false,
      message: errorMessages[errorCodes.unauthorized],
      code: errorCodes.unauthorized,
    });
  }

  c.set('user', payload);
  await next();
}

// Sets c.get('user') when a valid token is present, but never rejects.
// Used on public endpoints that personalize output for signed-in users.
export async function optionalAuth(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const payload = await verifyToken(authHeader.slice(7));
    if (payload) c.set('user', payload);
  }
  await next();
}

export async function isAdmin(c: Context, next: Next) {
  const user = c.get('user') as AuthUserPayload | undefined;
  if (!user || (user.role !== 'ADMIN' && user.role !== 'MODERATOR' && user.role !== 'SUPER_ADMIN')) {
    return sendResult(c, {
      success: false,
      message: errorMessages[errorCodes.forbidden],
      code: errorCodes.forbidden,
    });
  }
  await next();
}

// Staff = anyone allowed to manage students of a college or problem creation.
const STAFF_ROLES = new Set(['ADMIN', 'MODERATOR', 'SUPER_ADMIN', 'COLLEGE_ADMIN', 'TEACHER', 'PROBLEM_SETTER']);

export async function isStaff(c: Context, next: Next) {
  const user = c.get('user') as AuthUserPayload | undefined;
  if (!user || !STAFF_ROLES.has(user.role)) {
    return sendResult(c, {
      success: false,
      message: errorMessages[errorCodes.forbidden],
      code: errorCodes.forbidden,
    });
  }
  await next();
}

// Content staff: super admins, college admins, teachers (no MODERATOR). Used
// for CPU-heavy / content-owning actions the platform owner scoped to exactly
// these roles — test-case generation and plagiarism scans.
const CONTENT_STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'COLLEGE_ADMIN', 'TEACHER']);

export async function isContentStaff(c: Context, next: Next) {
  const user = c.get('user') as AuthUserPayload | undefined;
  if (!user || !CONTENT_STAFF_ROLES.has(user.role)) {
    return sendResult(c, {
      success: false,
      message: errorMessages[errorCodes.forbidden],
      code: errorCodes.forbidden,
    });
  }
  await next();
}

// Back-compat alias — same role set.
export const canGenerateTestCases = isContentStaff;
