import type { Knex } from 'knex';

/**
 * Durable admission state for prompt evaluations. Keeping this in Postgres,
 * instead of process memory, makes quota/cooldown checks correct when the API
 * and assessment worker run in separate processes or replicas.
 */
export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('prompt_evaluation_admissions')) return;

  await knex.schema.createTable('prompt_evaluation_admissions', (table) => {
    table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
    table.string('scopeKey').notNullable();
    table.integer('runsUsed').notNullable().defaultTo(0);
    table.timestamp('lastStartedAt').nullable();
    table.string('activeToken').nullable();
    table.uuid('activeJobId').nullable().references('id').inTable('assessment_evaluation_jobs').onDelete('SET NULL');
    table.timestamp('activeSince').nullable();
    table.timestamp('createdAt').notNullable().defaultTo(knex.fn.now());
    table.timestamp('updatedAt').notNullable().defaultTo(knex.fn.now());

    table.primary(['userId', 'problemId', 'scopeKey']);
    table.index(['userId', 'scopeKey', 'activeToken']);
    table.index(['activeJobId']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('prompt_evaluation_admissions');
}
