import type { Knex } from 'knex';

/**
 * Make AI-extraction failures retryable.
 *
 * The pipeline set `parsed = true` on *any* parse exception, to avoid retrying a
 * hopeless email forever. But that treats a transient fault — a missing
 * GROQ_API_KEY, a rate limit, a 5xx, a dropped connection — as a permanent
 * verdict: the email is marked done with `eventData = null` and can never be
 * looked at again, even after the underlying problem is fixed.
 *
 * Recording attempts instead lets a failure be retried a bounded number of times
 * and keeps the reason visible.
 */
export async function up(knex: Knex): Promise<void> {
  const hasAttempts = await knex.schema.hasColumn('scanned_emails', 'parseAttempts');
  const hasError = await knex.schema.hasColumn('scanned_emails', 'parseError');

  if (!hasAttempts || !hasError) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      if (!hasAttempts) table.integer('parseAttempts').notNullable().defaultTo(0);
      if (!hasError) table.text('parseError');
    });
  }

  // Re-queue everything poisoned by the old behaviour. The signature is exact:
  // `parsed = true` with no extracted data AND zero tokens billed means the Groq
  // call threw before returning — a real call always reports token usage, even
  // when it rejects the email as low-confidence.
  const requeued = await knex('scanned_emails')
    .where({ parsed: true, groqTokensUsed: 0 })
    .whereNull('eventData')
    .update({ parsed: false });

  if (requeued > 0) {
    // eslint-disable-next-line no-console
    console.log(`[migration] re-queued ${requeued} email(s) whose AI extraction had failed`);
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn('scanned_emails', 'parseAttempts')) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      table.dropColumn('parseAttempts');
    });
  }
  if (await knex.schema.hasColumn('scanned_emails', 'parseError')) {
    await knex.schema.alterTable('scanned_emails', (table) => {
      table.dropColumn('parseError');
    });
  }
}
