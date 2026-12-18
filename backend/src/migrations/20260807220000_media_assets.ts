import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // Create media_assets table
  const hasMediaAssets = await knex.schema.hasTable('media_assets');
  if (!hasMediaAssets) {
    await knex.schema.createTable('media_assets', (table) => {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.string('storage_key').unique().notNullable();
      table.string('purpose').notNullable(); // 'avatar' | 'problem_image'
      table.string('mime_type').notNullable();
      table.integer('size').notNullable();
      table.uuid('owner_user_id').references('id').inTable('users').onDelete('CASCADE');
      table.timestamp('created_at').defaultTo(knex.fn.now()).notNullable();
    });
  }

  // Add avatar_media_id to users if missing
  const hasUsers = await knex.schema.hasTable('users');
  if (hasUsers) {
    const hasAvatarCol = await knex.schema.hasColumn('users', 'avatar_media_id');
    if (!hasAvatarCol) {
      await knex.schema.table('users', (table) => {
        table.uuid('avatar_media_id').nullable().references('id').inTable('media_assets').onDelete('SET NULL');
      });
    }
  }

  // Add image_media_id to aptitude_questions if missing
  const hasAptitudeQuestions = await knex.schema.hasTable('aptitude_questions');
  if (hasAptitudeQuestions) {
    const hasImageCol = await knex.schema.hasColumn('aptitude_questions', 'image_media_id');
    if (!hasImageCol) {
      await knex.schema.table('aptitude_questions', (table) => {
        table.uuid('image_media_id').nullable().references('id').inTable('media_assets').onDelete('SET NULL');
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  const hasAptitudeQuestions = await knex.schema.hasTable('aptitude_questions');
  if (hasAptitudeQuestions) {
    const hasImageCol = await knex.schema.hasColumn('aptitude_questions', 'image_media_id');
    if (hasImageCol) {
      await knex.schema.table('aptitude_questions', (table) => {
        table.dropColumn('image_media_id');
      });
    }
  }

  const hasUsers = await knex.schema.hasTable('users');
  if (hasUsers) {
    const hasAvatarCol = await knex.schema.hasColumn('users', 'avatar_media_id');
    if (hasAvatarCol) {
      await knex.schema.table('users', (table) => {
        table.dropColumn('avatar_media_id');
      });
    }
  }

  await knex.schema.dropTableIfExists('media_assets');
}
