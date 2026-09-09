import db from '../config/db';
import { isGlobalAdmin } from '../utils/authorization';

export class SubmissionAdminRepository {
  async findMany({ page = 1, limit = 20, userId, problemId, status, language, startDate, endDate, sortBy = 'createdAt', sortOrder = 'desc' }: any, user?: any) {
    const skip = (page - 1) * limit;

    let whereClauses: string[] = [];
    let bindings: any[] = [];

    if (userId) { whereClauses.push(`s."userId" = ?`); bindings.push(userId); }
    if (problemId) { whereClauses.push(`s."problemId" = ?`); bindings.push(problemId); }
    if (status) { whereClauses.push(`s.status = ?`); bindings.push(status); }
    if (language) { whereClauses.push(`s.language = ?`); bindings.push(language); }
    
    if (startDate) { whereClauses.push(`s."createdAt" >= ?`); bindings.push(new Date(startDate)); }
    if (endDate) { whereClauses.push(`s."createdAt" <= ?`); bindings.push(new Date(endDate)); }

    if (user && !isGlobalAdmin(user)) {
      if (user.collegeId) {
        whereClauses.push(`(p."collegeId" IS NULL OR p."collegeId" = ? OR c."createdBy" IN (SELECT id FROM users WHERE "collegeId" = ?))`);
        bindings.push(user.collegeId, user.collegeId);
      } else {
        whereClauses.push(`p."collegeId" IS NULL`);
      }
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    
    const allowedSortColumns = ['createdAt', 'score', 'time', 'memory'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `s."${sortBy}"` : 's."createdAt"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: submissions } = await db.raw(
      `SELECT s.*, 
              u.email as "user_email", u.username as "user_username", u."firstName" as "user_firstName", u."lastName" as "user_lastName",
              p.title as "problem_title", p.slug as "problem_slug", p.difficulty as "problem_difficulty"
       FROM submissions s
       JOIN users u ON s."userId" = u.id
       JOIN problems p ON s."problemId" = p.id
       LEFT JOIN contests c ON s."contestId" = c.id
       ${whereString}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(s.id) as total 
      FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       LEFT JOIN contests c ON s."contestId" = c.id
       ${whereString}`,
      bindings
    );

    const formattedSubmissions = submissions.map((row: any) => {
      const { user_email, user_username, user_firstName, user_lastName, problem_title, problem_slug, problem_difficulty, ...sub } = row;
      return {
        ...sub,
        user: { id: sub.userId, email: user_email, username: user_username, firstName: user_firstName, lastName: user_lastName },
        problem: { id: sub.problemId, title: problem_title, slug: problem_slug, difficulty: problem_difficulty },
      };
    });

    const total = parseInt(countResult[0].total, 10);

    return {
      submissions: formattedSubmissions,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    };
  }

  async findById(submissionId: string, user?: any) {
    const scope = user && !isGlobalAdmin(user)
      ? user.collegeId
        ? ` AND (p."collegeId" IS NULL OR p."collegeId" = ? OR c."createdBy" IN (SELECT id FROM users WHERE "collegeId" = ?))`
        : ` AND p."collegeId" IS NULL`
      : '';
    const scopeBindings = user && !isGlobalAdmin(user) && user.collegeId
      ? [user.collegeId, user.collegeId]
      : [];
    const { rows: submissions } = await db.raw(
      `SELECT s.*, 
              u.email as "user_email", u.username as "user_username", u."firstName" as "user_firstName", u."lastName" as "user_lastName",
              p.title as "problem_title", p.slug as "problem_slug", p.difficulty as "problem_difficulty", p."timeLimit" as "problem_timeLimit", p."memoryLimit" as "problem_memoryLimit"
       FROM submissions s
       JOIN users u ON s."userId" = u.id
       JOIN problems p ON s."problemId" = p.id
       LEFT JOIN contests c ON s."contestId" = c.id
       WHERE s.id = ?${scope}`,
      [submissionId, ...scopeBindings]
    );

    if (submissions.length === 0) return null;
    const row = submissions[0];

    const { user_email, user_username, user_firstName, user_lastName, problem_title, problem_slug, problem_difficulty, problem_timeLimit, problem_memoryLimit, ...sub } = row;

    return {
      ...sub,
      user: { id: sub.userId, email: user_email, username: user_username, firstName: user_firstName, lastName: user_lastName },
      problem: { id: sub.problemId, title: problem_title, slug: problem_slug, difficulty: problem_difficulty, timeLimit: problem_timeLimit, memoryLimit: problem_memoryLimit },
    };
  }

  async delete(submissionId: string) {
    const { rows } = await db.raw(`DELETE FROM submissions WHERE id = ? RETURNING *`, [submissionId]);
    return rows[0];
  }
}

export default new SubmissionAdminRepository();
