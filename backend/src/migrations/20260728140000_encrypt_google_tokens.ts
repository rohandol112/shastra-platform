import type { Knex } from 'knex';
import { encryptSecret, isEncrypted } from '../utils/crypto';

/**
 * Encrypt Google tokens already sitting in the table as plaintext.
 *
 * `refreshToken` grants long-lived read access to a real mailbox and cannot be
 * revoked from our side, so it must not survive in a backup, snapshot or
 * read-replica in readable form. New writes are encrypted by the repository;
 * this backfills what is already there.
 *
 * Idempotent: rows already carrying the `v1:` prefix are skipped, so a re-run
 * (or a partial failure) cannot double-encrypt and destroy a token.
 */
export async function up(knex: Knex): Promise<void> {
  const rows = await knex('google_tokens').select('id', 'accessToken', 'refreshToken');

  let encrypted = 0;
  for (const row of rows) {
    const patch: Record<string, string | null> = {};

    if (row.refreshToken && !isEncrypted(row.refreshToken)) {
      patch.refreshToken = encryptSecret(row.refreshToken);
    }
    if (row.accessToken && !isEncrypted(row.accessToken)) {
      patch.accessToken = encryptSecret(row.accessToken);
    }

    if (Object.keys(patch).length > 0) {
      await knex('google_tokens').where({ id: row.id }).update(patch);
      encrypted++;
    }
  }

  // eslint-disable-next-line no-console
  console.log(`[migration] encrypted tokens for ${encrypted}/${rows.length} google_tokens row(s)`);
}

/**
 * Deliberately not reversible.
 *
 * Rolling back would mean writing every refresh token back to the database in
 * plaintext — turning a schema rollback into a silent security regression. If
 * the ciphertext is ever genuinely unreadable (key lost), the correct recovery
 * is to delete the rows and have users reconnect, not to restore plaintext.
 */
export async function down(): Promise<void> {
  // eslint-disable-next-line no-console
  console.log('[migration] token encryption is not reversible by design; leaving data encrypted');
}
