import db from '../config/db';
import crypto from 'crypto';
import { calculateUnifiedScore } from '../services/assessment/assessmentDomain';

/**
 * Unbiased Fisher-Yates over a copy. crypto.randomInt rather than Math.random:
 * this decides which questions land on a graded paper, so it should not be
 * predictable, and randomInt carries none of the modulo bias of
 * `Math.random() * n | 0`.
 */
function shuffled<T>(items: T[]): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

export class ContestExamRepository {
  /**
   * Resumes this student's sitting of the section, or opens one.
   *
   * Re-entering never restarts the clock: `expiresAt` is fixed on the first
   * open, so navigating away and back cannot buy extra time. A section without
   * its own duration is bounded only by the contest end.
   *
   * The student's paper is drawn and frozen here, once. Recomputing it per
   * request would hand a different paper back on every refresh, so saved
   * answers would line up against the wrong questions and anything already
   * answered could vanish mid-exam.
   */
  async openAttempt(input: {
    contestId: string;
    sectionId: string;
    userId: string;
    durationMinutes: number | null;
    contestEndTime: Date | string;
  }) {
    const { rows: existing } = await db.raw(
      `SELECT * FROM contest_section_attempts WHERE "sectionId" = ? AND "userId" = ?`,
      [input.sectionId, input.userId]
    );
    if (existing.length > 0) return existing[0];

    const served = await this.drawPaper(input.sectionId);

    // Never let a section timer outlive the contest itself.
    const { rows } = await db.raw(
      `INSERT INTO contest_section_attempts
         ("contestId", "sectionId", "userId", "expiresAt", "servedQuestionIds")
       VALUES (?, ?, ?, CASE WHEN ?::int IS NULL THEN ?::timestamptz
                             ELSE LEAST(NOW() + (?::int * interval '1 minute'), ?::timestamptz) END,
               ?::uuid[])
       ON CONFLICT ("sectionId", "userId") DO UPDATE SET "userId" = EXCLUDED."userId"
       RETURNING *`,
      [
        input.contestId,
        input.sectionId,
        input.userId,
        input.durationMinutes,
        input.contestEndTime,
        input.durationMinutes,
        input.contestEndTime,
        served,
      ]
    );
    return rows[0];
  }

  /**
   * Picks this student's questions: a random draw of `questionsToServe` from the
   * section pool (or all of them), shuffled unless the section opts out.
   */
  private async drawPaper(sectionId: string): Promise<string[]> {
    const { rows: sections } = await db.raw(
      `SELECT "questionsToServe", "shuffleQuestions" FROM contest_sections WHERE id = ?`,
      [sectionId]
    );
    const section = sections[0] || {};

    const { rows: pool } = await db.raw(
      `SELECT "questionId" FROM contest_section_questions
       WHERE "sectionId" = ? ORDER BY "orderIndex" ASC`,
      [sectionId]
    );
    const ids = pool.map((r: any) => r.questionId as string);
    if (ids.length === 0) return [];

    const serve = Number(section.questionsToServe) > 0 ? Number(section.questionsToServe) : ids.length;

    // A draw is inherently a shuffle, so only a full paper can keep author
    // order — otherwise the subset would always be a sorted slice of the pool.
    if (serve >= ids.length) return section.shuffleQuestions === false ? ids : shuffled<string>(ids);
    return shuffled<string>(ids).slice(0, serve);
  }

  async findAttempt(attemptId: string) {
    const { rows } = await db.raw(
      `SELECT a.*, s.kind
       FROM contest_section_attempts a
       JOIN contest_sections s ON s.id = a."sectionId"
       WHERE a.id::text = ?`,
      [attemptId]
    );
    return rows[0] || null;
  }

  async findAttemptForUser(sectionId: string, userId: string) {
    const { rows } = await db.raw(
      `SELECT * FROM contest_section_attempts WHERE "sectionId" = ? AND "userId" = ?`,
      [sectionId, userId]
    );
    return rows[0] || null;
  }

