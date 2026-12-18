import type { Knex } from 'knex';

// Completes the schema the initial migration left unfinished ("Additional
// tables omitted for brevity" — they were never added, so every submission,
// contest and editorial query failed with "relation does not exist").
// Every create is guarded so this runs cleanly on both fresh and partial DBs.

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('testCases'))) {
    await knex.schema.createTable('testCases', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.text('input').notNullable();
      table.text('expectedOutput').notNullable();
      table.boolean('isHidden').defaultTo(true);
      table.integer('points').defaultTo(10);
      table.text('explanation');
      table.integer('orderIndex').defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['problemId']);
      table.index(['orderIndex']);
    });
  }

  if (!(await knex.schema.hasTable('contests'))) {
    await knex.schema.createTable('contests', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.string('title').notNullable();
      table.string('slug').unique().notNullable();
      table.text('description').notNullable().defaultTo('');
      table.timestamp('startTime').notNullable();
      table.timestamp('endTime').notNullable();
      table.integer('duration').notNullable().defaultTo(120); // minutes
      table.string('type').notNullable().defaultTo('PUBLIC'); // PUBLIC | PRIVATE | COLLEGE
      table.string('status').notNullable().defaultTo('DRAFT'); // DRAFT | SCHEDULED | RUNNING | ENDED | CANCELLED
      table.text('rules');
      table.text('prizes');
      table.integer('maxParticipants');
      table.timestamp('registrationDeadline');
      table.uuid('createdBy').references('id').inTable('users').onDelete('CASCADE');
      table.boolean('isPublic').defaultTo(true);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['slug']);
      table.index(['status']);
      table.index(['startTime']);
      table.index(['endTime']);
      table.index(['type']);
    });
  }

  if (!(await knex.schema.hasTable('contestProblems'))) {
    await knex.schema.createTable('contestProblems', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('contestId').notNullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.integer('points').defaultTo(100);
      table.integer('bonusPoints').defaultTo(0);
      table.integer('orderIndex').defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.unique(['contestId', 'problemId']);
      table.index(['contestId']);
      table.index(['problemId']);
    });
  }

  if (!(await knex.schema.hasTable('contestParticipations'))) {
    await knex.schema.createTable('contestParticipations', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('contestId').notNullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.timestamp('registeredAt').defaultTo(knex.fn.now());
      table.timestamp('startedAt');
      table.integer('score').defaultTo(0);
      table.integer('rank');
      table.integer('penalty').defaultTo(0);
      table.timestamp('lastSubmissionAt');
      table.boolean('isDisqualified').defaultTo(false);
      table.boolean('isFinished').defaultTo(false);

      table.unique(['contestId', 'userId']);
      table.index(['contestId']);
      table.index(['userId']);
      table.index(['score']);
    });
  }

  if (!(await knex.schema.hasTable('submissions'))) {
    await knex.schema.createTable('submissions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('contestId').references('id').inTable('contests').onDelete('SET NULL');
      table.string('language').notNullable();
      table.text('code').notNullable();
      table.string('status').notNullable().defaultTo('QUEUED');
      table.integer('score');
      table.float('time'); // milliseconds
      table.integer('memory'); // KB
      table.text('stdout');
      table.text('stderr');
      table.text('compileOutput');
      table.jsonb('testCaseResults');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('judgedAt');

      table.index(['userId']);
      table.index(['problemId']);
      table.index(['contestId']);
      table.index(['status']);
      table.index(['createdAt']);
    });
  }

  if (!(await knex.schema.hasTable('editorials'))) {
    await knex.schema.createTable('editorials', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('problemId').unique().notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.string('title').notNullable().defaultTo('');
      table.text('content').notNullable().defaultTo('');
      table.text('approach');
      table.string('complexity');
      table.jsonb('codeExamples');
      table.specificType('relatedTopics', 'text[]').defaultTo('{}');
      table.uuid('authorId').references('id').inTable('users').onDelete('SET NULL');
      table.boolean('isPublished').defaultTo(false);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['problemId']);
      table.index(['isPublished']);
    });
  }

  if (!(await knex.schema.hasTable('hints'))) {
    await knex.schema.createTable('hints', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('editorialId').notNullable().references('id').inTable('editorials').onDelete('CASCADE');
      table.text('content').notNullable();
      table.integer('orderIndex').defaultTo(1);
      table.integer('penalty').defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['editorialId']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('hints');
  await knex.schema.dropTableIfExists('editorials');
  await knex.schema.dropTableIfExists('submissions');
  await knex.schema.dropTableIfExists('contestParticipations');
  await knex.schema.dropTableIfExists('contestProblems');
  await knex.schema.dropTableIfExists('contests');
  await knex.schema.dropTableIfExists('testCases');
}
