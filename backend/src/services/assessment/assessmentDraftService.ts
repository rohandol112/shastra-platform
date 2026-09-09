import db from '../../config/db';

export type AssessmentDraftKind = 'CODE' | 'PROMPT';

export interface AssessmentDraftInput {
  userId: string;
  problemId: string;
  contestId?: string | null;
  sectionId?: string | null;
  attemptId?: string | null;
  kind: AssessmentDraftKind;
  content: Record<string, unknown>;
}

/**
 * Small PostgreSQL-backed draft store. The advisory lock matters for practice
 * drafts because PostgreSQL UNIQUE constraints treat NULL attempt ids as
 * distinct values; the exact read/update is therefore serialized explicitly.
 */
export class AssessmentDraftService {
  async get(input: Omit<AssessmentDraftInput, 'content'>): Promise<any | null> {
    const { rows } = await db.raw(
      `SELECT id, "userId", "contestId", "sectionId", "attemptId", "problemId", kind, content, version, "updatedAt"
       FROM assessment_drafts
       WHERE "userId" = ? AND "problemId" = ? AND kind = ?
         AND "contestId" IS NOT DISTINCT FROM CAST(? AS uuid)
         AND "sectionId" IS NOT DISTINCT FROM CAST(? AS uuid)
         AND "attemptId" IS NOT DISTINCT FROM CAST(? AS uuid)
       ORDER BY "updatedAt" DESC LIMIT 1`,
      [
        input.userId,
        input.problemId,
        input.kind,
        input.contestId ?? null,
        input.sectionId ?? null,
        input.attemptId ?? null,
      ],
    );
    return rows[0] || null;
  }

  async save(input: AssessmentDraftInput): Promise<any> {
    return db.transaction(async (trx) => {
      const lockKey = `assessment-draft:${input.userId}:${input.problemId}:${input.kind}:${input.contestId || 'practice'}:${input.sectionId || 'none'}:${input.attemptId || 'none'}`;
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [lockKey]);
      const { rows: existing } = await trx.raw(
        `SELECT id, version FROM assessment_drafts
         WHERE "userId" = ? AND "problemId" = ? AND kind = ?
           AND "contestId" IS NOT DISTINCT FROM CAST(? AS uuid)
           AND "sectionId" IS NOT DISTINCT FROM CAST(? AS uuid)
           AND "attemptId" IS NOT DISTINCT FROM CAST(? AS uuid)
         ORDER BY "updatedAt" DESC LIMIT 1
         FOR UPDATE`,
        [
          input.userId,
          input.problemId,
          input.kind,
          input.contestId ?? null,
          input.sectionId ?? null,
          input.attemptId ?? null,
        ],
      );

      if (existing.length > 0) {
        const { rows } = await trx.raw(
          `UPDATE assessment_drafts
           SET content = ?::jsonb, version = version + 1, "updatedAt" = NOW()
           WHERE id = ?
           RETURNING id, "userId", "contestId", "sectionId", "attemptId", "problemId", kind, content, version, "updatedAt"`,
          [JSON.stringify(input.content), existing[0].id],
        );
        return rows[0];
      }

      const { rows } = await trx.raw(
        `INSERT INTO assessment_drafts
           ("userId", "contestId", "sectionId", "attemptId", "problemId", kind, content, version, "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, 1, NOW(), NOW())
         RETURNING id, "userId", "contestId", "sectionId", "attemptId", "problemId", kind, content, version, "updatedAt"`,
        [input.userId, input.contestId ?? null, input.sectionId ?? null, input.attemptId ?? null, input.problemId, input.kind, JSON.stringify(input.content)],
      );
      return rows[0];
    });
  }
}

export const assessmentDraftService = new AssessmentDraftService();