  /**
   * This student's paper, answer key stripped, plus any saved answer.
   *
   * When the attempt has a frozen `servedQuestionIds`, that list decides both
   * which questions appear and in what order — so two students sitting the same
   * section can get different papers, and each sees the same one every refresh.
   */
  async getSectionPaper(sectionId: string, attemptId: string | null) {
    let served: string[] | null = null;
    if (attemptId) {
      const { rows } = await db.raw(
        `SELECT "servedQuestionIds" FROM contest_section_attempts WHERE id = ?`,
        [attemptId]
      );
      const ids = rows[0]?.servedQuestionIds;
      if (Array.isArray(ids) && ids.length > 0) served = ids;
    }

    const { rows: questions } = await db.raw(
      served
        ? // WITH ORDINALITY preserves the stored order — the array is the paper.
          `SELECT csq."questionId", csq.marks, csq."negativeMarks", ord.n AS "orderIndex",
                  COALESCE(csq."questionTimeLimitMinutes", q."questionTimeLimitMinutes") AS "questionTimeLimitMinutes",
                  q.title, q."questionText", q.category, q.difficulty,
                  q.image_media_id AS "imageMediaId"
           FROM unnest(?::uuid[]) WITH ORDINALITY AS ord(qid, n)
           JOIN contest_section_questions csq
             ON csq."sectionId" = ? AND csq."questionId" = ord.qid
           JOIN aptitude_questions q ON q.id = csq."questionId"
           ORDER BY ord.n ASC`
        : `SELECT csq."questionId", csq.marks, csq."negativeMarks", csq."orderIndex",
                  COALESCE(csq."questionTimeLimitMinutes", q."questionTimeLimitMinutes") AS "questionTimeLimitMinutes",
                  q.title, q."questionText", q.category, q.difficulty,
                  q.image_media_id AS "imageMediaId"
           FROM contest_section_questions csq
           JOIN aptitude_questions q ON q.id = csq."questionId"
           WHERE csq."sectionId" = ?
           ORDER BY csq."orderIndex" ASC`,
      served ? [served, sectionId] : [sectionId]
    );
    if (questions.length === 0) return [];

    const ids = questions.map((q: any) => q.questionId);

    // isCorrect is deliberately absent — this payload goes to the student.
    const { rows: options } = await db.raw(
      `SELECT id, "questionId", "optionKey", "optionText", "orderIndex", "imageMediaId", "imageUrl"
       FROM aptitude_options WHERE "questionId" = ANY(?) ORDER BY "orderIndex" ASC`,
      [ids]
    );

    let answers: Record<string, string | null> = {};
    if (attemptId) {
      const { rows: responses } = await db.raw(
        `SELECT "questionId", "selectedOptionId" FROM contest_section_responses WHERE "attemptId" = ?`,
        [attemptId]
      );
      answers = responses.reduce((acc: Record<string, string | null>, r: any) => {
        acc[r.questionId] = r.selectedOptionId;
        return acc;
      }, {});
    }

    return questions.map((q: any) => ({
      ...q,
      options: options.filter((o: any) => o.questionId === q.questionId),
      selectedOptionId: answers[q.questionId] ?? null,
    }));
  }

