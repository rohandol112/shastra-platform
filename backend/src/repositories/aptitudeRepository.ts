import db from '../config/db';
import { isAttemptExpired } from '../services/aptitudeTiming';

export interface CreateOptionDTO {
  optionKey: string;
  optionText: string;
  isCorrect?: boolean;
  orderIndex?: number;
  imageMediaId?: string | null;
  imageUrl?: string | null;
}

export interface CreateQuestionDTO {
  title: string;
  questionText: string;
  category?: string;
  difficulty?: string;
  points?: number;
  negativePoints?: number;
  explanation?: string;
  /** Free-text sub-section (SQL, DSA, OS...) used to group results. */
  topic?: string | null;
  /** Candidate-facing timer; null means use the section/contest clock only. */
  questionTimeLimitMinutes?: number | null;
  imageMediaId?: string | null;
  createdBy?: string;
  options: CreateOptionDTO[];
}

export interface CreateTestDTO {
  title: string;
  slug: string;
  description?: string;
  durationMinutes?: number;
  isPublic?: boolean;
  status?: string;
  allowRetake?: boolean;
  maxAttempts?: number;
  createdBy?: string;
  questionIds?: string[];
}

export class AptitudeRepository {
  async createQuestion(data: CreateQuestionDTO) {
    return await db.transaction(async (trx) => {
      const { rows: questions } = await trx.raw(
        `INSERT INTO aptitude_questions 
         (title, "questionText", category, difficulty, points, "negativePoints", explanation, topic,
          "questionTimeLimitMinutes", image_media_id, "createdBy")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING *`,
        [
          data.title,
          data.questionText,
          data.category || 'QUANTITATIVE',
          data.difficulty || 'MEDIUM',
          data.points ?? 10,
          data.negativePoints ?? 0,
          data.explanation || null,
          data.topic || null,
          data.questionTimeLimitMinutes ?? null,
          data.imageMediaId || null,
          data.createdBy || null,
        ]
      );

      const question = questions[0];
      const createdOptions = [];

      for (let i = 0; i < data.options.length; i++) {
        const opt = data.options[i];
        const { rows: options } = await trx.raw(
          `INSERT INTO aptitude_options
           ("questionId", "optionKey", "optionText", "isCorrect", "orderIndex", "imageMediaId", "imageUrl")
           VALUES (?, ?, ?, ?, ?, ?, ?)
           RETURNING *`,
          [
            question.id,
            opt.optionKey,
            opt.optionText,
            opt.isCorrect ?? false,
            opt.orderIndex ?? i + 1,
            opt.imageMediaId || null,
            opt.imageUrl || null,
          ]
        );
        createdOptions.push(options[0]);
      }

      return {
        ...question,
        options: createdOptions,
      };
    });
  }

  async createTest(data: CreateTestDTO) {
    return await db.transaction(async (trx) => {
      const { rows: tests } = await trx.raw(
        `INSERT INTO aptitude_tests
         (title, slug, description, "durationMinutes", "isPublic", status, "allowRetake", "maxAttempts", "createdBy")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING *`,
        [
          data.title,
          data.slug,
          data.description || '',
          data.durationMinutes ?? 30,
          data.isPublic ?? false,
          data.status || 'DRAFT',
          data.allowRetake ?? false,
          data.maxAttempts ?? 1,
          data.createdBy || null,
        ]
      );

      const testObj = tests[0];
      const linkedQuestions = [];
      let totalMarks = 0;

      if (data.questionIds && data.questionIds.length > 0) {
        for (let i = 0; i < data.questionIds.length; i++) {
          const qId = data.questionIds[i];
          const { rows: qRows } = await trx.raw(`SELECT points FROM aptitude_questions WHERE id = ?`, [qId]);
          const points = qRows.length > 0 ? qRows[0].points : 10;
          totalMarks += points;

          const { rows: linkRows } = await trx.raw(
            `INSERT INTO aptitude_test_questions
             ("testId", "questionId", "orderIndex", marks)
             VALUES (?, ?, ?, ?)
             RETURNING *`,
            [testObj.id, qId, i + 1, points]
          );
          linkedQuestions.push(linkRows[0]);
        }

        await trx.raw(`UPDATE aptitude_tests SET "totalMarks" = ? WHERE id = ?`, [totalMarks, testObj.id]);
        testObj.totalMarks = totalMarks;
      }

      return {
        ...testObj,
        questions: linkedQuestions,
      };
    });
  }

