import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Extend problems table for AI-assisted coding and future prompt engineering
  if (await knex.schema.hasTable('problems')) {
    const hasType = await knex.schema.hasColumn('problems', 'type');
    const hasAiSubtype = await knex.schema.hasColumn('problems', 'aiSubtype');
    const hasAiEnabled = await knex.schema.hasColumn('problems', 'aiEnabled');
    const hasAiTokenBudget = await knex.schema.hasColumn('problems', 'aiTokenBudget');
    const hasAiSystemPrompt = await knex.schema.hasColumn('problems', 'aiSystemPrompt');
    const hasAiAllowedFullCode = await knex.schema.hasColumn('problems', 'aiAllowedFullCode');
    const hasStarterCode = await knex.schema.hasColumn('problems', 'starterCode');

    await knex.schema.table('problems', (table) => {
      if (!hasType) {
        table.string('type').notNullable().defaultTo('STANDARD'); // STANDARD | AI_ASSISTED | PROMPT_ENGINEERING
      }
      if (!hasAiSubtype) {
        table.string('aiSubtype').nullable(); // DEBUGGING | FEATURE_DEVELOPMENT
      }
      if (!hasAiEnabled) {
        table.boolean('aiEnabled').notNullable().defaultTo(false);
      }
      if (!hasAiTokenBudget) {
        table.integer('aiTokenBudget').nullable();
      }
      if (!hasAiSystemPrompt) {
        table.text('aiSystemPrompt').nullable();
      }
      if (!hasAiAllowedFullCode) {
        table.boolean('aiAllowedFullCode').notNullable().defaultTo(false);
      }
      if (!hasStarterCode) {
        table.jsonb('starterCode').nullable(); // { "javascript": "...", "python": "..." } or string
      }
    });

    // Guarded check constraint
    await knex.raw(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'problems_type_check'
        ) THEN
          ALTER TABLE problems
          ADD CONSTRAINT problems_type_check
          CHECK (type IN ('STANDARD', 'AI_ASSISTED', 'PROMPT_ENGINEERING'));
        END IF;
      END $$;
    `);
  }

  // 2. Chat sessions per candidate sitting
  if (!(await knex.schema.hasTable('ai_chat_sessions'))) {
    await knex.schema.createTable('ai_chat_sessions', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('attemptId').nullable(); // links to contest_section_attempts if inside a contest
      table.uuid('contestId').nullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.integer('tokensUsed').notNullable().defaultTo(0);
      table.integer('tokenBudget').notNullable().defaultTo(5000);
      table.string('activeModel').nullable();
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['userId', 'problemId']);
      table.index(['attemptId']);
      table.index(['contestId']);
    });
  }

  // 3. Chat message history for audit, context preservation, and fairness logs
  if (!(await knex.schema.hasTable('ai_chat_messages'))) {
    await knex.schema.createTable('ai_chat_messages', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('sessionId').notNullable().references('id').inTable('ai_chat_sessions').onDelete('CASCADE');
      table.string('role').notNullable(); // 'user' | 'assistant' | 'system'
      table.text('content').notNullable();
      table.string('model').nullable();
      table.integer('tokensUsed').notNullable().defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.index(['sessionId']);
      table.index(['createdAt']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('ai_chat_messages');
  await knex.schema.dropTableIfExists('ai_chat_sessions');

  if (await knex.schema.hasTable('problems')) {
    await knex.raw('ALTER TABLE problems DROP CONSTRAINT IF EXISTS problems_type_check');
    await knex.schema.table('problems', (table) => {
      table.dropColumn('type');
      table.dropColumn('aiSubtype');
      table.dropColumn('aiEnabled');
      table.dropColumn('aiTokenBudget');
      table.dropColumn('aiSystemPrompt');
      table.dropColumn('aiAllowedFullCode');
      table.dropColumn('starterCode');
    });
  }
}
