import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Extend testCases to support deterministic evaluator types and rules
  if (await knex.schema.hasTable('testCases')) {
    const hasEvaluatorType = await knex.schema.hasColumn('testCases', 'evaluatorType');
    const hasEvaluatorConfig = await knex.schema.hasColumn('testCases', 'evaluatorConfig');

    await knex.schema.table('testCases', (table) => {
      if (!hasEvaluatorType) {
        table.string('evaluatorType').notNullable().defaultTo('EXACT_MATCH');
        // EXACT_MATCH | NORMALIZED_EXACT_MATCH | REGEX | JSON | NUMERIC
      }
      if (!hasEvaluatorConfig) {
        table.jsonb('evaluatorConfig').nullable();
      }
    });

    await knex.raw(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'testCases_evaluatorType_check'
        ) THEN
          ALTER TABLE "testCases"
          ADD CONSTRAINT "testCases_evaluatorType_check"
          CHECK ("evaluatorType" IN ('EXACT_MATCH', 'NORMALIZED_EXACT_MATCH', 'REGEX', 'JSON', 'NUMERIC'));
        END IF;
      END $$;
    `);
  }

  // 2. Prompt submissions table
  if (!(await knex.schema.hasTable('prompt_submissions'))) {
    await knex.schema.createTable('prompt_submissions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('contestId').nullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('sectionId').nullable().references('id').inTable('contest_sections').onDelete('SET NULL');
      table.text('promptText').notNullable();
      table.string('status').notNullable().defaultTo('ACCEPTED'); // ACCEPTED | PARTIAL | WRONG_ANSWER | FAILED
      table.float('score').notNullable().defaultTo(0);
      table.integer('passedCount').notNullable().defaultTo(0);
      table.integer('totalCount').notNullable().defaultTo(0);
      table.jsonb('testResults').nullable(); // Test results metadata
      table.string('modelUsed').nullable();
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['userId', 'problemId']);
      table.index(['contestId', 'userId']);
      table.index(['createdAt']);
    });
  }

  // 3. Prompt executions cache/history (guarantees idempotency and fairness audit)
  if (!(await knex.schema.hasTable('prompt_executions'))) {
    await knex.schema.createTable('prompt_executions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('contestId').nullable().references('id').inTable('contests').onDelete('CASCADE');
      table.string('promptHash').notNullable();
      table.text('promptText').notNullable();
      table.uuid('testCaseId').notNullable().references('id').inTable('testCases').onDelete('CASCADE');
      table.text('rawOutput').nullable();
      table.boolean('passed').notNullable().defaultTo(false);
      table.float('score').notNullable().defaultTo(0);
      table.text('feedback').nullable();
      table.integer('executionTimeMs').notNullable().defaultTo(0);
      table.string('modelUsed').nullable();
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.index(['promptHash', 'testCaseId']);
      table.index(['userId', 'problemId']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('prompt_executions');
  await knex.schema.dropTableIfExists('prompt_submissions');

  if (await knex.schema.hasTable('testCases')) {
    await knex.raw('ALTER TABLE "testCases" DROP CONSTRAINT IF EXISTS "testCases_evaluatorType_check"');
    await knex.schema.table('testCases', (table) => {
      table.dropColumn('evaluatorType');
      table.dropColumn('evaluatorConfig');
    });
  }
}
