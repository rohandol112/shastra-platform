import db from '../config/db';

export class ContestRepository {
  async create(data: any) {
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO contests (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    return rows[0];
  }

  async findById(id: string, options: { includeProblems?: boolean; includeParticipants?: boolean } = {}) {
    const { rows: contests } = await db.raw(`SELECT * FROM contests WHERE id = ?`, [id]);
    if (contests.length === 0) return null;
    const contest = contests[0];

    if (options.includeProblems) {
      const { rows: problems } = await db.raw(
        `SELECT cp.*, p.title, p.slug, p.difficulty, p."timeLimit", p."memoryLimit",
                p."questionTimeLimitMinutes" AS "defaultQuestionTimeLimitMinutes"
         FROM "contestProblems" cp
         JOIN problems p ON cp."problemId" = p.id
         WHERE cp."contestId" = ?
         ORDER BY cp."orderIndex" ASC`,
        [id]
      );
      contest.problems = problems.map((row: any) => ({
        ...row,
        problem: {
          id: row.problemId,
          title: row.title,
          slug: row.slug,
          difficulty: row.difficulty,
          timeLimit: row.timeLimit,
          memoryLimit: row.memoryLimit,
          questionTimeLimitMinutes: row.defaultQuestionTimeLimitMinutes,
        }
      }));
    }

    if (options.includeParticipants) {
      const { rows: participants } = await db.raw(
        `SELECT cp.*, u.username, u.email
         FROM "contestParticipations" cp
         JOIN users u ON cp."userId" = u.id
         WHERE cp."contestId" = ?`,
        [id]
      );
      contest.participants = participants.map((row: any) => ({
        ...row,
        user: { id: row.userId, username: row.username, email: row.email }
      }));
    }

    return contest;
  }

  async findMany(filters: any = {}, user?: { role: string; collegeId?: string | null }) {
    const { page = 1, limit = 20, status, type, search, sortBy = 'createdAt', sortOrder = 'desc' } = filters;
    const skip = (page - 1) * limit;

    let whereClauses: string[] = [];
    let bindings: any[] = [];

    if (status) {
      whereClauses.push(`status = ?`);
      bindings.push(status);
    }
    if (type) {
      whereClauses.push(`type = ?`);
      bindings.push(type);
    }
    if (search) {
      whereClauses.push(`(title ILIKE ? OR description ILIKE ?)`);
      const searchParam = `%${search}%`;
      bindings.push(searchParam, searchParam);
    }

    if (user && !['ADMIN', 'MODERATOR', 'SUPER_ADMIN'].includes(user.role)) {
      if (user.collegeId) {
        whereClauses.push(`"createdBy" IN (SELECT id FROM users WHERE "collegeId" = ?)`);
        bindings.push(user.collegeId);
      } else {
        whereClauses.push(`1 = 0`);
      }
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const allowedSortColumns = ['createdAt', 'startTime', 'endTime', 'title'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `"${sortBy}"` : '"createdAt"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: contests } = await db.raw(
      `SELECT * FROM contests ${whereString} ORDER BY ${safeSortBy} ${safeSortOrder} LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM contests ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    for (const c of contests) {
      const { rows: partCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "contestId" = ?`, [c.id]);
      const { rows: probCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestProblems" WHERE "contestId" = ?`, [c.id]);
      c._count = { 
        participants: parseInt(partCount[0].count, 10), 
        problems: parseInt(probCount[0].count, 10) 
      };
    }

    return {
      contests,
      pagination: {
        page, limit, total, totalPages: Math.ceil(total / limit),
      },
    };
  }

  async update(id: string, data: any) {
    const keys = Object.keys(data);
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), id] as any[];

    const { rows } = await db.raw(
      `UPDATE contests SET ${setClause} WHERE id = ? RETURNING *`,
      values
    );
    return rows[0];
  }

  async deleteById(id: string) {
    const { rows } = await db.raw(`DELETE FROM contests WHERE id = ? RETURNING *`, [id]);
    return rows[0];
  }

  async addProblem(contestId: string, problemId: string, problemData: any = {}) {
    const { orderIndex = 0, points = 100, bonusPoints = 0, questionTimeLimitMinutes = null } = problemData;
    const { rows } = await db.raw(
      `INSERT INTO "contestProblems"
         ("contestId", "problemId", "orderIndex", points, "bonusPoints", "questionTimeLimitMinutes")
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT ("contestId", "problemId")
       DO UPDATE SET "orderIndex" = EXCLUDED."orderIndex",
                     points = EXCLUDED.points,
                     "bonusPoints" = EXCLUDED."bonusPoints",
                     "questionTimeLimitMinutes" = EXCLUDED."questionTimeLimitMinutes"
       RETURNING *`,
      [contestId, problemId, orderIndex, points, bonusPoints, questionTimeLimitMinutes]
    );
    return rows[0];
  }

  async removeProblem(contestId: string, problemId: string) {
    const { rows } = await db.raw(
      `DELETE FROM "contestProblems" WHERE "contestId" = ? AND "problemId" = ? RETURNING *`,
      [contestId, problemId]
    );
    return rows[0];
  }

  async hasProblem(contestId: string, problemId: string) {
    const { rows } = await db.raw(
      `SELECT id FROM "contestProblems" WHERE "contestId" = ? AND "problemId" = ? LIMIT 1`,
      [contestId, problemId]
    );
    return rows.length > 0;
  }

