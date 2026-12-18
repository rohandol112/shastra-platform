import db from '../config/db';

export class ProblemRepository {
  async create(data: any) {
    // Generate placeholders based on data keys
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO problems (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    return rows[0];
  }

  async findById(id: string, options: { includeTestCases?: boolean } = {}) {
    const { rows: problems } = await db.raw(
      `SELECT * FROM problems WHERE id = ?`,
      [id]
    );

    if (problems.length === 0) return null;
    const problem = problems[0];

    if (options.includeTestCases) {
      const { rows: testCases } = await db.raw(
        `SELECT * FROM "testCases" WHERE "problemId" = ? ORDER BY "orderIndex" ASC`,
        [id]
      );
      problem.testCases = testCases;
    }

    return problem;
  }

  async findBySlug(slug: string) {
    const { rows: problems } = await db.raw(
      `SELECT * FROM problems WHERE slug = ?`,
      [slug]
    );
    return problems.length > 0 ? problems[0] : null;
  }

  async findMany(filters: any = {}, user?: any) {
    const { page = 1, limit = 20, difficulty, tags, search, isPublic, sortBy = 'createdAt', sortOrder = 'desc' } = filters;
    const skip = (page - 1) * limit;

    let whereClauses: string[] = [];
    let bindings: any[] = [];

    if (difficulty) {
      whereClauses.push(`difficulty = ?`);
      bindings.push(difficulty);
    }
    if (tags) {
      const tagArray = Array.isArray(tags) ? tags : tags.split(',');
      whereClauses.push(`tags && ?::text[]`);
      bindings.push(tagArray);
    }
    if (isPublic !== undefined) {
      whereClauses.push(`"isPublic" = ?`);
      bindings.push(isPublic);
    }
    
    // College scoping logic
    if (user && !['SUPER_ADMIN', 'ADMIN', 'MODERATOR'].includes(user.role)) {
      // Teachers and college admins can only see global problems + their college's problems
      if (user.collegeId) {
        whereClauses.push(`("collegeId" IS NULL OR "collegeId" = ?)`);
        bindings.push(user.collegeId);
      } else {
        whereClauses.push(`"collegeId" IS NULL`);
      }
    }
    if (search) {
      whereClauses.push(`(title ILIKE ? OR statement ILIKE ?)`);
      const searchParam = `%${search}%`;
      bindings.push(searchParam, searchParam);
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const allowedSortColumns = ['createdAt', 'title', 'difficulty'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `"${sortBy}"` : '"createdAt"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: problems } = await db.raw(
      `SELECT * FROM problems ${whereString} ORDER BY ${safeSortBy} ${safeSortOrder} LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(id) as total FROM problems ${whereString}`,
      bindings
    );
    const total = parseInt(countResult[0].total, 10);

    for (const p of problems) {
      const { rows: subs } = await db.raw(`SELECT COUNT(id) as count FROM submissions WHERE "problemId" = ?`, [p.id]);
      const { rows: cases } = await db.raw(`SELECT COUNT(id) as count FROM "testCases" WHERE "problemId" = ?`, [p.id]);
      
      p._count = { 
        submissions: parseInt(subs[0].count, 10), 
        testCases: parseInt(cases[0].count, 10) 
      };
    }

    return {
      problems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async update(id: string, data: any) {
    const keys = Object.keys(data);
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), id] as any[];

    const { rows } = await db.raw(
      `UPDATE problems SET ${setClause} WHERE id = ? RETURNING *`,
      values
    );
    return rows[0];
  }

  async deleteById(id: string) {
    const { rows } = await db.raw(`DELETE FROM problems WHERE id = ? RETURNING *`, [id]);
    return rows[0];
  }

  async slugExists(slug: string, excludeId: string | null = null) {
    if (excludeId) {
      const { rows } = await db.raw(`SELECT id FROM problems WHERE slug = ? AND id != ?`, [slug, excludeId]);
      return rows.length > 0;
    } else {
      const { rows } = await db.raw(`SELECT id FROM problems WHERE slug = ?`, [slug]);
      return rows.length > 0;
    }
  }

  async isUsedInContest(problemId: string) {
    const { rows } = await db.raw(`SELECT id FROM "contestProblems" WHERE "problemId" = ?`, [problemId]);
    return rows.length > 0;
  }

  async createTestCase(data: any) {
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO "testCases" (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    return rows[0];
  }

  async findTestCaseById(id: string) {
    const { rows } = await db.raw(`SELECT * FROM "testCases" WHERE id = ?`, [id]);
    return rows.length > 0 ? rows[0] : null;
  }

  async getTestCases(problemId: string, includeHidden = true) {
    if (includeHidden) {
      const { rows } = await db.raw(`SELECT * FROM "testCases" WHERE "problemId" = ? ORDER BY "orderIndex" ASC`, [problemId]);
      return rows;
    } else {
      const { rows } = await db.raw(`SELECT * FROM "testCases" WHERE "problemId" = ? AND "isHidden" = false ORDER BY "orderIndex" ASC`, [problemId]);
      return rows;
    }
  }

  async updateTestCase(id: string, data: any) {
    const keys = Object.keys(data);
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), id] as any[];

    const { rows } = await db.raw(
      `UPDATE "testCases" SET ${setClause} WHERE id = ? RETURNING *`,
      values
    );
    return rows[0];
  }

  async deleteTestCase(id: string) {
    const { rows } = await db.raw(`DELETE FROM "testCases" WHERE id = ? RETURNING *`, [id]);
    return rows[0];
  }

  async countTestCases(problemId: string) {
    const { rows } = await db.raw(`SELECT COUNT(id) as count FROM "testCases" WHERE "problemId" = ?`, [problemId]);
    return parseInt(rows[0].count, 10);
  }

  async createManyTestCases(testCases: any[]) {
    if (testCases.length === 0) return [];

    const keys = [...new Set(testCases.flatMap((tc) => Object.keys(tc).filter((k) => tc[k] !== undefined)))];
    const columns = keys.map(k => `"${k}"`).join(', ');

    const values: any[] = [];
    const placeholders = testCases
      .map((tc) => {
        const cells = keys.map((k) => {
          if (tc[k] === undefined) return 'DEFAULT';
          values.push(tc[k]);
          return '?';
        });
        return `(${cells.join(', ')})`;
      })
      .join(', ');

    const { rows } = await db.raw(
      `INSERT INTO "testCases" (${columns}) VALUES ${placeholders} RETURNING *`,
      values
    );
    return rows;
  }
}

export default new ProblemRepository();
