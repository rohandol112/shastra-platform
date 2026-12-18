import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  const hasTable = await knex.schema.hasTable('media_assets');
  if (hasTable) {
    // 1. owner_user_id NOT NULL constraint
    await knex.raw(`ALTER TABLE media_assets ALTER COLUMN owner_user_id SET NOT NULL`);

    // 2. purpose check constraint ('avatar', 'problem_image')
    await knex.raw(`
      ALTER TABLE media_assets 
      ADD CONSTRAINT media_assets_purpose_check 
      CHECK (purpose IN ('avatar', 'problem_image'))
    `);

    // 3. size check constraint (> 0 AND <= 204800)
    await knex.raw(`
      ALTER TABLE media_assets 
      ADD CONSTRAINT media_assets_size_check 
      CHECK (size > 0 AND size <= 204800)
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  const hasTable = await knex.schema.hasTable('media_assets');
  if (hasTable) {
    await knex.raw(`ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_size_check`);
    await knex.raw(`ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_purpose_check`);
    await knex.raw(`ALTER TABLE media_assets ALTER COLUMN owner_user_id DROP NOT NULL`);
  }
}
