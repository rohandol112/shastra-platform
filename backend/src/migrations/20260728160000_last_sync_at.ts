import type { Knex } from 'knex';

/**
 * Timestamp of the last sync attempt, backing the manual-sync throttle.
 *
 * POST /sync had no rate limit of any kind: a client in a retry loop could
 * exhaust the Gmail quota and the Groq budget within minutes. Storing the
 * timestamp (rather than counting in memory) means the limit still holds when
 * more than one instance is serving traffic.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn('google_tokens', 'lastSyncAt'))) {
    await knex.schema.alterTable('google_tokens', (table) => {
      table.timestamp('lastSyncAt');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn('google_tokens', 'lastSyncAt')) {
    await knex.schema.alterTable('google_tokens', (table) => {
      table.dropColumn('lastSyncAt');
    });
  }
}
