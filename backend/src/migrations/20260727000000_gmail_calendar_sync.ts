import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // ── google_tokens ──────────────────────────────────────────────────
  // Stores per-user Google OAuth refresh tokens (Gmail + Calendar scopes).
  if (!(await knex.schema.hasTable('google_tokens'))) {
    await knex.schema.createTable('google_tokens', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().unique().references('id').inTable('users').onDelete('CASCADE');
      table.string('googleEmail').notNullable();
      table.text('accessToken');
      table.text('refreshToken').notNullable();
      table.specificType('scopes', 'text[]').defaultTo('{}');
      table.timestamp('tokenExpiresAt');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.index(['userId']);
    });
  }

  // ── scanned_emails ─────────────────────────────────────────────────
  // Every email fetched from Gmail lives here. Pre-filter sets is_relevant;
  // Groq parsing fills event_data and flips parsed to true.
  if (!(await knex.schema.hasTable('scanned_emails'))) {
    await knex.schema.createTable('scanned_emails', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.string('messageId').notNullable();        // Gmail's unique message ID
      table.string('threadId');
      table.text('subject');
      table.string('fromEmail');
      table.timestamp('receivedAt');
      table.text('snippet');                           // Gmail snippet (~200 chars)
      table.text('bodyText');                          // full plain-text body
      table.boolean('isRelevant');                     // NULL = not checked, true/false after pre-filter
      table.boolean('parsed').defaultTo(false);
      table.jsonb('eventData');                        // structured Groq extraction result
      table.integer('groqTokensUsed').defaultTo(0);
      table.timestamp('createdAt').defaultTo(knex.fn.now());

      table.unique(['userId', 'messageId']);
      table.index(['userId', 'isRelevant', 'parsed']);
      table.index(['userId', 'receivedAt']);
    });
  }

  // ── calendar_events ────────────────────────────────────────────────
  // Maps a parsed email → Google Calendar event. Tracks sync status.
  if (!(await knex.schema.hasTable('calendar_events'))) {
    await knex.schema.createTable('calendar_events', (table) => {
      table.uuid('id').primary().defaultTo(knex.fn.uuid());
      table.uuid('userId').notNullable().references('id').inTable('users').onDelete('CASCADE');
      table.uuid('emailId').notNullable().references('id').inTable('scanned_emails').onDelete('CASCADE');
      table.string('googleEventId');                   // Calendar API event ID (set after sync)
      table.string('summary').notNullable();
      table.string('company');
      table.string('eventType');                       // interview / oa / phone_screen / …
      table.timestamp('startTime').notNullable();
      table.timestamp('endTime').notNullable();
      table.text('location');
      table.text('meetingLink');
      table.text('description');
      table.boolean('synced').defaultTo(false);
      table.text('syncError');
      table.timestamp('createdAt').defaultTo(knex.fn.now());
      table.timestamp('updatedAt').defaultTo(knex.fn.now());

      table.unique(['userId', 'emailId']);
      table.index(['userId', 'synced']);
      table.index(['userId', 'startTime']);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('calendar_events');
  await knex.schema.dropTableIfExists('scanned_emails');
  await knex.schema.dropTableIfExists('google_tokens');
}
