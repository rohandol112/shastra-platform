import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('aptitude_questions'))) {
    await knex.schema.createTable('aptitude_questions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.string('title').notNullable();
      table.text('questionText').notNullable();
      table.string('category').notNullable().defaultTo('QUANTITATIVE'); // QUANTITATIVE | LOGICAL | VERBAL | BRAIN_TEASER | TECHNICAL
      table.string('difficulty').notNullable().defaultTo('MEDIUM'); // EASY | MEDIUM | HARD
      table.integer('points').notNullable().defaultTo(10);
      table.float('negativePoints').notNullable().defaultTo(0);
      table.text('explanation');
      table.boolean('isActive').notNullable().defaultTo(true);
      table.uuid('createdBy').references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['category']);
      table.index(['difficulty']);
      table.index(['isActive']);
    });
  }

  if (!(await knex.schema.hasTable('aptitude_options'))) {
    await knex.schema.createTable('aptitude_options', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('questionId').notNullable().references('id').inTable('aptitude_questions').onDelete('CASCADE');
      table.string('optionKey').notNullable(); // 'A', 'B', 'C', 'D'
      table.text('optionText').notNullable();
      table.boolean('isCorrect').notNullable().defaultTo(false);
      table.integer('orderIndex').notNullable().defaultTo(0);

      table.index(['questionId']);
      table.unique(['questionId', 'optionKey']);
    });
  }

  if (!(await knex.schema.hasTable('aptitude_tests'))) {
    await knex.schema.createTable('aptitude_tests', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.string('title').notNullable();
      table.string('slug').unique().notNullable();
      table.text('description').notNullable().defaultTo('');
      table.integer('durationMinutes').notNullable().defaultTo(30);
      table.integer('totalMarks').notNullable().defaultTo(0);
      table.integer('passingMarks').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('DRAFT'); // DRAFT | PUBLISHED | ARCHIVED
      table.boolean('isPublic').notNullable().defaultTo(false); // Default private/unlisted as requested
      table.uuid('createdBy').references('id').inTable('users').onDelete('CASCADE');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['slug']);
      table.index(['status']);
      table.index(['isPublic']);
    });
  }

  if (!(await knex.schema.hasTable('aptitude_test_questions'))) {
    await knex.schema.createTable('aptitude_test_questions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('testId').notNullable().references('id').inTable('aptitude_tests').onDelete('CASCADE');
      table.uuid('questionId').notNullable().references('id').inTable('aptitude_questions').onDelete('CASCADE');
      table.integer('orderIndex').notNullable().defaultTo(0);
      table.integer('marks').notNullable().defaultTo(10);

      table.unique(['testId', 'questionId']);
      table.index(['testId']);
      table.index(['questionId']);
    });
  }

  if (!(await knex.schema.hasTable('aptitude_attempts'))) {
    await knex.schema.createTable('aptitude_attempts', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('testId').notNullable().references('id').inTable('aptitude_tests').onDelete('CASCADE');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.string('status').notNullable().defaultTo('IN_PROGRESS'); // IN_PROGRESS | COMPLETED | TIMED_OUT
      table.timestamp('startedAt').defaultTo(knex.fn.now());
      table.timestamp('completedAt');
      table.float('score').notNullable().defaultTo(0);
      table.integer('totalQuestions').notNullable().defaultTo(0);
      table.integer('correctAnswers').notNullable().defaultTo(0);
      table.integer('wrongAnswers').notNullable().defaultTo(0);
      table.integer('unanswered').notNullable().defaultTo(0);

      table.index(['testId']);
      table.index(['userId']);
      table.index(['status']);
    });
  }

  if (!(await knex.schema.hasTable('aptitude_responses'))) {
    await knex.schema.createTable('aptitude_responses', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('attemptId').notNullable().references('id').inTable('aptitude_attempts').onDelete('CASCADE');
      table.uuid('questionId').notNullable().references('id').inTable('aptitude_questions').onDelete('CASCADE');
      table.uuid('selectedOptionId').references('id').inTable('aptitude_options').onDelete('SET NULL');
      table.boolean('isCorrect').defaultTo(false);
      table.float('marksAwarded').defaultTo(0);
      table.integer('timeSpentSeconds').defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.unique(['attemptId', 'questionId']);
      table.index(['attemptId']);
      table.index(['questionId']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('aptitude_responses');
  await knex.schema.dropTableIfExists('aptitude_attempts');
  await knex.schema.dropTableIfExists('aptitude_test_questions');
  await knex.schema.dropTableIfExists('aptitude_tests');
  await knex.schema.dropTableIfExists('aptitude_options');
  await knex.schema.dropTableIfExists('aptitude_questions');
}
