import type { Knex } from 'knex';

/**
 * Support "action required" events alongside scheduled ones.
 *
 * A shortlisting email that says "pick a slot by Friday" has no start time, so
 * it could never become a row here — `startTime` is NOT NULL and the pipeline
 * only created events when a start time was extracted. Those emails parsed
 * successfully and then vanished.
 *
 * They are now stored with `eventKind = 'action_required'`, where `startTime`
 * means "when we begin reminding" rather than "when the interview is", and
 * `deadline` carries the real cut-off.
 */
export async function up(knex: Knex): Promise<void> {
  const hasKind = await knex.schema.hasColumn('calendar_events', 'eventKind');
  const hasDeadline = await knex.schema.hasColumn('calendar_events', 'deadline');
  const hasActionUrl = await knex.schema.hasColumn('calendar_events', 'actionUrl');

  if (!hasKind || !hasDeadline || !hasActionUrl) {
    await knex.schema.alterTable('calendar_events', (table) => {
      if (!hasKind) table.string('eventKind').notNullable().defaultTo('scheduled');
      if (!hasDeadline) table.timestamp('deadline');
      if (!hasActionUrl) table.text('actionUrl');
    });
  }

  await knex.raw(
    `CREATE INDEX IF NOT EXISTS calendar_events_kind_idx
     ON calendar_events ("userId", "eventKind", synced)`
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS calendar_events_kind_idx');

  for (const column of ['eventKind', 'deadline', 'actionUrl']) {
    if (await knex.schema.hasColumn('calendar_events', column)) {
      await knex.schema.alterTable('calendar_events', (table) => {
        table.dropColumn(column);
      });
    }
  }
}
