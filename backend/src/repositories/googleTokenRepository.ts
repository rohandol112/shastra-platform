import db from '../config/db';
import { v4 as uuidv4 } from 'uuid';
import { ensureEncrypted, tryDecrypt } from '../utils/crypto';

export interface GoogleTokenRow {
  id: string;
  userId: string;
  googleEmail: string;
  /** Google's stable subject id (`sub`) — survives the user renaming their address. */
  googleUserId: string | null;
  accessToken: string | null;
  refreshToken: string;
  scopes: string[];
  tokenExpiresAt: Date | null;
  /** Last sync attempt — drives the manual-sync throttle. */
  lastSyncAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Tokens are encrypted at rest (see utils/crypto). Decryption happens here, at
 * the repository boundary, so every caller keeps receiving plain values and no
 * service needs to know storage is encrypted.
 */
function decryptRow<T extends GoogleTokenRow | undefined>(row: T): T {
  if (!row) return row;
  return {
    ...row,
    accessToken: tryDecrypt(row.accessToken),
    // A refresh token that fails to decrypt is unusable; surfacing '' rather
    // than a corrupt string makes the caller treat it as "not connected"
    // instead of sending garbage to Google.
    refreshToken: tryDecrypt(row.refreshToken) ?? '',
  };
}

export class GoogleTokenRepository {
  async findByUserId(userId: string): Promise<GoogleTokenRow | null> {
    const { rows } = await db.raw(
      `SELECT * FROM google_tokens WHERE "userId" = ? LIMIT 1`,
      [userId]
    );
    return rows.length > 0 ? decryptRow(rows[0]) : null;
  }

  /**
   * Insert or update the token row for a user. ON CONFLICT on the unique
   * userId column triggers an UPDATE of the mutable fields.
   */
  async upsert(userId: string, data: {
    googleEmail: string;
    googleUserId?: string | null;
    accessToken?: string | null;
    refreshToken: string;
    scopes?: string[];
    tokenExpiresAt?: Date | null;
  }): Promise<GoogleTokenRow> {
    const id = uuidv4();
    const scopes = data.scopes ?? [];
    // Build the text[] from a JSON array rather than hand-rolling `{a,b}`:
    // a scope containing a comma, brace, quote or space would otherwise be
    // silently mangled or break the array literal outright.
    const { rows } = await db.raw(
      `INSERT INTO google_tokens (id, "userId", "googleEmail", "googleUserId", "accessToken", "refreshToken", scopes, "tokenExpiresAt")
       VALUES (?, ?, ?, ?, ?, ?, ARRAY(SELECT jsonb_array_elements_text(?::jsonb)), ?)
       ON CONFLICT ("userId") DO UPDATE SET
         "googleEmail"    = EXCLUDED."googleEmail",
         "googleUserId"   = COALESCE(EXCLUDED."googleUserId", google_tokens."googleUserId"),
         "accessToken"    = EXCLUDED."accessToken",
         "refreshToken"   = EXCLUDED."refreshToken",
         scopes           = EXCLUDED.scopes,
         "tokenExpiresAt" = EXCLUDED."tokenExpiresAt",
         "updatedAt"      = NOW()
       RETURNING *`,
      [id, userId, data.googleEmail, data.googleUserId ?? null, ensureEncrypted(data.accessToken ?? null), ensureEncrypted(data.refreshToken), JSON.stringify(scopes), data.tokenExpiresAt ?? null]
    );
    return decryptRow(rows[0]);
  }

  /** Update just the cached access token and its expiry. */
  async updateAccessToken(userId: string, accessToken: string, expiresAt: Date): Promise<void> {
    await db.raw(
      `UPDATE google_tokens SET "accessToken" = ?, "tokenExpiresAt" = ?, "updatedAt" = NOW() WHERE "userId" = ?`,
      [ensureEncrypted(accessToken), expiresAt, userId]
    );
  }

  async deleteByUserId(userId: string): Promise<void> {
    await db.raw(`DELETE FROM google_tokens WHERE "userId" = ?`, [userId]);
  }

  /**
   * Seconds since this user's last sync started, or null if never.
   * Computed by Postgres, so it can't be skewed by clock drift between replicas.
   */
  async secondsSinceLastSync(userId: string): Promise<number | null> {
    const { rows } = await db.raw(
      `SELECT EXTRACT(EPOCH FROM (NOW() - "lastSyncAt")) AS secs
       FROM google_tokens WHERE "userId" = ? AND "lastSyncAt" IS NOT NULL`,
      [userId]
    );
    return rows.length > 0 ? Number(rows[0].secs) : null;
  }

  /** Stamp the start of a sync — the throttle in step 0b reads this. */
  async markSyncStarted(userId: string): Promise<void> {
    await db.raw(`UPDATE google_tokens SET "lastSyncAt" = NOW() WHERE "userId" = ?`, [userId]);
  }

  /** All users who have a valid refresh token (for background cron). */
  async findAllConnected(): Promise<GoogleTokenRow[]> {
    const { rows } = await db.raw(
      `SELECT * FROM google_tokens WHERE "refreshToken" IS NOT NULL`
    );
    return rows.map(decryptRow);
  }
}

export default new GoogleTokenRepository();