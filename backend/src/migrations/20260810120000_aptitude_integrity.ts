import type { Knex } from 'knex';

/** Aligns the aptitude repository with the tables created by the original
 * engine migration and adds the database invariant for one live attempt. */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('aptitude_tests')) {
    const hasAllowRetake = await knex.schema.hasColumn('aptitude_tests', 'allowRetake');
    const hasMaxAttempts = await knex.schema.hasColumn('aptitude_tests', 'maxAttempts');
    if (!hasAllowRetake || !hasMaxAttempts) {
      await knex.schema.alterTable('aptitude_tests', (table) => {
        if (!hasAllowRetake) table.boolean('allowRetake').notNullable().defaultTo(false);
        if (!hasMaxAttempts) table.integer('maxAttempts').notNullable().defaultTo(1);
      });
    }
  }

  if (await knex.schema.hasTable('aptitude_options')) {
    const hasImageMediaId = await knex.schema.hasColumn('aptitude_options', 'imageMediaId');
    const hasImageUrl = await knex.schema.hasColumn('aptitude_options', 'imageUrl');
    if (!hasImageMediaId || !hasImageUrl) {
      await knex.schema.alterTable('aptitude_options', (table) => {
        if (!hasImageMediaId) table.uuid('imageMediaId').nullable();
        if (!hasImageUrl) table.text('imageUrl').nullable();
      });
    }
  }

  if (await knex.schema.hasTable('aptitude_attempts')) {
    await knex.raw(
      `CREATE UNIQUE INDEX IF NOT EXISTS aptitude_one_active_attempt
       ON aptitude_attempts ("testId", "userId")
       WHERE status = 'IN_PROGRESS'`
    );
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS aptitude_one_active_attempt');

  if (await knex.schema.hasTable('aptitude_options')) {
    const hasImageMediaId = await knex.schema.hasColumn('aptitude_options', 'imageMediaId');
    const hasImageUrl = await knex.schema.hasColumn('aptitude_options', 'imageUrl');
    if (hasImageMediaId || hasImageUrl) {
      await knex.schema.alterTable('aptitude_options', (table) => {
        if (hasImageMediaId) table.dropColumn('imageMediaId');
        if (hasImageUrl) table.dropColumn('imageUrl');
      });
    }
  }

  if (await knex.schema.hasTable('aptitude_tests')) {
    const hasAllowRetake = await knex.schema.hasColumn('aptitude_tests', 'allowRetake');
    const hasMaxAttempts = await knex.schema.hasColumn('aptitude_tests', 'maxAttempts');
    if (hasAllowRetake || hasMaxAttempts) {
      await knex.schema.alterTable('aptitude_tests', (table) => {
        if (hasAllowRetake) table.dropColumn('allowRetake');
        if (hasMaxAttempts) table.dropColumn('maxAttempts');
      });
    }
  }
}
