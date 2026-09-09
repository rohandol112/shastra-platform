import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  const hasGender = await knex.schema.hasColumn('users', 'gender');
  if (!hasGender) {
    await knex.schema.alterTable('users', (table) => {
      table.string('gender').nullable();
    });
  }

  const hasCollegeId = await knex.schema.hasColumn('problems', 'collegeId');
  if (!hasCollegeId) {
    await knex.schema.alterTable('problems', (table) => {
      table.uuid('collegeId').references('id').inTable('colleges').onDelete('SET NULL');
      table.index(['collegeId']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn('users', 'gender')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('gender');
    });
  }
  
  if (await knex.schema.hasColumn('problems', 'collegeId')) {
    await knex.schema.alterTable('problems', (table) => {
      table.dropColumn('collegeId');
    });
  }
}
