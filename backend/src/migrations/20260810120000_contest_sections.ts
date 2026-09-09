import type { Knex } from 'knex';

/**
 * Multi-section contests: one contest can carry a CODING section, an APTITUDE
 * section and a TECHNICAL section. Every section is optional — a contest with
 * only coding problems is still valid, and so is an aptitude-only paper.
 *
 * Also repairs drift left by the aptitude engine migration: aptitudeRepository
 * writes four columns that were never created, so creating a question or a test
 * fails outright against the deployed schema.
 */
export async function up(knex: Knex): Promise<void> {
  // ---------------------------------------------------------------
  // 1. Schema drift repair (aptitude engine)
  // ---------------------------------------------------------------
  const hasOptions = await knex.schema.hasTable('aptitude_options');
  if (hasOptions) {
    if (!(await knex.schema.hasColumn('aptitude_options', 'imageMediaId'))) {
      await knex.schema.table('aptitude_options', (table) => {
        table.uuid('imageMediaId').nullable().references('id').inTable('media_assets').onDelete('SET NULL');
      });
    }
    if (!(await knex.schema.hasColumn('aptitude_options', 'imageUrl'))) {
      await knex.schema.table('aptitude_options', (table) => {
        table.text('imageUrl').nullable();
      });
    }
  }

  const hasTests = await knex.schema.hasTable('aptitude_tests');
  if (hasTests) {
    if (!(await knex.schema.hasColumn('aptitude_tests', 'allowRetake'))) {
      await knex.schema.table('aptitude_tests', (table) => {
        table.boolean('allowRetake').notNullable().defaultTo(false);
      });
    }
    if (!(await knex.schema.hasColumn('aptitude_tests', 'maxAttempts'))) {
      await knex.schema.table('aptitude_tests', (table) => {
        table.integer('maxAttempts').notNullable().defaultTo(1);
      });
    }
  }

  // ---------------------------------------------------------------
  // 2. Contest sections
  // ---------------------------------------------------------------
  if (!(await knex.schema.hasTable('contest_sections'))) {
    await knex.schema.createTable('contest_sections', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('contestId').notNullable().references('id').inTable('contests').onDelete('CASCADE');
      // CODING draws from `problems`; APTITUDE and TECHNICAL both draw from the
      // shared aptitude_questions MCQ bank and differ only by which categories
      // they pull from, so one table serves all three.
      table.string('kind').notNullable(); // CODING | APTITUDE | TECHNICAL
      table.string('title').notNullable();
      table.text('instructions').nullable();
      table.integer('orderIndex').notNullable().defaultTo(0);
      // Null = section is bounded only by the contest clock. Set it to run each
      // section on its own timer.
      table.integer('durationMinutes').nullable();
      table.integer('totalMarks').notNullable().defaultTo(0);
      table.boolean('isEnabled').notNullable().defaultTo(true);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      // At most one section of each kind per contest — "3 sections for 1 contest".
      table.unique(['contestId', 'kind']);
      table.index(['contestId']);
    });

    await knex.raw(`
      ALTER TABLE contest_sections
      ADD CONSTRAINT contest_sections_kind_check
      CHECK (kind IN ('CODING', 'APTITUDE', 'TECHNICAL'))
    `);
  }

  // MCQ content for APTITUDE / TECHNICAL sections, drawn from the shared bank.
  if (!(await knex.schema.hasTable('contest_section_questions'))) {
    await knex.schema.createTable('contest_section_questions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('sectionId').notNullable().references('id').inTable('contest_sections').onDelete('CASCADE');
      table.uuid('questionId').notNullable().references('id').inTable('aptitude_questions').onDelete('CASCADE');
      table.integer('orderIndex').notNullable().defaultTo(0);
      table.integer('marks').notNullable().defaultTo(10);
      table.float('negativeMarks').notNullable().defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.unique(['sectionId', 'questionId']);
      table.index(['sectionId']);
      table.index(['questionId']);
    });
  }

  // Coding problems keep living in contestProblems; they just gain a section.
  // Nullable so every existing contest stays valid and untouched.
  if (await knex.schema.hasTable('contestProblems')) {
    if (!(await knex.schema.hasColumn('contestProblems', 'sectionId'))) {
      await knex.schema.table('contestProblems', (table) => {
        table.uuid('sectionId').nullable().references('id').inTable('contest_sections').onDelete('SET NULL');
        table.index(['sectionId']);
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contestProblems')) {
    if (await knex.schema.hasColumn('contestProblems', 'sectionId')) {
      await knex.schema.table('contestProblems', (table) => {
        table.dropColumn('sectionId');
      });
    }
  }

  await knex.schema.dropTableIfExists('contest_section_questions');
  await knex.schema.dropTableIfExists('contest_sections');

  // The drift repair in up() is deliberately NOT reverted: those columns are
  // required by aptitudeRepository, so dropping them would re-break question
  // and test creation.
}
