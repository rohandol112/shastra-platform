import type { Knex } from 'knex';

/**
 * Ties stored mail to the Google account it was actually fetched from.
 *
 * `scanned_emails` was keyed only by the platform `userId`. That is ambiguous the
 * moment a user disconnects one Google account and connects another: both
 * mailboxes' messages land in the same rows with nothing to tell them apart, and
 * a Gmail `messageId` is only unique *within* a mailbox, so ids from two accounts
 * can legitimately collide.
 *
 * Storing the Google subject id (the stable OAuth `sub`, which survives the user
 * renaming their Gmail address) plus the address itself makes every row
 * self-describing: which Google account, which message.
 */
export async function up(knex: Knex): Promise<void> {
  // ── google_tokens: remember *who* the grant belongs to on Google's side ──
  if (!(await knex.schema.hasColumn('google_tokens', 'googleUserId'))) {
    await knex.schema.alterTable('google_tokens', (table) => {
      table.string('googleUserId');
      table.index(['googleUserId']);
    });
  }

  // ── scanned_emails: provenance of each message ──────────────────────────
  const hasGoogleUserId = await knex.schema.hasColumn('scanned_emails', 'googleUserId');
  const hasGoogleEmail = await knex.schema.hasColumn('scanned_emails', 'googleEmail');

  if (!hasGoogleUserId || !hasGoogleEmail) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      if (!hasGoogleUserId) table.string('googleUserId');
      if (!hasGoogleEmail) table.string('googleEmail');
    });
  }

  // Lookup path for "every message belonging to this Google account".
  await knex.raw(
    `CREATE INDEX IF NOT EXISTS scanned_emails_google_user_idx
     ON scanned_emails ("googleUserId", "receivedAt" DESC)`
  );

  // Guards against the same Gmail message being stored twice for one mailbox.
  // Partial, so the pre-existing rows (which have no googleUserId yet) are exempt
  // rather than blocking the migration.
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS scanned_emails_google_message_unique
     ON scanned_emails ("googleUserId", "messageId")
     WHERE "googleUserId" IS NOT NULL`
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS scanned_emails_google_message_unique');
  await knex.raw('DROP INDEX IF EXISTS scanned_emails_google_user_idx');

  if (await knex.schema.hasColumn('scanned_emails', 'googleUserId')) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      table.dropColumn('googleUserId');
    });
  }
  if (await knex.schema.hasColumn('scanned_emails', 'googleEmail')) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      table.dropColumn('googleEmail');
    });
  }
  if (await knex.schema.hasColumn('google_tokens', 'googleUserId')) {
    await knex.schema.alterTable('google_tokens', (table) => {
      table.dropColumn('googleUserId');
    });
  }
}
