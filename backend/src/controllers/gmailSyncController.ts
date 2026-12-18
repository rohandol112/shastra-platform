import type { Context } from 'hono';
import { googleOAuthService } from '../services/googleOAuthService';
import { gmailSyncOrchestrator } from '../services/gmailSyncOrchestrator';
import emailRepository from '../repositories/emailRepository';
import calendarEventRepository from '../repositories/calendarEventRepository';
import { errorCodes, successMessages } from '../constants/messages';
import { env } from '../config/env';
import { sendResult } from '../types/response';
import { parseInput } from '../validations/authMappers';
import {
  listEmailsSchema,
  listEventsSchema,
  oauthCallbackSchema,
} from '../validations/gmailSyncValidation';
import { fail, ok } from '../types/serviceResult';

// ── OAuth endpoints ─────────────────────────────────────────────────

export async function getAuthUrl(c: Context) {
  const user = c.get('user');
  const result = googleOAuthService.getAuthUrl(user?.id);
  return sendResult(c, result);
}

/**
 * Was the callback reached by Google redirecting the *browser* here (as opposed
 * to the SPA fetching it with the code it received itself)? Only then do we
 * answer with a redirect instead of JSON.
 */
function isBrowserNavigation(c: Context): boolean {
  const accept = c.req.header('accept') || '';
  // fetch() from the SPA sends `Accept: application/json`; a real navigation
  // leads with text/html. Checking `includes` alone matched `*/*` clients too.
  return accept.includes('text/html') && !accept.startsWith('application/json');
}

function redirectToFrontend(c: Context, params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  return c.redirect(`${env.appUrl}/oauth/callback?${search.toString()}`);
}

export async function oauthCallback(c: Context) {
  const query = c.req.query();

  // The user hit "Cancel" on the consent screen, or Google refused: there is no
  // `code` at all, only `error`. Previously this fell through to a validation
  // 400 that the browser rendered as raw JSON.
  if (query.error) {
    const message =
      query.error === 'access_denied'
        ? 'Google access was denied. Please approve the requested permissions to connect.'
        : `Google returned an error: ${query.error}`;
    if (isBrowserNavigation(c)) {
      return redirectToFrontend(c, { success: 'false', error: message });
    }
    return sendResult(c, fail(errorCodes.gmailSyncFailed, message));
  }

  const parsed = parseInput(oauthCallbackSchema, query);
  if (!parsed.ok) {
    if (isBrowserNavigation(c)) {
      return redirectToFrontend(c, {
        success: 'false',
        error: 'Google did not return an authorization code.',
      });
    }
    return sendResult(c, parsed.result);
  }

  const user = c.get('user');
  const result = await googleOAuthService.handleCallback(
    parsed.data.code,
    user?.id,
    parsed.data.state,
  );

  if (isBrowserNavigation(c)) {
    // ServiceResult's discriminant is `success`, not `ok` — reading `result.ok`
    // was always undefined, so every browser round-trip reported failure even
    // when the account had just been connected successfully.
    if (result.success) {
      const data = (result.data ?? {}) as any;
      // Only present on the public sign-in path (`data.user` — see publicUser()
      // in googleOAuthService); an authenticated user linking an existing
      // account has no fresh `user` object here; /auth/status carries the name
      // on every later page load regardless.
      return redirectToFrontend(c, {
        success: 'true',
        token: data.token,
        email: data.googleEmail,
        firstName: data.user?.firstName ?? undefined,
      });
    }
    return redirectToFrontend(c, { success: 'false', error: result.message });
  }

  return sendResult(c, result, successMessages.gmailConnected);
}

export async function disconnect(c: Context) {
  const user = c.get('user');
  const result = await googleOAuthService.disconnect(user.id);
  return sendResult(c, result, successMessages.gmailDisconnected);
}

export async function getConnectionStatus(c: Context) {
  const user = c.get('user');
  if (!user) {
    return sendResult(
      c,
      ok({ connected: false, googleEmail: null }),
      successMessages.syncStatusFetched,
    );
  }
  const result = await googleOAuthService.getStatus(user.id);
  return sendResult(c, result, successMessages.syncStatusFetched);
}

// ── Sync endpoint ───────────────────────────────────────────────────

export async function triggerSync(c: Context) {
  const user = c.get('user');
  const result = await gmailSyncOrchestrator.syncForUser(user.id);
  return sendResult(c, result, successMessages.calendarSynced);
}

// ── Email list ──────────────────────────────────────────────────────

export async function listEmails(c: Context) {
  const query = c.req.query();
  const parsed = parseInput(listEmailsSchema, query);
  if (!parsed.ok) return sendResult(c, parsed.result);

  const user = c.get('user');
  const { page, limit, isRelevant, parsed: parsedFilter } = parsed.data;

  const result = await emailRepository.findByUser(user.id, {
    page,
    limit,
    isRelevant: isRelevant === 'true' ? true : isRelevant === 'false' ? false : undefined,
    parsed: parsedFilter === 'true' ? true : parsedFilter === 'false' ? false : undefined,
  });

  return sendResult(c, ok(result), successMessages.emailsFetched);
}

// ── Event list ──────────────────────────────────────────────────────

export async function listEvents(c: Context) {
  const query = c.req.query();
  const parsed = parseInput(listEventsSchema, query);
  if (!parsed.ok) return sendResult(c, parsed.result);

  const user = c.get('user');
  const { page, limit, synced, upcoming } = parsed.data;

  const result = await calendarEventRepository.findByUser(user.id, {
    page,
    limit,
    synced: synced === 'true' ? true : synced === 'false' ? false : undefined,
    upcoming: upcoming === 'true',
  });

  return sendResult(c, ok(result), successMessages.eventsFetched);
}

// ── Stats ───────────────────────────────────────────────────────────

export async function getSyncStats(c: Context) {
  const user = c.get('user');

  const emailStats = await emailRepository.getStats(user.id);
  const eventStats = await calendarEventRepository.getEventStats(user.id);

  return sendResult(
    c,
    ok({ emails: emailStats, events: eventStats }),
    successMessages.syncStatsFetched,
  );
}
