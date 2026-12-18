import { google } from 'googleapis';
import { sign } from 'hono/jwt';
import { env } from '../config/env';
import googleTokenRepository from '../repositories/googleTokenRepository';
import userRepository from '../repositories/userRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import { logger } from '../utils/logger';

const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marker used by the `state` param when nobody is signed in yet. */
export const PUBLIC_LOGIN_STATE = 'public_login';

/**
 * Thrown by getAccessToken when Google has permanently rejected the stored
 * refresh token (revoked in the Google account, expired, or client changed).
 * The token row is deleted first, so the caller should surface
 * GMAIL_NOT_CONNECTED and let the user re-consent.
 */
export class GoogleReauthRequiredError extends Error {
  constructor(message = 'Google authorization expired. Please reconnect your Google account.') {
    super(message);
    this.name = 'GoogleReauthRequiredError';
  }
}

function createOAuth2Client() {
  return new google.auth.OAuth2(
    env.googleClientId,
    env.googleClientSecret,
    env.googleRedirectUri,
  );
}

/**
 * Google signals a dead refresh token with `invalid_grant` (and, for a client
 * whose credentials were rotated, `unauthorized_client`). Both mean the same
 * thing for us: the stored token can never work again, so retrying is pointless.
 */
function isPermanentAuthFailure(err: unknown): boolean {
  const e = err as any;
  const code = e?.response?.data?.error ?? e?.error ?? '';
  const desc = `${code} ${e?.message ?? ''}`.toLowerCase();
  return desc.includes('invalid_grant') || desc.includes('unauthorized_client') || desc.includes('invalid_token');
}

function publicUser(user: any) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    phone: user.phone ?? null,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    role: user.role,
    isActive: user.isActive,
    isVerified: user.isVerified,
    collegeId: user.collegeId ?? null,
    uid: user.uid ?? null,
  };
}

async function issueToken(user: any): Promise<string> {
  return sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      collegeId: user.collegeId ?? null,
      exp: Math.floor(Date.now() / 1000) + env.jwtExpiresInSeconds,
    },
    env.jwtSecret
  );
}