  async startTestAttempt(data: { testId: string; userId: string }) {
    return await db.transaction(async (trx) => {
      // Serialize starts for one candidate/test pair. This closes the
      // check-then-insert race even before the partial unique index is added.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`aptitude:${data.testId}:${data.userId}`]);

      const { rows: existing } = await trx.raw(
        `SELECT * FROM aptitude_attempts
         WHERE "testId" = ? AND "userId" = ? AND status = 'IN_PROGRESS'
         LIMIT 1`,
        [data.testId, data.userId]
      );

      if (existing.length > 0) return existing[0];

      const { rows: attempts } = await trx.raw(
        `INSERT INTO aptitude_attempts ("testId", "userId", status)
         VALUES (?, ?, 'IN_PROGRESS')
         RETURNING *`,
        [data.testId, data.userId]
      );

      return attempts[0];
    });
  }

  async submitQuestionResponse(data: { attemptId: string; userId: string; questionId: string; selectedOptionId: string }) {
    let timedOut = false;
    const response = await db.transaction(async (trx) => {
      const { rows: attempts } = await trx.raw(
        `SELECT att.*, t."durationMinutes", q.points, q."negativePoints"
         FROM aptitude_attempts att
         JOIN aptitude_tests t ON t.id = att."testId"
         JOIN aptitude_test_questions atq ON atq."testId" = att."testId" AND atq."questionId" = ?
         JOIN aptitude_questions q ON q.id = atq."questionId"
         WHERE att.id = ? AND att."userId" = ?
           AND att.status = 'IN_PROGRESS'
           AND t."isPublic" = true AND t.status = 'PUBLISHED'
         FOR UPDATE OF att`,
        [data.questionId, data.attemptId, data.userId]
      );
      if (attempts.length === 0) {
        throw new Error('Attempt not found, not owned, expired, or question is not part of this test');
      }

      const attempt = attempts[0];
      if (isAttemptExpired(attempt.startedAt, Number(attempt.durationMinutes))) {
        timedOut = true;
        await trx.raw(
          `UPDATE aptitude_attempts SET status = 'TIMED_OUT', "completedAt" = NOW()
           WHERE id = ? AND status = 'IN_PROGRESS'`,
          [data.attemptId]
        );
        return null;
      }

      const { rows: options } = await trx.raw(
        // id is cast to text so an option KEY ("A") is accepted alongside a
        // UUID. Comparing a uuid column against "A" makes Postgres throw
        // `invalid input syntax for type uuid` before the optionKey branch is
        // ever reached, so answering by key could never work.
        `SELECT id, "isCorrect" FROM aptitude_options
         WHERE (id::text = ? OR "optionKey" = ?) AND "questionId" = ? LIMIT 1`,
        [data.selectedOptionId, data.selectedOptionId, data.questionId]
      );
      if (options.length === 0) throw new Error('Selected option is not valid for this question');

      const isCorrect = Boolean(options[0].isCorrect);
      const points = Number(attempt.points) || 10;
      const negativePoints = Number(attempt.negativePoints) || 0;
      const marksAwarded = isCorrect ? points : -negativePoints;

      const { rows: responses } = await trx.raw(
        `INSERT INTO aptitude_responses
         ("attemptId", "questionId", "selectedOptionId", "isCorrect", "marksAwarded")
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT ("attemptId", "questionId") DO UPDATE
         SET "selectedOptionId" = EXCLUDED."selectedOptionId",
             "isCorrect" = EXCLUDED."isCorrect",
             "marksAwarded" = EXCLUDED."marksAwarded"
         RETURNING *`,
        [data.attemptId, data.questionId, options[0].id, isCorrect, marksAwarded]
      );

      const saved = responses[0];
      // An in-progress candidate must receive acknowledgement only. Returning
      // isCorrect or marksAwarded here turns the answer endpoint into an
      // answer-key oracle one question at a time.
      return {
        id: saved.id,
        attemptId: saved.attemptId,
        questionId: saved.questionId,
        selectedOptionId: saved.selectedOptionId,
        createdAt: saved.createdAt,
      };
    });
    if (timedOut) throw new Error('Attempt time has expired');
    return response;
  }

