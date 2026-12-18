import db from '../config/db';
import {
  getQuestionAssessmentDeadline,
  isQuestionAssessmentExpired,
} from '../services/assessment/assessmentTiming';

export type AssessmentItemType = 'MCQ' | 'PROBLEM';

export interface StartAssessmentItemInput {
  attemptId: string;
  userId: string;
  itemType: AssessmentItemType;
  itemId: string;
  timeLimitMinutes: number | null;
  sectionExpiresAt?: Date | string | null;
  contestDeadline?: Date | string | null;
}

export class ContestQuestionAttemptRepository {
  async startOrGet(input: StartAssessmentItemInput) {
    return await db.transaction(async (trx) => {
      const { rows: attempts } = await trx.raw(
        `SELECT id, "sectionId", "contestId", status, "expiresAt"
         FROM contest_section_attempts
         WHERE id = ? AND "userId" = ?
         FOR UPDATE`,
        [input.attemptId, input.userId],
      );
      if (attempts.length === 0) throw new Error('Attempt not found or not owned by this user');

      const { rows: existing } = await trx.raw(
        `SELECT * FROM contest_question_attempts
         WHERE "attemptId" = ? AND "itemType" = ? AND "itemId" = ?
         LIMIT 1`,
        [input.attemptId, input.itemType, input.itemId],
      );
      if (existing.length > 0) return existing[0];

      const startedAt = new Date();
      const expiresAt = getQuestionAssessmentDeadline({
        startedAt,
        timeLimitMinutes: input.timeLimitMinutes,
        sectionExpiresAt: input.sectionExpiresAt,
        contestDeadline: input.contestDeadline,
      });

      const { rows: inserted } = await trx.raw(
        `INSERT INTO contest_question_attempts
           ("attemptId", "itemType", "itemId", "timeLimitMinutes", "startedAt", "expiresAt")
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT ("attemptId", "itemType", "itemId") DO NOTHING
         RETURNING *`,
        [input.attemptId, input.itemType, input.itemId, input.timeLimitMinutes, startedAt, expiresAt],
      );
      if (inserted.length > 0) return inserted[0];

      const { rows: raced } = await trx.raw(
        `SELECT * FROM contest_question_attempts
         WHERE "attemptId" = ? AND "itemType" = ? AND "itemId" = ?
         LIMIT 1`,
        [input.attemptId, input.itemType, input.itemId],
      );
      return raced[0];
    });
  }

  isExpired(timer: { expiresAt?: Date | string | null } | null | undefined, now: Date | string | number = new Date()) {
    return isQuestionAssessmentExpired(timer?.expiresAt, now);
  }
}

export const contestQuestionAttemptRepository = new ContestQuestionAttemptRepository();
