import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn('submissions', 'judgeStartedAt'))) {
    await knex.schema.table('submissions', (table) => {
      // Lets recovery distinguish a crashed worker from a legitimately queued job.
      table.timestamp('judgeStartedAt').nullable();
      table.index(['status', 'judgeStartedAt']);
    });

    // Preserve jobs already running during a rolling deployment.
    await knex('submissions').where({ status: 'RUNNING' }).update({ judgeStartedAt: knex.fn.now() });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn('submissions', 'judgeStartedAt')) {
    await knex.schema.table('submissions', (table) => {
      table.dropIndex(['status', 'judgeStartedAt']);
      table.dropColumn('judgeStartedAt');
    });
  }
}