  async getParticipants(contestId: string, { page = 1, limit = 50 }: any = {}) {
    const skip = (page - 1) * limit;

    const { rows: participants } = await db.raw(
      `SELECT cp.*, u.username, u.email
       FROM "contestParticipations" cp
       JOIN users u ON cp."userId" = u.id
       WHERE cp."contestId" = ?
       ORDER BY cp."registeredAt" ASC
       LIMIT ? OFFSET ?`,
      [contestId, limit, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM "contestParticipations" WHERE "contestId" = ?`, [contestId]);
    const total = parseInt(countResult[0].total, 10);

    const formattedParticipants = participants.map((p: any) => ({
      ...p, user: { id: p.userId, username: p.username, email: p.email }
    }));

    return {
      participants: formattedParticipants,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    };
  }

  async getLeaderboard(contestId: string, { page = 1, limit = 100 }: any = {}) {
    const skip = (page - 1) * limit;

    // Rank on coding + MCQ. The two are stored separately because judgingService
    // overwrites `score` from accepted submissions, so the total has to be
    // derived here rather than kept in a column.
    const { rows: leaderboard } = await db.raw(
      `SELECT cp.*, u.username,
              (COALESCE(cp.score, 0) + COALESCE(cp."mcqScore", 0)) AS "totalScore"
       FROM "contestParticipations" cp
       JOIN users u ON cp."userId" = u.id
       WHERE cp."contestId" = ?
       ORDER BY (COALESCE(cp.score, 0) + COALESCE(cp."mcqScore", 0)) DESC, cp."lastSubmissionAt" ASC
       LIMIT ? OFFSET ?`,
      [contestId, limit, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM "contestParticipations" WHERE "contestId" = ?`, [contestId]);
    const total = parseInt(countResult[0].total, 10);

    const formattedLeaderboard = leaderboard.map((p: any) => ({
      ...p, user: { id: p.userId, username: p.username }
    }));

    return {
      leaderboard: formattedLeaderboard,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    };
  }

  async slugExists(slug: string, excludeId: string | null = null) {
    if (excludeId) {
      const { rows } = await db.raw(`SELECT id FROM contests WHERE slug = ? AND id != ?`, [slug, excludeId]);
      return rows.length > 0;
    } else {
      const { rows } = await db.raw(`SELECT id FROM contests WHERE slug = ?`, [slug]);
      return rows.length > 0;
    }
  }

  async getExportData(contestId: string) {
    // Get all participants
    const { rows: participants } = await db.raw(
      `SELECT cp.*, u.uid, u."firstName", u."lastName", u.email, u.phone, u.username
       FROM "contestParticipations" cp
       JOIN users u ON cp."userId" = u.id
       WHERE cp."contestId" = ? AND cp."isDisqualified" = false
       ORDER BY cp.score DESC, cp.penalty ASC, cp."lastSubmissionAt" ASC`,
      [contestId]
    );

    // Get contest problems in order
    const { rows: problems } = await db.raw(
      `SELECT p.id, p.title
       FROM "contestProblems" cp
       JOIN problems p ON cp."problemId" = p.id
       WHERE cp."contestId" = ?
       ORDER BY cp."orderIndex" ASC`,
      [contestId]
    );

    // Per-problem marks earned: the problem's full contest point value if the
    // user has an ACCEPTED submission for it, else 0. This mirrors exactly how
    // contestParticipations.score ("Total Marks") is computed in
    // judgingService.updateContestScore (binary, ACCEPTED-only, no partial
    // credit) — otherwise the per-problem columns wouldn't sum to Total Marks.
    const { rows: submissions } = await db.raw(
      `SELECT s."userId", s."problemId", cp.points as "maxScore"
       FROM submissions s
       JOIN "contestProblems" cp ON cp."contestId" = s."contestId" AND cp."problemId" = s."problemId"
       WHERE s."contestId" = ? AND s.status = 'ACCEPTED'
       GROUP BY s."userId", s."problemId", cp.points`,
      [contestId]
    );

    const submissionMap: Record<string, Record<string, number>> = {};
    submissions.forEach((sub: any) => {
      if (!submissionMap[sub.userId]) submissionMap[sub.userId] = {};
      submissionMap[sub.userId][sub.problemId] = Number(sub.maxScore) || 0;
    });

    const totalParticipants = participants.length;
    const leaderboard = participants.map((p: any, index: number) => {
      const rank = index + 1;
      const percentile = totalParticipants > 1 ? ((totalParticipants - rank) / totalParticipants) * 100 : 100;
      
      const userProblems: Record<string, number> = {};
      problems.forEach((prob: any) => {
        userProblems[prob.id] = submissionMap[p.userId]?.[prob.id] || 0;
      });

      return {
        user: { 
          uid: p.uid || p.username, 
          firstName: p.firstName || '', 
          lastName: p.lastName || '', 
          email: p.email || '', 
          phone: p.phone || '' 
        },
        score: p.score,
        rank,
        percentile: parseFloat(percentile.toFixed(2)),
        problems: userProblems
      };
    });

    return {
      participants: leaderboard,
      problems
    };
  }
}

export default new ContestRepository();