  /**
   * The candidate's view of problems in a CODING, AI_ASSISTED_CODE, or PROMPT_ENGINEERING section.
   * Internal authoring fields and hidden test cases are strictly excluded.
   */
  async getSectionProblems(sectionId: string, userId: string, contestId: string) {
    const { rows: problems } = await db.raw(
      `SELECT cp."problemId", cp.points, cp."bonusPoints", cp."orderIndex",
              COALESCE(cp."questionTimeLimitMinutes", p."questionTimeLimitMinutes") AS "questionTimeLimitMinutes",
              p.title, p.slug, p.difficulty, p.statement, p.constraints,
              p."inputFormat", p."outputFormat", p.examples, p.type,
              p."aiSubtype", p."aiEnabled", p."aiTokenBudget", p."starterCode", p."aiAllowedFullCode"
       FROM "contestProblems" cp
       JOIN problems p ON p.id = cp."problemId"
       WHERE cp."sectionId" = ?
       ORDER BY cp."orderIndex" ASC`,
      [sectionId]
    );

    if (problems.length === 0) return [];

    const problemIds = problems.map((p: any) => p.problemId);

    // Fetch visible test cases only
    const { rows: visibleCases } = await db.raw(
      `SELECT id, "problemId", input, "expectedOutput", explanation, "orderIndex", "evaluatorType", "evaluatorConfig"
       FROM "testCases"
       WHERE "problemId" = ANY(?) AND "isHidden" = false
       ORDER BY "orderIndex" ASC`,
      [problemIds]
    );

    const casesByProblem = visibleCases.reduce((acc: Record<string, any[]>, tc: any) => {
      (acc[tc.problemId] ||= []).push(tc);
      return acc;
    }, {});

    // Fetch candidate's best submission status for each problem in this contest
    const { rows: codingSubs } = await db.raw(
      `SELECT DISTINCT ON ("problemId") "problemId", id, status, score, language, "createdAt"
       FROM submissions
       WHERE "contestId" = ? AND "userId" = ? AND "problemId" = ANY(?)
       ORDER BY "problemId", score DESC NULLS LAST, "createdAt" DESC`,
      [contestId, userId, problemIds]
    );

    let promptSubs: any[] = [];
    try {
      const { rows } = await db.raw(
        `SELECT DISTINCT ON ("problemId") "problemId", id, status, score, "promptText", "passedCount", "totalCount", "createdAt"
         FROM prompt_submissions
         WHERE "contestId" = ? AND "userId" = ? AND "problemId" = ANY(?)
         ORDER BY "problemId", score DESC NULLS LAST, "createdAt" DESC`,
        [contestId, userId, problemIds]
      );
      promptSubs = rows;
    } catch {
      promptSubs = [];
    }

    const codingSubsByProblem = new Map(codingSubs.map((s: any) => [s.problemId, s]));
    const promptSubsByProblem = new Map(promptSubs.map((s: any) => [s.problemId, s]));

    return problems.map((p: any) => {
      const isPrompt = p.type === 'PROMPT_ENGINEERING';
      const userSub = isPrompt ? promptSubsByProblem.get(p.problemId) : codingSubsByProblem.get(p.problemId);
      return {
        id: p.problemId,
        title: p.title,
        slug: p.slug,
        difficulty: p.difficulty,
        statement: p.statement,
        constraints: p.constraints,
        inputFormat: p.inputFormat,
        outputFormat: p.outputFormat,
        type: p.type || 'STANDARD',
        aiSubtype: p.aiSubtype,
        aiEnabled: p.aiEnabled,
        aiTokenBudget: p.aiTokenBudget,
        starterCode: p.starterCode,
        aiAllowedFullCode: p.aiAllowedFullCode,
        points: p.points,
        bonusPoints: p.bonusPoints,
        questionTimeLimitMinutes: p.questionTimeLimitMinutes,
        orderIndex: p.orderIndex,
        sampleTestCases: casesByProblem[p.problemId] || [],
        userSubmission: userSub
          ? {
              id: userSub.id,
              status: userSub.status,
              score: Number(userSub.score || 0),
              submittedAt: userSub.createdAt,
            }
          : null,
      };
    });
  }

  /** Returns the effective candidate timer for an item attached to a section. */
  async getItemTimerConfig(sectionId: string, itemType: 'MCQ' | 'PROBLEM', itemId: string) {
    const query = itemType === 'MCQ'
      ? `SELECT csq."questionId" AS "itemId",
                COALESCE(csq."questionTimeLimitMinutes", q."questionTimeLimitMinutes") AS "questionTimeLimitMinutes"
           FROM contest_section_questions csq
           JOIN aptitude_questions q ON q.id = csq."questionId"
          WHERE csq."sectionId" = ? AND csq."questionId" = ?
          LIMIT 1`
      : `SELECT cp."problemId" AS "itemId",
                COALESCE(cp."questionTimeLimitMinutes", p."questionTimeLimitMinutes") AS "questionTimeLimitMinutes"
           FROM "contestProblems" cp
           JOIN problems p ON p.id = cp."problemId"
          WHERE cp."sectionId" = ? AND cp."problemId" = ?
          LIMIT 1`;
    const { rows } = await db.raw(query, [sectionId, itemId]);
    return rows[0] || null;
  }