  async completeTestAttempt(attemptId: string, userId: string) {
    return await db.transaction(async (trx) => {
      const { rows: attempts } = await trx.raw(
        `SELECT att.*, t."durationMinutes"
         FROM aptitude_attempts att
         JOIN aptitude_tests t ON t.id = att."testId"
         WHERE att.id = ? AND att."userId" = ?
           AND t."isPublic" = true AND t.status = 'PUBLISHED'
         FOR UPDATE OF att`,
        [attemptId, userId]
      );
      if (attempts.length === 0) throw new Error('Attempt not found or not owned by this user');
      const attempt = attempts[0];
      if (attempt.status !== 'IN_PROGRESS') return attempt;

      const timedOut = isAttemptExpired(attempt.startedAt, Number(attempt.durationMinutes));

      const { rows: questions } = await trx.raw(
        `SELECT COUNT(*) as total FROM aptitude_test_questions WHERE "testId" = ?`,
        [attempt.testId]
      );
      const totalQuestions = parseInt(questions[0].total, 10);

      const { rows: resStats } = await trx.raw(
        `SELECT 
           COUNT(*) as answered,
           COUNT(*) FILTER (WHERE "isCorrect" = true) as correct,
           COUNT(*) FILTER (WHERE "isCorrect" = false) as wrong,
           -- Alias MUST stay quoted. Unquoted, Postgres folds it to
           -- "totalscore", the code below reads .totalScore, gets undefined,
           -- and parseFloat(undefined) writes NaN as the attempt's score.
           COALESCE(SUM("marksAwarded"), 0) as "totalScore"
         FROM aptitude_responses r
         JOIN aptitude_test_questions atq
           ON atq."testId" = ? AND atq."questionId" = r."questionId"
         WHERE r."attemptId" = ?`,
        [attempt.testId, attemptId]
      );

      const answered = parseInt(resStats[0].answered, 10);
      const correct = parseInt(resStats[0].correct, 10);
      const wrong = parseInt(resStats[0].wrong, 10);
      const totalScore = parseFloat(resStats[0].totalScore);
      const unanswered = Math.max(0, totalQuestions - answered);

      const { rows: updated } = await trx.raw(
        `UPDATE aptitude_attempts
         SET status = ?,
             "completedAt" = NOW(),
             score = ?,
             "totalQuestions" = ?,
             "correctAnswers" = ?,
             "wrongAnswers" = ?,
             unanswered = ?
         WHERE id = ? AND "userId" = ? AND status = 'IN_PROGRESS'
         RETURNING *`,
        [timedOut ? 'TIMED_OUT' : 'COMPLETED', totalScore, totalQuestions, correct, wrong, unanswered, attemptId, userId]
      );

      return updated[0];
    });
  }

  async getTestForCandidate(testIdOrSlug: string, options: { publicOnly?: boolean } = { publicOnly: true }) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(testIdOrSlug);
    const visibility = options.publicOnly === false ? '' : ` AND "isPublic" = true AND status = 'PUBLISHED'`;
    const { rows: tests } = isUuid
      ? await db.raw(
        `SELECT id, title, slug, description, "durationMinutes", "totalMarks", "passingMarks", status, "isPublic", "allowRetake", "maxAttempts"
         FROM aptitude_tests WHERE (id = ? OR slug = ?)${visibility} LIMIT 1`,
        [testIdOrSlug, testIdOrSlug]
      )
      : await db.raw(
        `SELECT id, title, slug, description, "durationMinutes", "totalMarks", "passingMarks", status, "isPublic", "allowRetake", "maxAttempts"
         FROM aptitude_tests WHERE slug = ?${visibility} LIMIT 1`,
        [testIdOrSlug]
      );