export const googleOAuthService = {
  /**
   * Generate the Google consent URL.
   * Public endpoint — no pre-existing Bearer token required.
   *
   * The caller's userId (when signed in) is round-tripped through `state`,
   * because Google's redirect back to us carries no Authorization header —
   * `state` is the only way the callback can know which account to link.
   */
  getAuthUrl(userId?: string): ServiceResult<{ url: string }> {
    if (!env.googleConfigured) {
      return fail(
        errorCodes.gmailSyncFailed,
        'Google OAuth is not configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI).'
      );
    }

    const client = createOAuth2Client();
    const url = client.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
      // Required: without it Google only returns a refresh_token on the very
      // first consent ever granted, so a re-connect would silently have none.
      prompt: 'consent',
      include_granted_scopes: true,
      state: userId && UUID_RE.test(userId) ? userId : PUBLIC_LOGIN_STATE,
    });
    return ok({ url });
  },

  /**
   * Universal OAuth Callback Handler:
   * - If a userId is known (Bearer token on the request, or carried in `state`),
   *   links the Google account to that existing platform user.
   * - Otherwise this is a public Google Sign-In: log in / register the user and
   *   return `{ token, user }` alongside the linked Google email.
   */
  async handleCallback(
    code: string,
    currentUserId?: string,
    stateUserId?: string,
  ): Promise<ServiceResult<unknown>> {
    if (!env.googleConfigured) {
      return fail(errorCodes.gmailSyncFailed, 'Google OAuth is not configured on the server.');
    }

    const client = createOAuth2Client();

    // The authorization code is single-use and short-lived; a refresh, a
    // double-submit, or a stale tab all land here. Fail as a handled result
    // rather than an unhandled throw that becomes a bare 500.
    let tokens;
    try {
      ({ tokens } = await client.getToken(code));
    } catch (err) {
      const detail = (err as any)?.response?.data?.error_description ?? (err as Error)?.message ?? 'unknown error';
      logger.warn({ err: detail }, 'Google authorization code exchange failed');
      return fail(
        errorCodes.gmailSyncFailed,
        `Google rejected the authorization code (${detail}). Please start the connection again.`
      );
    }

    // Decode the ID token to get Google profile info.
    let googlePayload: any = null;
    if (tokens.id_token) {
      try {
        const ticket = await client.verifyIdToken({
          idToken: tokens.id_token,
          audience: env.googleClientId,
        });
        googlePayload = ticket.getPayload();
      } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Google ID token verification failed');
        return fail(errorCodes.gmailSyncFailed, 'Could not verify the identity token returned by Google.');
      }
    }

    const googleEmail = (googlePayload?.email ?? '').toLowerCase();
    const googleId = googlePayload?.sub ?? '';
    const firstName = googlePayload?.given_name ?? null;
    const lastName = googlePayload?.family_name ?? null;
    const avatar = googlePayload?.picture ?? null;
    const expiresAt = tokens.expiry_date ? new Date(tokens.expiry_date) : null;

    // `state` is the only channel that survives Google's browser redirect, so
    // it — not just the (usually absent) Bearer token — decides linking vs login.
    let targetUserId =
      currentUserId && UUID_RE.test(currentUserId)
        ? currentUserId
        : stateUserId && stateUserId !== PUBLIC_LOGIN_STATE && UUID_RE.test(stateUserId)
          ? stateUserId
          : undefined;

    // Google omits refresh_token when it has already issued one for this
    // client+user and consent was auto-approved. Reuse the stored one instead
    // of failing an otherwise valid connection.
    let refreshToken = tokens.refresh_token ?? null;

    let issuedUser: any = null;

    if (!targetUserId) {
      // ── Public Google Sign-In / Registration ─────────────────────────
      if (!googleEmail) {
        return fail(errorCodes.gmailSyncFailed, 'Could not retrieve email from Google ID token.');
      }

      let user = (await userRepository.findByCredentials('email', googleEmail)) as any;

      if (!user && googleId) {
        user = (await userRepository.findByCredentials('providerId', googleId)) as any;
      }

      if (!user) {
        user = await userRepository.create({
          email: googleEmail,
          username: await generateUniqueUsername(googleEmail),
          firstName,
          lastName,
          avatar,
          provider: 'GOOGLE',
          providerId: googleId,
          role: 'USER',
          isActive: true,
          isVerified: true,
        });
      }

      if (!user?.id) {
        return fail(errorCodes.gmailSyncFailed, 'Failed to resolve or create platform user.');
      }
      if (user.isActive === false) {
        return fail(errorCodes.accountDisabled, errorMessages[errorCodes.accountDisabled]);
      }

      targetUserId = user.id as string;
      issuedUser = user;
    }

    if (!refreshToken) {
      const existing = await googleTokenRepository.findByUserId(targetUserId!);
      refreshToken = existing?.refreshToken ?? null;
    }

    if (!refreshToken) {
      return fail(
        errorCodes.gmailSyncFailed,
        'Google did not return a refresh token. Remove this app at https://myaccount.google.com/permissions and connect again.'
      );
    }

    await googleTokenRepository.upsert(targetUserId!, {
      googleEmail: googleEmail || 'unknown',
      googleUserId: googleId || null,
      accessToken: tokens.access_token ?? null,
      refreshToken,
      scopes: SCOPES,
      tokenExpiresAt: expiresAt,
    });

    if (issuedUser) {
      const token = await issueToken(issuedUser);
      return ok(
        { token, user: publicUser(issuedUser), googleEmail, connected: true },
        'Successfully logged in with Google.'
      );
    }

    return ok({ googleEmail, connected: true }, 'Gmail account connected successfully.');
  },

  /**
   * Return a usable access token, refreshing via the stored refresh token when
   * the cached one is expired or about to expire.
   */
  async getAccessToken(userId: string): Promise<string> {
    const row = await googleTokenRepository.findByUserId(userId);
    if (!row) throw new GoogleReauthRequiredError('Gmail not connected');

    const bufferMs = 2 * 60 * 1000;
    if (row.accessToken && row.tokenExpiresAt && new Date(row.tokenExpiresAt).getTime() > Date.now() + bufferMs) {
      return row.accessToken;
    }

    const client = createOAuth2Client();
    client.setCredentials({ refresh_token: row.refreshToken });

    let credentials;
    try {
      ({ credentials } = await client.refreshAccessToken());
    } catch (err) {
      if (isPermanentAuthFailure(err)) {
        // The refresh token is dead for good. Drop it so the user is prompted
        // to reconnect instead of the cron retrying forever every N minutes.
        logger.warn({ userId }, 'Google refresh token permanently rejected; clearing stored credentials');
        await googleTokenRepository.deleteByUserId(userId);
        throw new GoogleReauthRequiredError();
      }
      throw err;
    }

    if (!credentials.access_token) {
      throw new GoogleReauthRequiredError('Google returned no access token.');
    }

    const newExpiry = credentials.expiry_date ? new Date(credentials.expiry_date) : new Date(Date.now() + 3600_000);

    await googleTokenRepository.updateAccessToken(userId, credentials.access_token, newExpiry);
    return credentials.access_token;
  },

  async getStatus(
    userId: string
  ): Promise<ServiceResult<{ connected: boolean; googleEmail: string | null; firstName: string | null; lastName: string | null }>> {
    // Sourced from `users`, not the Google token row: it's set once at account
    // creation and outlives a disconnect/reconnect, so a name keeps showing up
    // on every status poll — not just in the one-shot OAuth redirect.
    const [row, user] = await Promise.all([
      googleTokenRepository.findByUserId(userId),
      userRepository.findNameById(userId),
    ]);
    return ok({
      connected: !!row,
      googleEmail: row?.googleEmail ?? null,
      firstName: user?.firstName ?? null,
      lastName: user?.lastName ?? null,
    });
  },

  async disconnect(userId: string): Promise<ServiceResult<undefined>> {
    const row = await googleTokenRepository.findByUserId(userId);
    if (!row) return fail(errorCodes.gmailNotConnected, errorMessages[errorCodes.gmailNotConnected]);

    try {
      // revokeCredentials() revokes `credentials.access_token`, which we never
      // set here — it would throw "No access token to revoke". Revoking the
      // refresh token explicitly invalidates the whole grant.
      await createOAuth2Client().revokeToken(row.refreshToken);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'Google token revocation failed (non-fatal)');
    }

    await googleTokenRepository.deleteByUserId(userId);
    return ok(undefined);
  },
};

/** Derive a username from the Google email that doesn't collide with an existing one. */
async function generateUniqueUsername(googleEmail: string): Promise<string> {
  const base = googleEmail.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'user';
  let username = base;

  for (let attempt = 0; attempt < 5; attempt++) {
    if (!(await userRepository.findByCredentials('username', username))) return username;
    username = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
  }

  // Timestamp suffix is collision-free enough to end the loop deterministically.
  return `${base}${Date.now().toString().slice(-8)}`;
}
