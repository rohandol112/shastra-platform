import db from '../config/db';

export function toPortalSubmission(row: Record<string, any>, problem: unknown, contest: unknown) {
  const { testCaseResults: _testCaseResults, ...safeRow } = row;
  return {
    ...safeRow,
    problem,
    contest,
  };
}

export class PortalSubmissionRepository {
  async createSubmission(data: any) {
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO submissions (${columns}) VALUES (${placeholders}) RETURNING id, "userId", "problemId", "contestId", "sectionAttemptId", language, status, "createdAt"`,
      values
    );
    return rows[0];
  }

  async updateSubmission(id: string, data: any) {
    const keys = Object.keys(data);
    if (keys.length === 0) return this.findById(id, null);

    // submissions has no updatedAt column — judgedAt is set by the judge.
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), id] as any[];

    const { rows } = await db.raw(
      `UPDATE submissions SET ${setClause} WHERE id = ? RETURNING *`,
      values as any
    );
    return rows[0];
  }

  async findById(id: string, userId: string | null = null) {
    const { rows: submissions } = await db.raw(
      `SELECT s.*, 
              p.title as problem_title, p.slug as problem_slug, p.difficulty as problem_difficulty, p."timeLimit" as problem_time_limit, p."memoryLimit" as problem_memory_limit,
              c.title as contest_title, c.slug as contest_slug
       FROM submissions s
       LEFT JOIN problems p ON s."problemId" = p.id
       LEFT JOIN contests c ON s."contestId" = c.id
       WHERE s.id = ?`,
      [id]
    );

    if (submissions.length === 0) return null;
    const row = submissions[0];
    
    const problem = row.problemId ? { id: row.problemId, title: row.problem_title, slug: row.problem_slug, difficulty: row.problem_difficulty, timeLimit: row.problem_time_limit, memoryLimit: row.problem_memory_limit } : null;
    const contest = row.contestId ? { id: row.contestId, title: row.contest_title, slug: row.contest_slug } : null;

    const fullSubmission = toPortalSubmission(row, problem, contest);

    if (userId && row.userId !== userId) {
      return {
        id: row.id,
        problemId: row.problemId,
        problem,
        language: row.language,
        status: row.status,
        time: row.time,
        memory: row.memory,
        score: row.score,
        createdAt: row.createdAt
      };
    }

    return fullSubmission;
  }

  async findUserSubmissions(userId: string, filters: any = {}) {
    const { page = 1, limit = 20, problemId, contestId, status, language, sortBy = 'createdAt', sortOrder = 'desc' } = filters;
    const skip = (page - 1) * Math.min(limit, 50);
    const take = Math.min(limit, 50);

    let whereClauses = [`s."userId" = ?`];
    let bindings: any[] = [userId];

    if (problemId) { 
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(problemId);
      if (isUuid) {
        whereClauses.push(`s."problemId" = ?`); bindings.push(problemId); 
      } else {
        whereClauses.push(`p.slug = ?`); bindings.push(problemId); 
      }
    }
    if (contestId) { whereClauses.push(`s."contestId" = ?`); bindings.push(contestId); }
    if (status) { whereClauses.push(`s.status = ?`); bindings.push(status); }
    if (language) { whereClauses.push(`s.language = ?`); bindings.push(language); }

    const whereString = `WHERE ${whereClauses.join(' AND ')}`;
    const allowedSortColumns = ['createdAt', 'time', 'memory', 'score'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `s."${sortBy}"` : 's."createdAt"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: submissions } = await db.raw(
      `SELECT s.id, s."problemId", s."contestId", s.language, s.status, s.time, s.memory, s.score, s."createdAt",
              p.title as problem_title, p.slug as problem_slug, p.difficulty as problem_difficulty,
              c.title as contest_title, c.slug as contest_slug
       FROM submissions s
       LEFT JOIN problems p ON s."problemId" = p.id
       LEFT JOIN contests c ON s."contestId" = c.id
       ${whereString}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT ? OFFSET ?`,
      [...bindings, take, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM submissions s ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    const formattedSubmissions = submissions.map((row: any) => {
      const problem = row.problemId ? { id: row.problemId, title: row.problem_title, slug: row.problem_slug, difficulty: row.problem_difficulty } : null;
      const contest = row.contestId ? { id: row.contestId, title: row.contest_title, slug: row.contest_slug } : null;
      return {
        id: row.id, problemId: row.problemId, contestId: row.contestId, language: row.language, status: row.status, time: row.time, memory: row.memory, score: row.score, createdAt: row.createdAt,
        problem, contest
      };
    });

    return {
      submissions: formattedSubmissions,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) }
    };
  }

  async getLeaderboard(problemId: string, { page = 1, limit = 50, language }: any = {}) {
    const skip = (page - 1) * limit;

    let whereClause = `s."problemId" = ? AND s.status = 'ACCEPTED'`;
    let bindings: any[] = [problemId];
    if (language) {
      whereClause += ` AND s.language = ?`;
      bindings.push(language);
    }

    const { rows: bestSubmissions } = await db.raw(
      `SELECT MIN(id) as id
       FROM submissions s
       WHERE ${whereClause}
       GROUP BY s."userId"`,
      bindings
    );

    if (bestSubmissions.length === 0) return { leaderboard: [], pagination: { page, limit, total: 0, totalPages: 0 } };

    const ids = bestSubmissions.map((r: any) => r.id);
    const placeholders = ids.map(() => '?').join(',');

    const { rows: leaderboard } = await db.raw(
      `SELECT s.id, s."userId", s.language, s.time, s.memory, s."createdAt",
              u.username, u.avatar
       FROM submissions s
       JOIN users u ON s."userId" = u.id
       WHERE s.id IN (${placeholders})
       ORDER BY s.time ASC, s.memory ASC, s."createdAt" ASC
       LIMIT ? OFFSET ?`,
      [...ids, limit, skip]
    );

    const formattedLeaderboard = leaderboard.map((row: any, index: number) => ({
      rank: skip + index + 1,
      id: row.id,
      language: row.language,
      time: row.time,
      memory: row.memory,
      createdAt: row.createdAt,
      user: { id: row.userId, username: row.username, avatar: row.avatar }
    }));

    const total = bestSubmissions.length;
    return {
      leaderboard: formattedLeaderboard,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    };
  }
}

export default new PortalSubmissionRepository();