  /**
   * Records an answer and grades it immediately.
   *
   * Marks come from contest_section_questions, not the question's own points:
   * the same bank question can be worth different marks in different contests,
   * and the section's value is the one the admin actually set.
   */
  async saveResponse(input: {
    attemptId: string;
    sectionId: string;
    questionId: string;
    selectedOptionId: string | null;
    timeSpentSeconds?: number;
  }) {
    return await db.transaction(async (trx) => {
      // Finish and answer take the same lock, so an answer cannot land after scoring.
      const { rows: attemptRows } = await trx.raw(
        `SELECT a."servedQuestionIds"
         FROM contest_section_attempts a
         JOIN contests c ON c.id = a."contestId"
         WHERE a.id::text = ? AND a."sectionId" = ? AND a.status = 'IN_PROGRESS'
           AND (a."expiresAt" IS NULL OR a."expiresAt" > NOW())
           AND CASE
                 WHEN c.duration IS NULL THEN c."endTime"
                 ELSE LEAST(c."endTime", c."startTime" + (c.duration * interval '1 minute'))
               END > NOW()
         FOR UPDATE OF a`,
        [input.attemptId, input.sectionId]
      );
      if (attemptRows.length === 0) throw new Error('This section is already submitted or expired');

      const { rows: link } = await trx.raw(
        `SELECT marks, "negativeMarks" FROM contest_section_questions WHERE "sectionId" = ? AND "questionId" = ?`,
        [input.sectionId, input.questionId]
      );
      if (link.length === 0) throw new Error('That question is not part of this section');

      // Being in the section is not enough once papers differ per student.
      const served = attemptRows[0].servedQuestionIds;
      if (Array.isArray(served) && served.length > 0 && !served.includes(input.questionId)) {
        throw new Error('That question is not part of your paper');
      }

      const marks = Number(link[0].marks);
      const negativeMarks = Number(link[0].negativeMarks);
      let optionId: string | null = null;
      let isCorrect = false;

      if (input.selectedOptionId) {
        const { rows: options } = await trx.raw(
          `SELECT id, "isCorrect" FROM aptitude_options
           WHERE (id::text = ? OR "optionKey" = ?) AND "questionId" = ? LIMIT 1`,
          [input.selectedOptionId, input.selectedOptionId, input.questionId]
        );
        if (options.length === 0) throw new Error('That option does not belong to this question');
        optionId = options[0].id;
        isCorrect = Boolean(options[0].isCorrect);
      }

      const marksAwarded = optionId === null ? 0 : isCorrect ? marks : -negativeMarks;
      const { rows } = await trx.raw(
        `INSERT INTO contest_section_responses
           ("attemptId", "questionId", "selectedOptionId", "isCorrect", "marksAwarded", "timeSpentSeconds")
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT ("attemptId", "questionId") DO UPDATE SET
           "selectedOptionId" = EXCLUDED."selectedOptionId",
           "isCorrect" = EXCLUDED."isCorrect",
           "marksAwarded" = EXCLUDED."marksAwarded",
           "timeSpentSeconds" = contest_section_responses."timeSpentSeconds" + EXCLUDED."timeSpentSeconds",
           "updatedAt" = NOW()
         RETURNING *`,
        [input.attemptId, input.questionId, optionId, isCorrect, marksAwarded, input.timeSpentSeconds ?? 0]
      );

      await trx.raw(
        `UPDATE contest_section_attempts
         SET "lastHeartbeatAt" = NOW(), "updatedAt" = NOW()
         WHERE id = ?`,
        [input.attemptId],
      );

      return rows[0];
    });
  }

  /** Totals the attempt and closes it. Safe to call twice. */
  async finishAttempt(attemptId: string, status: 'COMPLETED' | 'TIMED_OUT' = 'COMPLETED') {
    return await db.transaction(async (trx) => {
      const { rows: attempts } = await trx.raw(
        `SELECT * FROM contest_section_attempts WHERE id = ? FOR UPDATE`,
        [attemptId]
      );
      if (attempts.length === 0) throw new Error('Attempt not found');
      const attempt = attempts[0];
      if (attempt.status !== 'IN_PROGRESS') return attempt;

      // Count the questions THIS student was given, not the section pool. With
      // a per-student draw the pool can be far larger, and scoring against it
      // would mark every unserved question as unanswered.
      const servedCount = Array.isArray(attempt.servedQuestionIds) ? attempt.servedQuestionIds.length : 0;
      let totalQuestions = servedCount;
      if (totalQuestions === 0) {
        const { rows: totals } = await trx.raw(
          `SELECT COUNT(*)::int AS "totalQuestions"
           FROM contest_section_questions WHERE "sectionId" = ?`,
          [attempt.sectionId]
        );
        totalQuestions = totals[0].totalQuestions;
      }

      const { rows: stats } = await trx.raw(
        `SELECT COUNT(*) FILTER (WHERE "selectedOptionId" IS NOT NULL)::int AS answered,
                COUNT(*) FILTER (WHERE "isCorrect")::int AS correct,
                COUNT(*) FILTER (WHERE NOT "isCorrect" AND "selectedOptionId" IS NOT NULL)::int AS wrong,
                COALESCE(SUM("marksAwarded"), 0) AS "totalScore"
         FROM contest_section_responses WHERE "attemptId" = ?`,
        [attemptId]
      );

      const answered = stats[0].answered;
      const { rows: updated } = await trx.raw(
        `UPDATE contest_section_attempts
         SET status = ?, "completedAt" = COALESCE("completedAt", NOW()),
             score = ?, "totalQuestions" = ?, "correctAnswers" = ?, "wrongAnswers" = ?, unanswered = ?,
             "updatedAt" = NOW()
         WHERE id = ?
         RETURNING *`,
        [
          status,
          Number(stats[0].totalScore),
          totalQuestions,
          stats[0].correct,
          stats[0].wrong,
          Math.max(0, totalQuestions - answered),
          attemptId,
        ]
      );

      return updated[0];
    });
  }

