import type { Knex } from 'knex';

/**
 * Keep token accounting for audit and observability, but let the assistant use
 * a per-response cap without exhausting a small per-sitting quota. Existing
 * rows default to the old enforced behavior until the assistant explicitly
 * opts into its configured mode.
 */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('ai_chat_sessions') && !(await knex.schema.hasColumn('ai_chat_sessions', 'budgetEnforced'))) {
    await knex.schema.table('ai_chat_sessions', (table) => {
      table.boolean('budgetEnforced').notNullable().defaultTo(true);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('ai_chat_sessions') && await knex.schema.hasColumn('ai_chat_sessions', 'budgetEnforced')) {
    await knex.schema.table('ai_chat_sessions', (table) => table.dropColumn('budgetEnforced'));
  }
}
