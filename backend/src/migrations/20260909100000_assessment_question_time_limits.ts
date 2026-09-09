import type { Knex } from 'knex';

const QUESTION_TIME_COLUMN = 'questionTimeLimitMinutes';

export async function up(knex: Knex): Promise<void> {
  for (const tableName of ['problems', 'aptitude_questions', 'contestProblems', 'contest_section_questions']) {
    if (await knex.schema.hasTable(tableName) && !(await knex.schema.hasColumn(tableName, QUESTION_TIME_COLUMN))) {
      await knex.schema.table(tableName, (table) => {
        table.integer(QUESTION_TIME_COLUMN).nullable();
      });
    }
  }

  if (!(await knex.schema.hasTable('contest_question_attempts'))) {
    await knex.schema.createTable('contest_question_attempts', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('attemptId').notNullable().references('id').inTable('contest_section_attempts').onDelete('CASCADE');
      // A contest can contain both an MCQ and a coding problem with the same
      // UUID in theory, so the type is part of the identity.
      table.string('itemType').notNullable(); // MCQ | PROBLEM
      table.uuid('itemId').notNullable();
      table.integer('timeLimitMinutes').nullable();
      table.timestamp('startedAt').notNullable().defaultTo(knex.fn.now());
      table.timestamp('expiresAt').nullable();
      table.unique(['attemptId', 'itemType', 'itemId']);
      table.index(['attemptId']);
      table.index(['expiresAt']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('contest_question_attempts');
  for (const tableName of ['contest_section_questions', 'contestProblems', 'aptitude_questions', 'problems']) {
    if (await knex.schema.hasTable(tableName) && await knex.schema.hasColumn(tableName, QUESTION_TIME_COLUMN)) {
      await knex.schema.table(tableName, (table) => {
        table.dropColumn(QUESTION_TIME_COLUMN);
      });
    }
  }
}
