import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('plagiarismReports'))) {
    await knex.schema.createTable('plagiarismReports', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('problemId').notNullable().references('id').inTable('problems').onDelete('CASCADE');
      table.uuid('contestId').references('id').inTable('contests').onDelete('CASCADE');

      // userA = the later submitter (suspect), userB = the earlier one (source).
      table.uuid('userAId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('userBId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('submissionAId').notNullable().references('id').inTable('submissions').onDelete('CASCADE');
      table.uuid('submissionBId').notNullable().references('id').inTable('submissions').onDelete('CASCADE');

      // 0-100. `similarity` is the headline (fingerprint-driven); the component
      // scores are kept so reviewers can see structural vs. semantic signal.
      table.integer('similarity').notNullable().defaultTo(0);
      table.integer('fingerprintScore').notNullable().defaultTo(0);
      table.integer('embeddingScore'); // null until Phase 2 semantic pass runs

      // 1-based line numbers to highlight in each submission.
      table.jsonb('matchedLinesA').notNullable().defaultTo('[]');
      table.jsonb('matchedLinesB').notNullable().defaultTo('[]');

      table.string('status').notNullable().defaultTo('PENDING'); // PENDING | CONFIRMED | DISMISSED
      table.uuid('reviewedBy').references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('reviewedAt');
      table.timestamp('detectedAt').defaultTo(knex.fn.now());

      // One report per unordered user pair per problem — re-scans upsert it.
      table.unique(['problemId', 'userAId', 'userBId']);
      table.index(['contestId']);
      table.index(['problemId']);
      table.index(['status']);
      table.index(['similarity']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('plagiarismReports');
}
