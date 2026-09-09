import db from '../config/db';
import { isSectionProblemCompatible } from '../services/assessment/assessmentDomain';

export const SECTION_KINDS = [
  'CODING',
  'APTITUDE',
  'TECHNICAL',
  'AI_ASSISTED_CODE',
  'PROMPT_ENGINEERING',
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

/** MCQ sections read from the shared aptitude bank; CODING, AI_ASSISTED_CODE, and PROMPT_ENGINEERING read from `problems`. */
export const MCQ_KINDS: SectionKind[] = ['APTITUDE', 'TECHNICAL'];

export interface UpsertSectionDTO {
  kind: SectionKind;
  title?: string;
  instructions?: string | null;
  orderIndex?: number;
  durationMinutes?: number | null;
  isEnabled?: boolean;
  aiTokenBudget?: number | null;
  /**
   * How many of the section's questions each student sits. Null = all of them.
   * Set it below the pool size and every student gets their own random draw.
   */
  questionsToServe?: number | null;
  /** Shuffle question order per student. A partial draw is always shuffled. */
  shuffleQuestions?: boolean;
}

const DEFAULT_TITLES: Record<SectionKind, string> = {
  CODING: 'Coding',
  APTITUDE: 'Aptitude',
  TECHNICAL: 'Technical',
  AI_ASSISTED_CODE: 'AI-Assisted Coding',
  PROMPT_ENGINEERING: 'Prompt Engineering',
};

export class ContestSectionRepository {
  /**
   * Creates the section if this contest has no section of that kind yet, else
   * updates it. Keyed on (contestId, kind) so an admin toggling a section on and
   * off in the builder never accumulates duplicates.
   */
  async upsertSection(contestId: string, data: UpsertSectionDTO) {
    const { rows } = await db.raw(
      `INSERT INTO contest_sections
         ("contestId", kind, title, instructions, "orderIndex", "durationMinutes", "isEnabled",
          "questionsToServe", "shuffleQuestions", "aiTokenBudget", "updatedAt")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
       ON CONFLICT ("contestId", kind) DO UPDATE SET
         title = EXCLUDED.title,
         instructions = EXCLUDED.instructions,
         "orderIndex" = EXCLUDED."orderIndex",
         "durationMinutes" = EXCLUDED."durationMinutes",
         "isEnabled" = EXCLUDED."isEnabled",
         "questionsToServe" = EXCLUDED."questionsToServe",
         "shuffleQuestions" = EXCLUDED."shuffleQuestions",
         "aiTokenBudget" = EXCLUDED."aiTokenBudget",
         "updatedAt" = NOW()
       RETURNING *`,
      [
        contestId,
        data.kind,
        data.title || DEFAULT_TITLES[data.kind],
        data.instructions ?? null,
        data.orderIndex ?? SECTION_KINDS.indexOf(data.kind),
        data.durationMinutes ?? null,
        data.isEnabled ?? true,
        data.questionsToServe ?? null,
        data.shuffleQuestions ?? true,
        data.aiTokenBudget ?? null,
      ]
    );
    return rows[0];
  }

  async findById(sectionId: string) {
    const { rows } = await db.raw(`SELECT * FROM contest_sections WHERE id = ?`, [sectionId]);
    return rows[0] || null;
  }

  async findByContestAndKind(contestId: string, kind: SectionKind) {
    const { rows } = await db.raw(`SELECT * FROM contest_sections WHERE "contestId" = ? AND kind = ?`, [
      contestId,
      kind,
    ]);
    return rows[0] || null;
  }

  async deleteSection(sectionId: string) {
    const { rows } = await db.raw(`DELETE FROM contest_sections WHERE id = ? RETURNING id`, [sectionId]);
    return rows.length > 0;
  }

  /**
   * Every section of a contest with its content attached.
   *
   * `includeAnswers` must stay false for anything a student can see: the option
   * rows carry isCorrect, so leaking them hands over the whole answer key.
   */
  async listByContest(contestId: string, { includeAnswers = false }: { includeAnswers?: boolean } = {}) {
    const { rows: sections } = await db.raw(
      `SELECT * FROM contest_sections WHERE "contestId" = ? ORDER BY "orderIndex" ASC, kind ASC`,
      [contestId]
    );
    if (sections.length === 0) return [];

    const sectionIds = sections.map((s: any) => s.id);

    const { rows: problems } = await db.raw(
      `SELECT cp."sectionId", cp."problemId", cp.points, cp."bonusPoints", cp."orderIndex",
              cp."questionTimeLimitMinutes", p."questionTimeLimitMinutes" AS "defaultQuestionTimeLimitMinutes",
              p.title, p.slug, p.difficulty, p.type, p."aiSubtype", p."aiEnabled", p."aiTokenBudget",
              p."starterCode", p."aiAllowedFullCode"
       FROM "contestProblems" cp
       JOIN problems p ON p.id = cp."problemId"
       WHERE cp."sectionId" = ANY(?)
       ORDER BY cp."orderIndex" ASC`,
      [sectionIds]
    );

    const { rows: questions } = await db.raw(
      `SELECT csq."sectionId", csq."questionId", csq.marks, csq."negativeMarks", csq."orderIndex",
              csq."questionTimeLimitMinutes", q."questionTimeLimitMinutes" AS "defaultQuestionTimeLimitMinutes",
              q.title, q."questionText", q.category, q.difficulty, q.explanation, q.image_media_id AS "imageMediaId"
       FROM contest_section_questions csq
       JOIN aptitude_questions q ON q.id = csq."questionId"
       WHERE csq."sectionId" = ANY(?)
       ORDER BY csq."orderIndex" ASC`,
      [sectionIds]
    );

    const questionIds = questions.map((q: any) => q.questionId);
    let optionsByQuestion: Record<string, any[]> = {};
    if (questionIds.length > 0) {
      const optionColumns = includeAnswers
        ? `id, "questionId", "optionKey", "optionText", "isCorrect", "orderIndex", "imageMediaId", "imageUrl"`
        : `id, "questionId", "optionKey", "optionText", "orderIndex", "imageMediaId", "imageUrl"`;
      const { rows: options } = await db.raw(
        `SELECT ${optionColumns} FROM aptitude_options WHERE "questionId" = ANY(?) ORDER BY "orderIndex" ASC`,
        [questionIds]
      );
      optionsByQuestion = options.reduce((acc: Record<string, any[]>, o: any) => {
        (acc[o.questionId] ||= []).push(o);
        return acc;
      }, {});
    }

    return sections.map((s: any) => ({
      ...s,
      problems: problems.filter((p: any) => p.sectionId === s.id),
      questions: questions
        .filter((q: any) => q.sectionId === s.id)
        .map((q: any) => ({
          ...q,
          ...(includeAnswers ? {} : { explanation: undefined }),
          options: optionsByQuestion[q.questionId] || [],
        })),
    }));
  }

  /** Replaces a MCQ section's question list wholesale, preserving array order. */
  async setSectionQuestions(
    sectionId: string,
    items: Array<{
      questionId: string;
      marks?: number;
      negativeMarks?: number;
      questionTimeLimitMinutes?: number | null;
    }>
  ) {
    return await db.transaction(async (trx) => {
      await trx.raw(`DELETE FROM contest_section_questions WHERE "sectionId" = ?`, [sectionId]);

      const inserted = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const { rows } = await trx.raw(
          `INSERT INTO contest_section_questions
             ("sectionId", "questionId", "orderIndex", marks, "negativeMarks", "questionTimeLimitMinutes")
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT ("sectionId", "questionId") DO UPDATE SET
             "orderIndex" = EXCLUDED."orderIndex",
             marks = EXCLUDED.marks,
             "negativeMarks" = EXCLUDED."negativeMarks",
             "questionTimeLimitMinutes" = EXCLUDED."questionTimeLimitMinutes"
           RETURNING *`,
          [
            sectionId,
            item.questionId,
            i,
            item.marks ?? 10,
            item.negativeMarks ?? 0,
            item.questionTimeLimitMinutes ?? null,
          ]
        );
        inserted.push(rows[0]);
      }

      await this.recalculateTotalMarks(sectionId, trx);
      return inserted;
    });
  }

  async removeSectionQuestion(sectionId: string, questionId: string) {
    const { rows } = await db.raw(
      `DELETE FROM contest_section_questions WHERE "sectionId" = ? AND "questionId" = ? RETURNING id`,
      [sectionId, questionId]
    );
    if (rows.length > 0) await this.recalculateTotalMarks(sectionId);
    return rows.length > 0;
  }

  /** Attaches coding problems to a CODING section (contestProblems gains sectionId). */
  async setSectionProblems(
    contestId: string,
    sectionId: string,
    items: Array<{
      problemId: string;
      points?: number;
      bonusPoints?: number;
      questionTimeLimitMinutes?: number | null;
    }>
  ) {
    return await db.transaction(async (trx) => {
      const { rows: sectionRows } = await trx.raw(
        `SELECT id, kind FROM contest_sections WHERE id = ? AND "contestId" = ? FOR UPDATE`,
        [sectionId, contestId],
      );
      if (sectionRows.length === 0) throw new Error('Section does not belong to this contest');
      const sectionKind = String(sectionRows[0].kind);
      const problemIds = items.map((item) => item.problemId);
      const { rows: problemRows } = await trx.raw(
        `SELECT id, type FROM problems WHERE id = ANY(?)`,
        [problemIds],
      );
      const byId = new Map((problemRows as any[]).map((row: any) => [String(row.id), row]));
      for (const item of items) {
        const problem = byId.get(String(item.problemId));
        if (!problem) throw new Error(`Problem ${item.problemId} was not found`);
        if (!isSectionProblemCompatible(sectionKind, problem.type)) {
          throw new Error(`Problem ${item.problemId} (${problem.type}) is not compatible with ${sectionKind}`);
        }
      }
      // Detach anything previously in this section but no longer selected.
      await trx.raw(`UPDATE "contestProblems" SET "sectionId" = NULL WHERE "sectionId" = ?`, [sectionId]);

      const attached = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const { rows } = await trx.raw(
          `INSERT INTO "contestProblems"
             ("contestId", "problemId", "sectionId", points, "bonusPoints", "orderIndex", "questionTimeLimitMinutes")
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT ("contestId", "problemId") DO UPDATE SET
             "sectionId" = EXCLUDED."sectionId",
             points = EXCLUDED.points,
             "bonusPoints" = EXCLUDED."bonusPoints",
             "orderIndex" = EXCLUDED."orderIndex",
             "questionTimeLimitMinutes" = EXCLUDED."questionTimeLimitMinutes"
           RETURNING *`,
          [
            contestId,
            item.problemId,
            sectionId,
            item.points ?? 100,
            item.bonusPoints ?? 0,
            i,
            item.questionTimeLimitMinutes ?? null,
          ]
        );
        attached.push(rows[0]);
      }

      await this.recalculateTotalMarks(sectionId, trx);
      return attached;
    });
  }

  /**
   * Section marks are derived, never trusted from the client — the builder shows
   * this number and the eventual scoring pass has to agree with it.
   */
  async recalculateTotalMarks(sectionId: string, trx?: any) {
    const runner = trx || db;
    const { rows } = await runner.raw(
      `SELECT
         COALESCE((SELECT SUM(marks) FROM contest_section_questions WHERE "sectionId" = ?), 0)
       + COALESCE((SELECT SUM(points + COALESCE("bonusPoints", 0)) FROM "contestProblems" WHERE "sectionId" = ?), 0)
       AS total`,
      [sectionId, sectionId]
    );
    const total = Number(rows[0]?.total || 0);
    await runner.raw(`UPDATE contest_sections SET "totalMarks" = ?, "updatedAt" = NOW() WHERE id = ?`, [
      total,
      sectionId,
    ]);
    return total;
  }
}

export default new ContestSectionRepository();
