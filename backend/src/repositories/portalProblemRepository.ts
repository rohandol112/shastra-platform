import db from '../config/db';
import { mergeSampleCases } from '../utils/sampleCases';

/** Response projection for the candidate surface. Internal authoring fields
 * must never ride along just because the storage query used SELECT *. */
export function toPublicProblem(problem: Record<string, any>) {
  const {
    solutionApproach: _solutionApproach,
    createdBy: _createdBy,
    collegeId: _collegeId,
    aiSystemPrompt: _aiSystemPrompt,
    ...publicProblem
  } = problem;
  return publicProblem;
}

export class PortalProblemRepository {
  async findPublicProblems(filters: Record<string, unknown> = {}, user: any | null = null) {
    const {
      page = 1,
      limit = 20,
      difficulty,
      tags,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = filters as {
      page?: number;
      limit?: number;
      difficulty?: string;
      tags?: string;
      search?: string;
      sortBy?: string;
      sortOrder?: string;
    };

    const whereClauses: string[] = [`"isPublic" = true`];
    const bindings: any[] = [];
    
    // College scoping logic
    if (user && !['SUPER_ADMIN', 'ADMIN', 'MODERATOR'].includes(user.role)) {
      if (user.collegeId) {
        whereClauses.push(`("collegeId" IS NULL OR "collegeId" = ?)`);
        bindings.push(user.collegeId);
      } else {
        whereClauses.push(`"collegeId" IS NULL`);
      }
    } else if (!user) {
      whereClauses.push(`"collegeId" IS NULL`);
    }

    if (difficulty) {
      whereClauses.push(`difficulty = ?`);
      bindings.push(difficulty);
    }
    if (tags) {
      const tagArray = Array.isArray(tags) ? tags : tags.split(',').map((t: string) => t.trim()).filter(Boolean);
      if (tagArray.length > 0) {
        whereClauses.push(`tags && ?::text[]`);
        bindings.push(tagArray);
      }
    }
    if (search) {
      whereClauses.push(`(title ILIKE ? OR statement ILIKE ?)`);
      const searchParam = `%${search}%`;
      bindings.push(searchParam, searchParam);
    }

    const whereString = `WHERE ${whereClauses.join(' AND ')}`;
    const take = Math.min(Number(limit), 100);
    const skip = (Number(page) - 1) * take;

    const allowedSortColumns = ['createdAt', 'title', 'difficulty'];
    const safeSortBy = allowedSortColumns.includes(String(sortBy)) ? `"${sortBy}"` : '"createdAt"';
    const safeSortOrder = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: problems } = await db.raw(
      `SELECT id, title, slug, difficulty, tags, "timeLimit", "memoryLimit", "createdAt"
       FROM problems
       ${whereString}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT ? OFFSET ?`,
      [...bindings, take, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM problems ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    // One aggregated query for stats instead of 2 queries per problem (N+1).
    const problemIds = problems.map((p: { id: string }) => p.id);
    const statsMap = new Map<string, { total: number; accepted: number }>();
    if (problemIds.length > 0) {
      const placeholders = problemIds.map(() => '?').join(',');
      const { rows: stats } = await db.raw(
        `SELECT "problemId",
                COUNT(id) as total,
                COUNT(id) FILTER (WHERE status = 'ACCEPTED') as accepted
         FROM submissions
         WHERE "problemId" IN (${placeholders})
         GROUP BY "problemId"`,
        problemIds
      );
      for (const row of stats) {
        statsMap.set(row.problemId, {
          total: parseInt(row.total, 10),
          accepted: parseInt(row.accepted, 10),
        });
      }
    }

    const problemsWithStats = problems.map((problem: { id: string }) => {
      const stat = statsMap.get(problem.id) ?? { total: 0, accepted: 0 };
      return {
        ...problem,
        totalSubmissions: stat.total,
        acceptedCount: stat.accepted,
        acceptanceRate: stat.total > 0 ? Math.round((stat.accepted / stat.total) * 1000) / 10 : 0,
      };
    });

    return {
      problems: problemsWithStats,
      pagination: {
        page: Number(page),
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async findPublicProblemBySlug(
    slug: string,
    userId: string | null = null,
    userRole: string | null = null,
    userCollegeId: string | null = null,
  ) {
    const previewRoles = ['ADMIN', 'MODERATOR', 'SUPER_ADMIN', 'COLLEGE_ADMIN', 'TEACHER'];
    const isStaff = previewRoles.includes(userRole as string);

    const { rows: problems } = await db.raw(`SELECT * FROM problems WHERE slug = ?`, [slug]);
    if (problems.length === 0) return null;
    const problem = problems[0];

    const isGlobalViewer = ['ADMIN', 'MODERATOR', 'SUPER_ADMIN'].includes(userRole || '');
    const hasCollegeAccess =
      !problem.collegeId || Boolean(userCollegeId && problem.collegeId === userCollegeId);
    let hasPlatformContestAccess = false;

    if (userId && (!hasCollegeAccess || !problem.isPublic)) {
      const { rows: access } = await db.raw(
        `SELECT 1
         FROM "contestProblems" cp
         JOIN contests c ON c.id = cp."contestId"
         JOIN users creator ON creator.id = c."createdBy"
         JOIN "contestParticipations" part ON part."contestId" = c.id AND part."userId" = ?
         WHERE cp."problemId" = ?
           AND c."startTime" <= NOW()
           AND c.status IN ('RUNNING', 'ENDED')
           AND creator.role IN ('ADMIN', 'MODERATOR', 'SUPER_ADMIN')
         LIMIT 1`,
        [userId, problem.id]
      );
      hasPlatformContestAccess = access.length > 0;
    }

    if (
      !isGlobalViewer &&
      !hasCollegeAccess &&
      !hasPlatformContestAccess
    ) {
      return null;
    }

    // Access to the full problem content:
    //  - staff can always preview;
    //  - published problems are open to everyone;
    //  - otherwise, only a registered participant of a SUPER-ADMIN-created
    //    contest that includes this problem and has started may open it. So a
    //    platform contest opened by a super admin lets all its participants
    //    solve even unpublished/college-owned problems DURING the contest,
    //    while those problems never surface in the public archive/dashboard
    //    (that list stays isPublic + college scoped). A college admin's or
    //    teacher's own contest gets NO such override — it can't expose
    //    problems its participants couldn't already see.
    if (!isStaff && !problem.isPublic) {
      let allowed = false;
      allowed = hasPlatformContestAccess;
      if (!allowed) return null;
    }

    const { rows: visibleTestCases } = await db.raw(
      `SELECT id, input, "expectedOutput", explanation, "orderIndex"
       FROM "testCases"
       WHERE "problemId" = ? AND "isHidden" = false
       ORDER BY "orderIndex" ASC`,
      [problem.id]
    );

    const { rows: stats } = await db.raw(
      `SELECT COUNT(id) as total, COUNT(id) FILTER (WHERE status = 'ACCEPTED') as accepted
       FROM submissions WHERE "problemId" = ?`,
      [problem.id]
    );
    const totalSubmissions = parseInt(stats[0].total, 10);
    const acceptedCount = parseInt(stats[0].accepted, 10);

    let userSolved = false;
    let userAttempts = 0;
    if (userId) {
      const { rows: mine } = await db.raw(
        `SELECT COUNT(id) as attempts, COUNT(id) FILTER (WHERE status = 'ACCEPTED') as solved
         FROM submissions WHERE "problemId" = ? AND "userId" = ?`,
        [problem.id, userId]
      );
      userAttempts = parseInt(mine[0].attempts, 10);
      userSolved = parseInt(mine[0].solved, 10) > 0;
    }

    // Anything staff entered under "Examples" while writing the statement is
    // also a sample case, even if they never duplicated it into Test Cases.
    const sampleTestCases = mergeSampleCases(problem.examples, visibleTestCases);

    return {
      ...toPublicProblem(problem),
      // Frontend consumes `sampleTestCases`; keep `testCases` as an alias.
      sampleTestCases,
      testCases: sampleTestCases,
      totalSubmissions,
      acceptedCount,
      acceptanceRate: totalSubmissions > 0 ? Math.round((acceptedCount / totalSubmissions) * 1000) / 10 : 0,
      userSolved,
      userAttempts,
      userStatus: { hasAttempted: userAttempts > 0, hasSolved: userSolved },
    };
  }

  async getPopularTags(): Promise<{ tag: string; count: number }[]> {
    const { rows } = await db.raw(
      `SELECT unnest(tags) as tag, COUNT(*) as count
       FROM problems
       WHERE "isPublic" = true
       GROUP BY tag
       ORDER BY count DESC, tag ASC`
    );
    return rows.map((r: { tag: string; count: string }) => ({ tag: r.tag, count: parseInt(r.count, 10) }));
  }

  async getUserSolvedProblemIds(userId: string): Promise<string[]> {
    const { rows } = await db.raw(
      `SELECT DISTINCT "problemId" FROM submissions WHERE "userId" = ? AND status = 'ACCEPTED'`,
      [userId]
    );
    return rows.map((r: { problemId: string }) => r.problemId);
  }
}

const portalProblemRepository = new PortalProblemRepository();
export default portalProblemRepository;
