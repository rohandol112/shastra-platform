import db from '../config/db';

/**
 * Reporting for a multi-section contest: section -> topic -> question.
 *
 * Two things this has to get right, because they are what make a report
 * trustworthy rather than merely plausible:
 *
 * 1. Denominators. With per-student random draws, a question is not served to
 *    everyone, so "40% got it right" must be out of the students who actually
 *    SAW it, not out of everyone who sat the section. Every accuracy below is
 *    over `servedTo`.
 * 2. Unanswered is not wrong. A skipped question and a wrong answer are
 *    different signals for a college deciding what to teach, so they are
 *    counted separately everywhere.
 */
export class ContestAnalyticsRepository {
  /** Sections with per-section participation and score spread. */
  async sectionSummary(contestId: string) {
    const { rows } = await db.raw(
      `SELECT s.id AS "sectionId", s.kind, s.title, s."totalMarks", s."questionsToServe",
              COUNT(a.id)::int AS "studentsEntered",
              COUNT(a.id) FILTER (WHERE a.status <> 'IN_PROGRESS')::int AS "studentsFinished",
              COALESCE(ROUND(AVG(a.score) FILTER (WHERE a.status <> 'IN_PROGRESS')::numeric, 2), 0) AS "avgScore",
              COALESCE(MAX(a.score) FILTER (WHERE a.status <> 'IN_PROGRESS'), 0) AS "maxScore",
              COALESCE(MIN(a.score) FILTER (WHERE a.status <> 'IN_PROGRESS'), 0) AS "minScore"
       FROM contest_sections s
       LEFT JOIN contest_section_attempts a ON a."sectionId" = s.id
       WHERE s."contestId" = ?
       GROUP BY s.id
       ORDER BY s."orderIndex" ASC`,
      [contestId]
    );
    return rows;
  }

  /**
   * Question-level stats for the MCQ sections, including which wrong option
   * pulled the most students — the distractor breakdown is usually the most
   * actionable part of a paper review.
   */
  async questionStats(contestId: string) {
    const { rows } = await db.raw(
      `WITH served AS (
         -- One row per (question, student actually shown it). servedQuestionIds
         -- is the frozen per-student paper; when it is null the student was
         -- shown the whole section.
         SELECT a."sectionId", a.id AS "attemptId", q.qid AS "questionId"
         FROM contest_section_attempts a
         JOIN LATERAL unnest(
                COALESCE(
                  a."servedQuestionIds",
                  ARRAY(SELECT csq."questionId" FROM contest_section_questions csq
                        WHERE csq."sectionId" = a."sectionId")
                )
              ) AS q(qid) ON TRUE
         WHERE a."contestId" = ?
       )
       SELECT s.kind AS "sectionKind", s.title AS "sectionTitle", s.id AS "sectionId",
              csq."questionId",
              COALESCE(NULLIF(csq.topic, ''), NULLIF(aq.topic, ''), 'Untagged') AS topic,
              aq.title, aq."questionText", aq.category, aq.difficulty,
              csq.marks, csq."negativeMarks", csq."orderIndex",
              COUNT(served."attemptId")::int AS "servedTo",
              COUNT(r.id) FILTER (WHERE r."selectedOptionId" IS NOT NULL)::int AS answered,
              COUNT(r.id) FILTER (WHERE r."isCorrect")::int AS correct,
              COUNT(r.id) FILTER (WHERE NOT r."isCorrect" AND r."selectedOptionId" IS NOT NULL)::int AS wrong,
              COALESCE(ROUND(AVG(r."marksAwarded")::numeric, 2), 0) AS "avgMarks"
       FROM contest_sections s
       JOIN contest_section_questions csq ON csq."sectionId" = s.id
       JOIN aptitude_questions aq ON aq.id = csq."questionId"
       LEFT JOIN served ON served."sectionId" = s.id AND served."questionId" = csq."questionId"
       LEFT JOIN contest_section_responses r
              ON r."attemptId" = served."attemptId" AND r."questionId" = csq."questionId"
       WHERE s."contestId" = ?
       GROUP BY s.id, s.kind, s.title, csq."questionId", csq.topic, aq.topic,
                aq.title, aq."questionText", aq.category, aq.difficulty,
                csq.marks, csq."negativeMarks", csq."orderIndex"
       ORDER BY s."orderIndex" ASC, csq."orderIndex" ASC`,
      [contestId, contestId]
    );

    const questionIds = rows.map((r: any) => r.questionId);
    if (questionIds.length === 0) return [];

    // Which option each student picked, so a paper review can see whether a
    // wrong answer was a near miss or a misconception.
    const { rows: options } = await db.raw(
      `SELECT o."questionId", o."optionKey", o."optionText", o."isCorrect",
              COUNT(r.id)::int AS "chosenBy"
       FROM aptitude_options o
       LEFT JOIN contest_section_responses r ON r."selectedOptionId" = o.id
        AND r."attemptId" IN (SELECT id FROM contest_section_attempts WHERE "contestId" = ?)
       WHERE o."questionId" = ANY(?)
       GROUP BY o.id, o."questionId", o."optionKey", o."optionText", o."isCorrect"
       ORDER BY o."optionKey" ASC`,
      [contestId, questionIds]
    );

    const byQuestion = options.reduce((acc: Record<string, any[]>, o: any) => {
      (acc[o.questionId] ||= []).push(o);
      return acc;
    }, {});

    return rows.map((r: any) => ({
      ...r,
      unanswered: Math.max(0, r.servedTo - r.answered),
      accuracy: r.servedTo > 0 ? Number(((r.correct / r.servedTo) * 100).toFixed(1)) : 0,
      options: byQuestion[r.questionId] || [],
    }));
  }

