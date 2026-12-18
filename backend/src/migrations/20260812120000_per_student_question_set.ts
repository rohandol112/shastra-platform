import type { Knex } from 'knex';

/**
 * Per-student question papers.
 *
 * `questionsToServe` lets a section hold a large pool while each student sits a
 * smaller random draw from it. `servedQuestionIds` freezes that draw, in order,
 * the moment the student opens the section.
 *
 * Freezing is the whole point: if the draw were recomputed per request, a
 * refresh would hand the student a different paper, their saved answers would
 * line up against the wrong questions, and anything they had already answered
 * could disappear mid-exam.
 */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contest_sections')) {
    if (!(await knex.schema.hasColumn('contest_sections', 'questionsToServe'))) {
      await knex.schema.table('contest_sections', (table) => {
        // Null = every student sits the whole section.
        table.integer('questionsToServe').nullable();
      });
    }
    if (!(await knex.schema.hasColumn('contest_sections', 'shuffleQuestions'))) {
      await knex.schema.table('contest_sections', (table) => {
        table.boolean('shuffleQuestions').notNullable().defaultTo(true);
      });
    }
    if (!(await knex.schema.hasColumn('contest_sections', 'shuffleOptions'))) {
      await knex.schema.table('contest_sections', (table) => {
        table.boolean('shuffleOptions').notNullable().defaultTo(false);
      });
    }
  }

  if (await knex.schema.hasTable('contest_section_attempts')) {
    if (!(await knex.schema.hasColumn('contest_section_attempts', 'servedQuestionIds'))) {
      await knex.schema.table('contest_section_attempts', (table) => {
        // The student's own paper: which questions, in which order. Null on
        // attempts created before this migration — those fall back to the
        // section's full list, so existing sittings keep working.
        table.specificType('servedQuestionIds', 'uuid[]').nullable();
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contest_section_attempts')) {
    if (await knex.schema.hasColumn('contest_section_attempts', 'servedQuestionIds')) {
      await knex.schema.table('contest_section_attempts', (table) => {
        table.dropColumn('servedQuestionIds');
      });
    }
  }
  if (await knex.schema.hasTable('contest_sections')) {
    for (const col of ['questionsToServe', 'shuffleQuestions', 'shuffleOptions']) {
      if (await knex.schema.hasColumn('contest_sections', col)) {
        await knex.schema.table('contest_sections', (table) => {
          table.dropColumn(col);
        });
      }
    }
  }
}
