import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Expand contest_sections.kind check constraint
  if (await knex.schema.hasTable('contest_sections')) {
    await knex.raw(`
      ALTER TABLE contest_sections
      DROP CONSTRAINT IF EXISTS contest_sections_kind_check;
    `);

    await knex.raw(`
      ALTER TABLE contest_sections
      ADD CONSTRAINT contest_sections_kind_check
      CHECK (kind IN ('CODING', 'APTITUDE', 'TECHNICAL', 'AI_ASSISTED_CODE', 'PROMPT_ENGINEERING'));
    `);

    // Add optional section-level AI token budget
    const hasAiTokenBudget = await knex.schema.hasColumn('contest_sections', 'aiTokenBudget');
    if (!hasAiTokenBudget) {
      await knex.schema.table('contest_sections', (table) => {
        table.integer('aiTokenBudget').nullable();
      });
    }
  }

  // 2. Add sectionScores JSONB breakdown to contestParticipations
  if (await knex.schema.hasTable('contestParticipations')) {
    const hasSectionScores = await knex.schema.hasColumn('contestParticipations', 'sectionScores');
    if (!hasSectionScores) {
      await knex.schema.table('contestParticipations', (table) => {
        table.jsonb('sectionScores').notNullable().defaultTo('{}');
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('contestParticipations')) {
    if (await knex.schema.hasColumn('contestParticipations', 'sectionScores')) {
      await knex.schema.table('contestParticipations', (table) => {
        table.dropColumn('sectionScores');
      });
    }
  }

  if (await knex.schema.hasTable('contest_sections')) {
    if (await knex.schema.hasColumn('contest_sections', 'aiTokenBudget')) {
      await knex.schema.table('contest_sections', (table) => {
        table.dropColumn('aiTokenBudget');
      });
    }

    await knex.raw(`
      ALTER TABLE contest_sections
      DROP CONSTRAINT IF EXISTS contest_sections_kind_check;
    `);

    await knex.raw(`
      ALTER TABLE contest_sections
      ADD CONSTRAINT contest_sections_kind_check
      CHECK (kind IN ('CODING', 'APTITUDE', 'TECHNICAL'));
    `);
  }
}
