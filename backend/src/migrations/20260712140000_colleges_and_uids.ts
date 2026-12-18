import type { Knex } from 'knex';

// Multi-tenant college support:
// - colleges table (created by the super admin)
// - users.collegeId — which college a user belongs to
// - users.uid — the college-issued student id; used as the login username
// Roles gain COLLEGE_ADMIN and TEACHER (role is a plain string column).

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('colleges'))) {
    await knex.schema.createTable('colleges', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.string('name').notNullable();
      table.string('code').unique().notNullable(); // short slug, e.g. "tcet"
      table.boolean('isActive').defaultTo(true);
      table.uuid('createdBy').references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());
    });
  }

  const hasCollegeId = await knex.schema.hasColumn('users', 'collegeId');
  const hasUid = await knex.schema.hasColumn('users', 'uid');
  if (!hasCollegeId || !hasUid) {
    await knex.schema.alterTable('users', (table) => {
      if (!hasCollegeId) {
        table.uuid('collegeId').references('id').inTable('colleges').onDelete('SET NULL');
        table.index(['collegeId']);
      }
      if (!hasUid) {
        table.string('uid');
      }
    });
  }

  // A student uid must be unique within its college (NULLs are exempt).
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS users_college_uid_unique
     ON users ("collegeId", uid)
     WHERE uid IS NOT NULL AND "collegeId" IS NOT NULL`
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS users_college_uid_unique');
  if (await knex.schema.hasColumn('users', 'uid')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('uid');
    });
  }
  if (await knex.schema.hasColumn('users', 'collegeId')) {
    await knex.schema.alterTable('users', (table) => {
      table.dropColumn('collegeId');
    });
  }
  await knex.schema.dropTableIfExists('colleges');
}