    if (tests.length === 0) return null;
    const testObj = tests[0];

    // Fetch linked questions WITHOUT leaking "isCorrect"
    const { rows: questions } = await db.raw(
      `SELECT q.id, q.title, q."questionText", q.category, q.difficulty, q.points, q."negativePoints",
              q."questionTimeLimitMinutes", q.image_media_id as "imageMediaId"
       FROM aptitude_test_questions atq
       JOIN aptitude_questions q ON q.id = atq."questionId"
       WHERE atq."testId" = ?
       ORDER BY atq."orderIndex" ASC`,
      [testObj.id]
    );

    const questionIds = questions.map((q: { id: string }) => q.id);
    const optionsMap = new Map<string, any[]>();

    if (questionIds.length > 0) {
      const placeholders = questionIds.map(() => '?').join(',');
      const { rows: options } = await db.raw(
        `SELECT id, "questionId", "optionKey", "optionText", "orderIndex", "imageMediaId", "imageUrl"
         FROM aptitude_options
         WHERE "questionId" IN (${placeholders})
         ORDER BY "orderIndex" ASC`,
        questionIds
      );

      for (const opt of options) {
        if (!optionsMap.has(opt.questionId)) {
          optionsMap.set(opt.questionId, []);
        }
        optionsMap.get(opt.questionId)!.push(opt);
      }
    }

    const questionsWithOptions = questions.map((q: { id: string }) => ({
      ...q,
      options: optionsMap.get(q.id) || [],
    }));

