import type { Knex } from 'knex';

/**
 * Free-text topics, so a section can be broken down however the college wants:
 * TECHNICAL into SQL / DSA / OS, APTITUDE into Quant / Logical / Verbal.
 *
 * Free text rather than an enum because the split is the admin's choice and
 * changes per drive; an enum would need a migration every time someone wants a
 * new bucket.
 *
 * The topic lives on the question (a SQL question is a SQL question everywhere),
 * with an optional per-contest override on the link so the same bank question
 * can be filed differently in a different paper.
 */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('aptitude_questions')) {
    if (!(await knex.schema.hasColumn('aptitude_questions', 'topic'))) {
      await knex.schema.table('aptitude_questions', (table) => {
        table.string('topic').nullable();
        table.index(['topic']);
      });
    }
  }

  if (await knex.schema.hasTable('contest_section_questions')) {
    if (!(await knex.schema.hasColumn('contest_section_questions', 'topic'))) {
      await knex.schema.table('contest_section_questions', (table) => {
        // Null = inherit the question's own topic.
        table.string('topic').nullable();
      });
    }
  }

  // Coding problems get one too, so a coding section can be split by topic in
  // the same report rather than being a single undifferentiated block.
  if (await knex.schema.hasTable('contestProblems')) {
    if (!(await knex.schema.hasColumn('contestProblems', 'topic'))) {
      await knex.schema.table('contestProblems', (table) => {
        table.string('topic').nullable();
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const [table, col] of [
    ['contestProblems', 'topic'],
    ['contest_section_questions', 'topic'],
    ['aptitude_questions', 'topic'],
  ] as const) {
    if (await knex.schema.hasTable(table)) {
      if (await knex.schema.hasColumn(table, col)) {
        await knex.schema.table(table, (t) => {
          t.dropColumn(col);
        });
      }
    }
  }
}
