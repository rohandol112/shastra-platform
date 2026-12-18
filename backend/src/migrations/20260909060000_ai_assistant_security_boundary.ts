import type { Knex } from 'knex';

/** Persist the assessment AI provider pin independently of token reservations. */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('ai_chat_sessions'))) return;

  const hasProvider = await knex.schema.hasColumn('ai_chat_sessions', 'activeProvider');
  const hasConfigVersion = await knex.schema.hasColumn('ai_chat_sessions', 'configVersion');
  if (!hasProvider || !hasConfigVersion) {
    await knex.schema.table('ai_chat_sessions', (table) => {
      if (!hasProvider) table.string('activeProvider').nullable();
      if (!hasConfigVersion) table.string('configVersion').nullable();
    });
  }

  // Older prototype rows stored "provider/model" in activeModel. Preserve
  // that pin rather than silently changing an in-progress candidate session.
  await knex.raw(`
    UPDATE ai_chat_sessions
    SET "activeProvider" = split_part("activeModel", '/', 1),
        "activeModel" = substring("activeModel" from position('/' in "activeModel") + 1)
    WHERE "activeProvider" IS NULL
      AND "activeModel" LIKE '%/%'
      AND position('/' in "activeModel") > 1
  `);
}

export async function down(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('ai_chat_sessions'))) return;
  const columns: string[] = [];
  if (await knex.schema.hasColumn('ai_chat_sessions', 'activeProvider')) columns.push('activeProvider');
  if (await knex.schema.hasColumn('ai_chat_sessions', 'configVersion')) columns.push('configVersion');
  if (columns.length > 0) {
    await knex.schema.table('ai_chat_sessions', (table) => columns.forEach((column) => table.dropColumn(column)));
  }
}