    return {
      ...testObj,
      questions: questionsWithOptions,
    };
  }

  async listTests(filters: { isPublicOnly?: boolean; status?: string } = {}) {
    const whereClauses: string[] = [];
    const bindings: any[] = [];

    if (filters.isPublicOnly) {
      whereClauses.push(`"isPublic" = true`);
    }
    if (filters.status) {
      whereClauses.push(`status = ?`);
      bindings.push(filters.status);
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const { rows: tests } = await db.raw(
      `SELECT id, title, slug, description, "durationMinutes", "totalMarks", "isPublic", status, "allowRetake", "maxAttempts", "createdAt"
       FROM aptitude_tests
       ${whereString}
       ORDER BY "createdAt" DESC`,
      bindings
    );

    if (tests.length === 0) return [];

    const testIds = tests.map((t: { id: string }) => t.id);
    const placeholders = testIds.map(() => '?').join(',');

    const { rows: testQuestions } = await db.raw(
      `SELECT "testId", "questionId", "orderIndex"
       FROM aptitude_test_questions
       WHERE "testId" IN (${placeholders})
       ORDER BY "orderIndex" ASC`,
      testIds
    );

    const questionsMap = new Map<string, string[]>();
    for (const tq of testQuestions) {
      if (!questionsMap.has(tq.testId)) {
        questionsMap.set(tq.testId, []);
      }
      questionsMap.get(tq.testId)!.push(tq.questionId);
    }

    return tests.map((t: { id: string }) => ({
      ...t,
      questionIds: questionsMap.get(t.id) || [],
    }));
  }

  async listQuestions() {
    const { rows: questions } = await db.raw(
      `SELECT q.id, q.title, q."questionText", q.category, q.difficulty, q.points, q."negativePoints",
              q."questionTimeLimitMinutes", q.explanation, q.image_media_id as "imageMediaId", q."createdAt"
       FROM aptitude_questions q
       ORDER BY q."createdAt" DESC`
    );

    const questionIds = questions.map((q: { id: string }) => q.id);
    const optionsMap = new Map<string, any[]>();

    if (questionIds.length > 0) {
      const placeholders = questionIds.map(() => '?').join(',');
      const { rows: options } = await db.raw(
        `SELECT id, "questionId", "optionKey", "optionText", "isCorrect", "orderIndex", "imageMediaId", "imageUrl"
         FROM aptitude_options
         WHERE "questionId" IN (${placeholders})
         ORDER BY "orderIndex" ASC`,
        questionIds
      );

      for (const opt of options) {
        if (!optionsMap.has(opt.questionId)) {
          optionsMap.set(opt.questionId, []);
        }
        optionsMap.get(opt.questionId)!.push(opt);
      }
    }

    return questions.map((q: { id: string }) => ({
      ...q,
      options: optionsMap.get(q.id) || [],
    }));
  }

  async updateQuestion(id: string, data: Partial<CreateQuestionDTO>) {
    return await db.transaction(async (trx) => {
      const { rows: existing } = await trx.raw(`SELECT image_media_id FROM aptitude_questions WHERE id = ?`, [id]);
      if (existing.length === 0) throw new Error('Question not found');
      const oldImageMediaId = existing[0].image_media_id;

      await trx.raw(
        `UPDATE aptitude_questions
         SET title = COALESCE(?, title),
             "questionText" = COALESCE(?, "questionText"),
             category = COALESCE(?, category),
             difficulty = COALESCE(?, difficulty),
             points = COALESCE(?, points),
             "negativePoints" = COALESCE(?, "negativePoints"),
             explanation = COALESCE(?, explanation),
             "questionTimeLimitMinutes" = CASE WHEN ?::boolean THEN ? ELSE "questionTimeLimitMinutes" END,
             image_media_id = ?
         WHERE id = ?`,
        [
          data.title || null,
          data.questionText || null,
          data.category || null,
          data.difficulty || null,
          data.points ?? null,
          data.negativePoints ?? null,
          data.explanation || null,
          data.questionTimeLimitMinutes !== undefined,
          data.questionTimeLimitMinutes ?? null,
          data.imageMediaId !== undefined ? data.imageMediaId : oldImageMediaId,
          id,
        ]
      );

      if (data.options && data.options.length > 0) {
        await trx.raw(`DELETE FROM aptitude_options WHERE "questionId" = ?`, [id]);
        for (let i = 0; i < data.options.length; i++) {
          const opt = data.options[i];
          await trx.raw(
            `INSERT INTO aptitude_options
             ("questionId", "optionKey", "optionText", "isCorrect", "orderIndex")
             VALUES (?, ?, ?, ?, ?)`,
            [id, opt.optionKey, opt.optionText, Boolean(opt.isCorrect), i]
          );
        }
      }

      return { id, oldImageMediaId };
    });
  }

  async updateTest(id: string, data: Partial<CreateTestDTO>) {
    return await db.transaction(async (trx) => {
      const statusVal = data.isPublic !== undefined ? (data.isPublic ? 'PUBLISHED' : 'DRAFT') : undefined;

      const { rows } = await trx.raw(
        `UPDATE aptitude_tests
         SET title = COALESCE(?, title),
             slug = COALESCE(?, slug),
             description = COALESCE(?, description),
             "durationMinutes" = COALESCE(?, "durationMinutes"),
             "isPublic" = COALESCE(?, "isPublic"),
             status = COALESCE(?, status),
             "allowRetake" = COALESCE(?, "allowRetake"),
             "maxAttempts" = COALESCE(?, "maxAttempts")
         WHERE id = ?
         RETURNING *`,
        [
          data.title || null,
          data.slug || null,
          data.description || null,
          data.durationMinutes ?? null,
          data.isPublic !== undefined ? data.isPublic : null,
          statusVal || null,
          data.allowRetake !== undefined ? data.allowRetake : null,
          data.maxAttempts ?? null,
          id,
        ]
      );

      const testObj = rows[0];

      if (data.questionIds && Array.isArray(data.questionIds)) {
        await trx.raw(`DELETE FROM aptitude_test_questions WHERE "testId" = ?`, [id]);
        let totalMarks = 0;
        for (let i = 0; i < data.questionIds.length; i++) {
          const qId = data.questionIds[i];
          const { rows: qRows } = await trx.raw(`SELECT points FROM aptitude_questions WHERE id = ?`, [qId]);
          const points = qRows.length > 0 ? qRows[0].points : 10;
          totalMarks += points;

          await trx.raw(
            `INSERT INTO aptitude_test_questions ("testId", "questionId", "orderIndex", marks)
             VALUES (?, ?, ?, ?)`,
            [id, qId, i + 1, points]
          );
        }
        await trx.raw(`UPDATE aptitude_tests SET "totalMarks" = ? WHERE id = ?`, [totalMarks, id]);
        testObj.totalMarks = totalMarks;
      }

      return testObj;
    });
  }

  async deleteQuestion(id: string) {
    const { rows } = await db.raw(`DELETE FROM aptitude_questions WHERE id = ? RETURNING *`, [id]);
    return rows[0];
  }

  async deleteTest(id: string) {
    const { rows } = await db.raw(`DELETE FROM aptitude_tests WHERE id = ? RETURNING *`, [id]);
    return rows[0];
  }

  async toggleTestPublish(id: string, isPublic: boolean) {
    const statusVal = isPublic ? 'PUBLISHED' : 'DRAFT';
    const { rows } = await db.raw(
      `UPDATE aptitude_tests SET "isPublic" = ?, status = ? WHERE id = ? RETURNING *`,
      [isPublic, statusVal, id]
    );
    return rows[0];
  }

  async regradeTest(testId: string) {
    return await db.transaction(async (trx) => {
      // Keep the answer-key view and every attempt summary on one stable
      // snapshot, and serialize concurrent regrades for this test.
      await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`aptitude-regrade:${testId}`]);

      const { rows: attempts } = await trx.raw(
        `SELECT id FROM aptitude_attempts WHERE "testId" = ? AND status IN ('COMPLETED', 'TIMED_OUT')`,
        [testId]
      );
      const { rows: totalQRows } = await trx.raw(
        `SELECT COUNT(*) as total FROM aptitude_test_questions WHERE "testId" = ?`,
        [testId]
      );
      const totalQuestions = parseInt(totalQRows[0]?.total || '0', 10);
      let regradedCount = 0;

      for (const attempt of attempts) {
        const { rows: responses } = await trx.raw(
          `SELECT r.id, r."questionId", r."selectedOptionId", q.points, q."negativePoints"
           FROM aptitude_responses r
           JOIN aptitude_test_questions atq
             ON atq."testId" = ? AND atq."questionId" = r."questionId"
           JOIN aptitude_questions q ON r."questionId" = q.id
           WHERE r."attemptId" = ?`,
          [testId, attempt.id]
        );

        let totalScore = 0;
        let correct = 0;
        let wrong = 0;

        for (const res of responses) {
          let isCorrect = false;
          let marks = 0;
          if (res.selectedOptionId) {
            const { rows: optRows } = await trx.raw(
              // Same uuid-cast reason as submitQuestionResponse: a regrade over
              // key-based answers would otherwise throw instead of re-scoring.
              `SELECT "isCorrect" FROM aptitude_options
               WHERE (id::text = ? OR "optionKey" = ?) AND "questionId" = ? LIMIT 1`,
              [res.selectedOptionId, res.selectedOptionId, res.questionId]
            );
            isCorrect = optRows.length > 0 ? Boolean(optRows[0].isCorrect) : false;
            marks = isCorrect ? Number(res.points || 10) : -Number(res.negativePoints || 0);
          }

          if (res.selectedOptionId) {
            if (isCorrect) correct++;
            else wrong++;
            totalScore += marks;
          }

          await trx.raw(
            `UPDATE aptitude_responses SET "isCorrect" = ?, "marksAwarded" = ? WHERE id = ?`,
            [isCorrect, marks, res.id]
          );
        }

        const unanswered = Math.max(0, totalQuestions - (correct + wrong));
        await trx.raw(
          `UPDATE aptitude_attempts
           SET score = ?, "correctAnswers" = ?, "wrongAnswers" = ?, unanswered = ?, "totalQuestions" = ?
           WHERE id = ? AND status IN ('COMPLETED', 'TIMED_OUT')`,
          [totalScore, correct, wrong, unanswered, totalQuestions, attempt.id]
        );
        regradedCount++;
      }

      return { regradedCount, totalAttempts: attempts.length };
    });
  }

  async getAttemptAnalysis(testIdOrSlug: string, userId: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(testIdOrSlug);
    const { rows: tests } = isUuid
      ? await db.raw(
        `SELECT id, title, slug, description, "durationMinutes", "totalMarks", "passingMarks", status, "isPublic"
         FROM aptitude_tests
         WHERE (id = ? OR slug = ?) AND "isPublic" = true AND status = 'PUBLISHED' LIMIT 1`,
        [testIdOrSlug, testIdOrSlug]
      )
      : await db.raw(
        `SELECT id, title, slug, description, "durationMinutes", "totalMarks", "passingMarks", status, "isPublic"
         FROM aptitude_tests
         WHERE slug = ? AND "isPublic" = true AND status = 'PUBLISHED' LIMIT 1`,
        [testIdOrSlug]
      );
    if (tests.length === 0) return null;
    const testObj = tests[0];

    const { rows: attempts } = await db.raw(
      `SELECT * FROM aptitude_attempts
       WHERE "testId" = ? AND "userId" = ?
         AND status IN ('COMPLETED', 'TIMED_OUT')
       ORDER BY "startedAt" DESC
       LIMIT 1`,
      [testObj.id, userId]
    );

    const attempt = attempts.length > 0 ? attempts[0] : null;

    const { rows: questions } = await db.raw(
      `SELECT q.id, q.title, q."questionText", q.category, q.difficulty, q.points, q."negativePoints", q.explanation, q.image_media_id as "imageMediaId"
       FROM aptitude_test_questions atq
       JOIN aptitude_questions q ON q.id = atq."questionId"
       WHERE atq."testId" = ?
       ORDER BY atq."orderIndex" ASC`,
      [testObj.id]
    );

    const questionIds = questions.map((q: { id: string }) => q.id);
    const optionsMap = new Map<string, any[]>();

    if (questionIds.length > 0) {
      const placeholders = questionIds.map(() => '?').join(',');
      const { rows: options } = await db.raw(
        `SELECT id, "questionId", "optionKey", "optionText", "isCorrect", "orderIndex", "imageMediaId", "imageUrl"
         FROM aptitude_options
         WHERE "questionId" IN (${placeholders})
         ORDER BY "orderIndex" ASC`,
        questionIds
      );

      for (const opt of options) {
        if (!optionsMap.has(opt.questionId)) {
          optionsMap.set(opt.questionId, []);
        }
        optionsMap.get(opt.questionId)!.push(opt);
      }
    }

    const answerMap = new Map<string, any>();
    if (attempt) {
      const { rows: answers } = await db.raw(
        `SELECT "questionId", "selectedOptionId", "isCorrect", "marksAwarded"
         FROM aptitude_responses
         WHERE "attemptId" = ?`,
        [attempt.id]
      );
      for (const ans of answers) {
        answerMap.set(ans.questionId, ans);
      }
    }

    const questionsWithAnalysis = questions.map((q: { id: string }) => {
      const userAns = answerMap.get(q.id);
      return {
        ...q,
        options: optionsMap.get(q.id) || [],
        selectedOptionId: userAns?.selectedOptionId || null,
        isCorrect: userAns ? Boolean(userAns.isCorrect) : null,
        marksAwarded: userAns ? Number(userAns.marksAwarded) : 0,
      };
    });

    return {
      test: testObj,
      attempt,
      questions: questionsWithAnalysis,
    };
  }
}

export const aptitudeRepository = new AptitudeRepository();
