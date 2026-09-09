import type { Knex } from 'knex';

/**
 * Cross-instance lease table for the background sync.
 *
 * The cron's overlap guard was a module-level `let running = false`, which is
 * per-process. With two API replicas both running the scheduler, every user got
 * synced twice per tick: double the Gmail quota, double the Groq spend, and two
 * writers racing on the same rows.
 *
 * A lease (rather than an advisory lock) because it survives a hard crash: the
 * holder writes an expiry, and if the process dies without releasing, the lease
 * simply times out instead of wedging the lock forever on a dead session.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('sync_locks'))) {
    await knex.schema.createTable('sync_locks', (table) => {
      // The resource being locked, e.g. 'gmail-sync-cron'.
      table.string('name').primary();
      // Identifies the current holder, so only it can release the lease.
      table.string('holder').notNullable();
      table.timestamp('lockedAt').notNullable().defaultTo(knex.fn.now());
      table.timestamp('expiresAt').notNullable();
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('sync_locks');
}