  /** Coding problems: who attempted, who solved, how many tries it took. */
  async problemStats(contestId: string) {
    const { rows } = await db.raw(
      `SELECT cp."problemId", p.title, p.slug, p.difficulty,
              cp.points, cp."orderIndex",
              COALESCE(NULLIF(cp.topic, ''), 'Untagged') AS topic,
              COUNT(DISTINCT s."userId")::int AS "attemptedBy",
              COUNT(DISTINCT s."userId") FILTER (WHERE s.status = 'ACCEPTED')::int AS "solvedBy",
              COUNT(s.id)::int AS "totalSubmissions",
              COUNT(s.id) FILTER (WHERE s.status = 'ACCEPTED')::int AS "acceptedSubmissions"
       FROM "contestProblems" cp
       JOIN problems p ON p.id = cp."problemId"
       LEFT JOIN submissions s ON s."contestId" = cp."contestId" AND s."problemId" = cp."problemId"
       WHERE cp."contestId" = ?
       GROUP BY cp."problemId", p.title, p.slug, p.difficulty, cp.points, cp."orderIndex", cp.topic
       ORDER BY cp."orderIndex" ASC`,
      [contestId]
    );

    return rows.map((r: any) => ({
      ...r,
      // Out of students who tried it, not out of everyone registered — a
      // problem nobody opened should not read as 0% difficulty.
      solveRate: r.attemptedBy > 0 ? Number(((r.solvedBy / r.attemptedBy) * 100).toFixed(1)) : 0,
      avgSubmissionsPerSolver:
        r.solvedBy > 0 ? Number((r.totalSubmissions / r.solvedBy).toFixed(2)) : 0,
    }));
  }

  /** Per student, per section, per topic — the row shape an export needs. */
  async studentBreakdown(contestId: string) {
    const { rows: students } = await db.raw(
      `SELECT u.id AS "userId", u.uid, u.username, u.email,
              u."firstName", u."lastName",
              COALESCE(cp.score, 0) AS "codingScore",
              COALESCE(cp."mcqScore", 0) AS "mcqScore",
              (COALESCE(cp.score, 0) + COALESCE(cp."mcqScore", 0)) AS "totalScore",
              cp."isDisqualified"
       FROM "contestParticipations" cp
       JOIN users u ON u.id = cp."userId"
       WHERE cp."contestId" = ?
       ORDER BY (COALESCE(cp.score, 0) + COALESCE(cp."mcqScore", 0)) DESC, u.username ASC`,
      [contestId]
    );
    if (students.length === 0) return { students: [], sectionScores: [], topicScores: [] };

    const { rows: sectionScores } = await db.raw(
      `SELECT a."userId", s.kind, s.title, a.score, a.status,
              a."correctAnswers", a."wrongAnswers", a.unanswered, a."totalQuestions"
       FROM contest_section_attempts a
       JOIN contest_sections s ON s.id = a."sectionId"
       WHERE a."contestId" = ?`,
      [contestId]
    );

    const { rows: topicScores } = await db.raw(
      `SELECT a."userId", s.kind AS "sectionKind",
              COALESCE(NULLIF(csq.topic, ''), NULLIF(aq.topic, ''), 'Untagged') AS topic,
              COUNT(r.id)::int AS answered,
              COUNT(r.id) FILTER (WHERE r."isCorrect")::int AS correct,
              COALESCE(SUM(r."marksAwarded"), 0) AS marks
       FROM contest_section_responses r
       JOIN contest_section_attempts a ON a.id = r."attemptId"
       JOIN contest_sections s ON s.id = a."sectionId"
       JOIN contest_section_questions csq
         ON csq."sectionId" = a."sectionId" AND csq."questionId" = r."questionId"
       JOIN aptitude_questions aq ON aq.id = r."questionId"
       WHERE a."contestId" = ?
       GROUP BY a."userId", s.kind, COALESCE(NULLIF(csq.topic, ''), NULLIF(aq.topic, ''), 'Untagged')`,
      [contestId]
    );

    // Coding is scored per problem rather than per response, so it is rolled up
    // separately and folded into the same per-student shape.
    const { rows: problemScores } = await db.raw(
      `SELECT s."userId", cp."problemId", p.title,
              COALESCE(NULLIF(cp.topic, ''), 'Untagged') AS topic,
              cp.points,
              BOOL_OR(s.status = 'ACCEPTED') AS solved,
              COUNT(s.id)::int AS attempts
       FROM submissions s
       JOIN "contestProblems" cp ON cp."contestId" = s."contestId" AND cp."problemId" = s."problemId"
       JOIN problems p ON p.id = cp."problemId"
       WHERE s."contestId" = ?
       GROUP BY s."userId", cp."problemId", p.title, cp.topic, cp.points`,
      [contestId]
    );

    return { students, sectionScores, topicScores, problemScores };
  }
}

export default new ContestAnalyticsRepository();
