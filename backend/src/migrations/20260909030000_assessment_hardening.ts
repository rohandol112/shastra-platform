import type { Knex } from 'knex';

/**
 * Additive hardening for the unified assessment prototype.
 *
 * The earlier feature migrations deliberately kept their surface small. This
 * migration adds the state needed for safe retries, atomic token accounting,
 * refresh-safe drafts, and a database-backed prompt evaluation queue. Every
 * change is guarded so it can be applied to an already partially migrated
 * deployment.
 */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contests')) {
    if (!(await knex.schema.hasColumn('contests', 'assessmentMode'))) {
      await knex.schema.table('contests', (table) => {
        table.string('assessmentMode').notNullable().defaultTo('LEGACY');
      });
    }
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contests_assessment_mode_check') THEN
          ALTER TABLE contests ADD CONSTRAINT contests_assessment_mode_check
            CHECK ("assessmentMode" IN ('LEGACY', 'FLEXIBLE', 'SEQUENTIAL'));
        END IF;
      END $$;
    `);
  }

  if (await knex.schema.hasTable('contest_section_attempts')) {
    if (!(await knex.schema.hasColumn('contest_section_attempts', 'lastHeartbeatAt'))) {
      await knex.schema.table('contest_section_attempts', (table) => {
        table.timestamp('lastHeartbeatAt').nullable();
      });
    }
    if (!(await knex.schema.hasColumn('contest_section_attempts', 'updatedAt'))) {
      await knex.schema.table('contest_section_attempts', (table) => {
        table.timestamp('updatedAt').notNullable().defaultTo(knex.fn.now());
      });
    }
  }

  if (await knex.schema.hasTable('submissions') && await knex.schema.hasTable('contest_section_attempts')) {
    if (!(await knex.schema.hasColumn('submissions', 'sectionAttemptId'))) {
      await knex.schema.table('submissions', (table) => {
        table.uuid('sectionAttemptId').nullable().references('id').inTable('contest_section_attempts').onDelete('SET NULL');
        table.index(['sectionAttemptId']);
      });
    }
  }

  if (await knex.schema.hasTable('ai_chat_sessions')) {
    if (!(await knex.schema.hasColumn('ai_chat_sessions', 'tokensReserved'))) {
      await knex.schema.table('ai_chat_sessions', (table) => {
        table.integer('tokensReserved').notNullable().defaultTo(0);
      });
    }
    if (!(await knex.schema.hasColumn('ai_chat_sessions', 'budgetVersion'))) {
      await knex.schema.table('ai_chat_sessions', (table) => {
        table.string('budgetVersion').notNullable().defaultTo('v1');
      });
    }
  }

  if (await knex.schema.hasTable('prompt_submissions')) {
    const additions: Record<string, (table: any) => void> = {
      attemptId: (table) => table.uuid('attemptId').nullable().references('id').inTable('contest_section_attempts').onDelete('SET NULL'),
      evaluationJobId: (table) => table.uuid('evaluationJobId').nullable(),
      requestId: (table) => table.string('requestId').nullable(),
      provider: (table) => table.string('provider').nullable(),
      model: (table) => table.string('model').nullable(),
      configVersion: (table) => table.string('configVersion').notNullable().defaultTo('prompt-v1'),
      modelSettings: (table) => table.jsonb('modelSettings').nullable(),
      errorMessage: (table) => table.text('errorMessage').nullable(),
      startedAt: (table) => table.timestamp('startedAt').nullable(),
      completedAt: (table) => table.timestamp('completedAt').nullable(),
    };
    for (const [name, add] of Object.entries(additions)) {
      if (!(await knex.schema.hasColumn('prompt_submissions', name))) {
        await knex.schema.table('prompt_submissions', add);
      }
    }
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS prompt_submissions_request_id_unique
      ON prompt_submissions ("requestId") WHERE "requestId" IS NOT NULL`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS prompt_submissions_attempt_idx
      ON prompt_submissions ("attemptId", "createdAt")`);
  }

  if (await knex.schema.hasTable('prompt_executions')) {
    const additions: Record<string, (table: any) => void> = {
      cacheKey: (table) => table.string('cacheKey').nullable(),
      attemptId: (table) => table.uuid('attemptId').nullable().references('id').inTable('contest_section_attempts').onDelete('SET NULL'),
      provider: (table) => table.string('provider').nullable(),
      model: (table) => table.string('model').nullable(),
      configVersion: (table) => table.string('configVersion').notNullable().defaultTo('prompt-v1'),
      evaluatorVersion: (table) => table.string('evaluatorVersion').notNullable().defaultTo('v1'),
      modelSettings: (table) => table.jsonb('modelSettings').nullable(),
    };
    for (const [name, add] of Object.entries(additions)) {
      if (!(await knex.schema.hasColumn('prompt_executions', name))) {
        await knex.schema.table('prompt_executions', add);
      }
    }
    // A partial unique index leaves old prototype rows (which have no cacheKey)
    // untouched while making new cache writes safe under concurrent requests.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS prompt_executions_cache_key_unique
      ON prompt_executions ("cacheKey") WHERE "cacheKey" IS NOT NULL`);
  }

  if (!(await knex.schema.hasTable('ai_token_reservations'))) {
    await knex.schema.createTable('ai_token_reservations', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('sessionId').notNullable().references('id').inTable('ai_chat_sessions').onDelete('CASCADE');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.string('requestId').notNullable();
      table.integer('reservedTokens').notNullable();
      table.integer('settledTokens').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('RESERVED'); // RESERVED | SETTLED | RELEASED
      table.string('provider').nullable();
      table.string('model').nullable();
      table.string('configVersion').notNullable().defaultTo('ai-v1');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('settledAt').nullable();

      table.unique(['sessionId', 'requestId']);
      table.index(['status', 'createdAt']);
    });
  }

  if (!(await knex.schema.hasTable('assessment_evaluation_jobs'))) {
    await knex.schema.createTable('assessment_evaluation_jobs', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.string('kind').notNullable().defaultTo('PROMPT_FINAL');
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('contestId').nullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('sectionId').nullable().references('id').inTable('contest_sections').onDelete('SET NULL');
      table.uuid('attemptId').nullable().references('id').inTable('contest_section_attempts').onDelete('SET NULL');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('promptSubmissionId').nullable().references('id').inTable('prompt_submissions').onDelete('SET NULL');
      table.string('idempotencyKey').notNullable();
      table.string('status').notNullable().defaultTo('QUEUED'); // QUEUED | PROCESSING | SUCCEEDED | FAILED
      table.integer('attempts').notNullable().defaultTo(0);
      table.integer('maxAttempts').notNullable().defaultTo(3);
      table.timestamp('availableAt').notNullable().defaultTo(knex.fn.now());
      table.timestamp('lockedAt').nullable();
      table.string('lockedBy').nullable();
      table.jsonb('payload').notNullable().defaultTo('{}');
      table.jsonb('result').nullable();
      table.text('errorMessage').nullable();
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.unique(['idempotencyKey']);
      table.index(['status', 'availableAt']);
      table.index(['userId', 'problemId', 'createdAt']);
    });
  }

  if (!(await knex.schema.hasTable('assessment_drafts'))) {
    await knex.schema.createTable('assessment_drafts', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('contestId').nullable().references('id').inTable('contests').onDelete('CASCADE');
      table.uuid('sectionId').nullable().references('id').inTable('contest_sections').onDelete('CASCADE');
      table.uuid('attemptId').nullable().references('id').inTable('contest_section_attempts').onDelete('CASCADE');
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.string('kind').notNullable(); // CODE | PROMPT
      table.jsonb('content').notNullable().defaultTo('{}');
      table.integer('version').notNullable().defaultTo(1);
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.unique(['userId', 'attemptId', 'problemId', 'kind']);
      table.index(['attemptId', 'updatedAt']);
    });
  }

  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_token_reservations_status_check') THEN
        ALTER TABLE ai_token_reservations ADD CONSTRAINT ai_token_reservations_status_check
          CHECK (status IN ('RESERVED', 'SETTLED', 'RELEASED'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_evaluation_jobs_status_check') THEN
        ALTER TABLE assessment_evaluation_jobs ADD CONSTRAINT assessment_evaluation_jobs_status_check
          CHECK (status IN ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED'));
      END IF;
    END $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('assessment_drafts');
  await knex.schema.dropTableIfExists('assessment_evaluation_jobs');
  await knex.schema.dropTableIfExists('ai_token_reservations');

  await knex.raw('DROP INDEX IF EXISTS prompt_executions_cache_key_unique');
  await knex.raw('DROP INDEX IF EXISTS prompt_submissions_request_id_unique');
  await knex.raw('DROP INDEX IF EXISTS prompt_submissions_attempt_idx');

  if (await knex.schema.hasTable('prompt_executions')) {
    const cols = ['cacheKey', 'attemptId', 'provider', 'model', 'configVersion', 'evaluatorVersion', 'modelSettings'];
    await knex.schema.table('prompt_executions', (table) => cols.forEach((col) => table.dropColumn(col)));
  }
  if (await knex.schema.hasTable('prompt_submissions')) {
    const cols = ['attemptId', 'evaluationJobId', 'requestId', 'provider', 'model', 'configVersion', 'modelSettings', 'errorMessage', 'startedAt', 'completedAt'];
    await knex.schema.table('prompt_submissions', (table) => cols.forEach((col) => table.dropColumn(col)));
  }
  if (await knex.schema.hasTable('ai_chat_sessions')) {
    await knex.schema.table('ai_chat_sessions', (table) => {
      table.dropColumn('tokensReserved');
      table.dropColumn('budgetVersion');
    });
  }
  if (await knex.schema.hasTable('submissions')) {
    await knex.schema.table('submissions', (table) => table.dropColumn('sectionAttemptId'));
  }
  if (await knex.schema.hasTable('contest_section_attempts')) {
    const columns: string[] = [];
    if (await knex.schema.hasColumn('contest_section_attempts', 'lastHeartbeatAt')) columns.push('lastHeartbeatAt');
    if (await knex.schema.hasColumn('contest_section_attempts', 'updatedAt')) columns.push('updatedAt');
    if (columns.length > 0) {
      await knex.schema.table('contest_section_attempts', (table) => columns.forEach((column) => table.dropColumn(column)));
    }
  }
  if (await knex.schema.hasTable('contests')) {
    await knex.raw('ALTER TABLE contests DROP CONSTRAINT IF EXISTS contests_assessment_mode_check');
    await knex.schema.table('contests', (table) => table.dropColumn('assessmentMode'));
  }
}