  /** Every section sitting this student has in a contest. */
  async listAttempts(contestId: string, userId: string) {
    const { rows } = await db.raw(
      `SELECT a.*, s.kind, s.title
       FROM contest_section_attempts a
       JOIN contest_sections s ON s.id = a."sectionId"
       WHERE a."contestId" = ? AND a."userId" = ?
       ORDER BY s."orderIndex" ASC`,
      [contestId, userId]
    );
    return rows;
  }

  /**
   * Recomputes the complete unified standing idempotently.
   *
   * Legacy `score` remains the non-MCQ bucket and `mcqScore` remains the MCQ
   * bucket, so existing leaderboard queries (`score + mcqScore`) continue to
   * work. Standard Judge0 problems are sourced from accepted contest
   * submissions; AI/prompt sections are sourced from their section attempts.
   */
  async syncParticipationScore(contestId: string, userId: string) {
    const { rows: attempts } = await db.raw(
      `SELECT a.score, s.kind, s.title
       FROM contest_section_attempts a
       JOIN contest_sections s ON s.id = a."sectionId"
       WHERE a."contestId" = ? AND a."userId" = ? AND a.status <> 'IN_PROGRESS'`,
      [contestId, userId]
    );

    const { rows: codingSubmissions } = await db.raw(
      `SELECT cp."problemId", COALESCE(s.kind, 'CODING') AS "sectionKind",
              CASE WHEN EXISTS (
                SELECT 1 FROM submissions accepted
                WHERE accepted."contestId" = cp."contestId"
                  AND accepted."userId" = ?
                  AND accepted."problemId" = cp."problemId"
                  AND accepted.status = 'ACCEPTED'
              ) THEN COALESCE(cp.points, 100) + COALESCE(cp."bonusPoints", 0) ELSE 0 END AS score
       FROM "contestProblems" cp
       LEFT JOIN contest_sections s ON s.id = cp."sectionId"
       WHERE cp."contestId" = ?`,
      [userId, contestId],
    );

    const unified = calculateUnifiedScore({
      codingSubmissions: codingSubmissions.filter(
        (row: any) => row.sectionKind !== 'AI_ASSISTED_CODE' && row.sectionKind !== 'PROMPT_ENGINEERING',
      ),
      sectionAttempts: attempts,
    });

    const { rows } = await db.raw(
      `UPDATE "contestParticipations"
       SET "mcqScore" = ?,
           "sectionScores" = ?::jsonb,
           score = ?,
           "lastSubmissionAt" = (
             SELECT MAX(s."createdAt")
             FROM submissions s
             WHERE s."contestId" = ? AND s."userId" = ? AND s.status = 'ACCEPTED'
           )
       WHERE "contestId" = ? AND "userId" = ?
       RETURNING score, "mcqScore", "sectionScores"`,
      [unified.mcqScore, JSON.stringify(unified.sectionScores), unified.score, contestId, userId, contestId, userId]
    );

    if (rows.length === 0) return null;
    return {
      score: Number(rows[0].score),
      totalScore: unified.totalScore,
      mcqScore: Number(rows[0].mcqScore),
      sectionScores: rows[0].sectionScores,
    };
  }
}

export default new ContestExamRepository();
