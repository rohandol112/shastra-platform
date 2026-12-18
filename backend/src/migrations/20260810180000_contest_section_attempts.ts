import type { Knex } from 'knex';

/**
 * Student sittings of a contest's MCQ sections.
 *
 * Kept separate from aptitude_attempts on purpose: those are keyed to a
 * standalone aptitude_test, while these belong to a contest section, and
 * conflating them would mean a nullable testId on every row plus two mutually
 * exclusive foreign keys.
 *
 * Coding sections need nothing here — they already score through `submissions`
 * and contestProblems.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('contest_section_attempts'))) {
    await knex.schema.createTable('contest_section_attempts', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('contestId').notNullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('sectionId').notNullable().references('id').inTable('contest_sections').onDelete('CASCADE');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.string('status').notNullable().defaultTo('IN_PROGRESS'); // IN_PROGRESS | COMPLETED | TIMED_OUT
      // The section clock starts when the student first opens the section, not
      // when the contest opens, so a late joiner still gets the full duration
      // (bounded by the contest end).
      table.timestamp('startedAt').notNullable().defaultTo(knex.fn.now());
      table.timestamp('expiresAt').nullable();
      table.timestamp('completedAt').nullable();
      table.float('score').notNullable().defaultTo(0);
      table.integer('totalQuestions').notNullable().defaultTo(0);
      table.integer('correctAnswers').notNullable().defaultTo(0);
      table.integer('wrongAnswers').notNullable().defaultTo(0);
      table.integer('unanswered').notNullable().defaultTo(0);

      // One sitting per student per section — re-entering resumes, never restarts.
      table.unique(['sectionId', 'userId']);
      table.index(['contestId', 'userId']);
    });
  }

  if (!(await knex.schema.hasTable('contest_section_responses'))) {
    await knex.schema.createTable('contest_section_responses', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table
        .uuid('attemptId')
        .notNullable()
        .references('id')
        .inTable('contest_section_attempts')
        .onDelete('CASCADE');
      table.uuid('questionId').notNullable().references('id').inTable('aptitude_questions').onDelete('CASCADE');
      table.uuid('selectedOptionId').nullable().references('id').inTable('aptitude_options').onDelete('SET NULL');
      table.boolean('isCorrect').notNullable().defaultTo(false);
      table.float('marksAwarded').notNullable().defaultTo(0);
      table.integer('timeSpentSeconds').notNullable().defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.unique(['attemptId', 'questionId']);
      table.index(['attemptId']);
    });
  }

  /**
   * MCQ marks get their own column rather than being folded into
   * contestParticipations.score.
   *
   * judgingService.updateContestScore RECOMPUTES and overwrites `score` from
   * accepted submissions on every judged submission, so anything else written
   * there is destroyed by the next accepted solution. Keeping the two separate
   * lets each pipeline own its column; the total is derived when ranking.
   */
  if (await knex.schema.hasTable('contestParticipations')) {
    if (!(await knex.schema.hasColumn('contestParticipations', 'mcqScore'))) {
      await knex.schema.table('contestParticipations', (table) => {
        table.float('mcqScore').notNullable().defaultTo(0);
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contestParticipations')) {
    if (await knex.schema.hasColumn('contestParticipations', 'mcqScore')) {
      await knex.schema.table('contestParticipations', (table) => {
        table.dropColumn('mcqScore');
      });
    }
  }
  await knex.schema.dropTableIfExists('contest_section_responses');
  await knex.schema.dropTableIfExists('contest_section_attempts');
}
