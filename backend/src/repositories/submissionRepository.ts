import db from '../config/db';

export class SubmissionRepository {
  async create(data: any) {
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO submissions (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    return rows[0];
  }

  async findById(id: string, options: any = {}) {
    const { rows: submissions } = await db.raw(`SELECT * FROM submissions WHERE id = ?`, [id]);
    if (submissions.length === 0) return null;
    const submission = submissions[0];

    // Include user
    const { rows: users } = await db.raw(`SELECT id, username FROM users WHERE id = ?`, [submission.userId]);
    if (users.length > 0) submission.user = users[0];

    // Include problem
    const { rows: problems } = await db.raw(`SELECT id, title, difficulty FROM problems WHERE id = ?`, [submission.problemId]);
    if (problems.length > 0) submission.problem = problems[0];

    return submission;
  }

  async updateStatus(id: string, status: string) {
    const { rows } = await db.raw(
      `UPDATE submissions SET status = ? WHERE id = ? RETURNING *`,
      [status, id]
    );
    return rows[0];
  }

  async updateResult(id: string, result: any) {
    const keys = Object.keys(result);
    if (keys.length === 0) return await this.findById(id);

    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(result), id] as any[];

    const { rows } = await db.raw(
      `UPDATE submissions SET ${setClause} WHERE id = ? RETURNING *`,
      values
    );

    const submission = rows[0];

    // Include user
    const { rows: users } = await db.raw(`SELECT id, username FROM users WHERE id = ?`, [submission.userId]);
    if (users.length > 0) submission.user = users[0];

    // Include problem
    const { rows: problems } = await db.raw(`SELECT id FROM problems WHERE id = ?`, [submission.problemId]);
    if (problems.length > 0) submission.problem = problems[0];

    return submission;
  }

  async getProblemWithTestCases(problemId: string) {
    const { rows: problems } = await db.raw(
      `SELECT id, "timeLimit", "memoryLimit" FROM problems WHERE id = ?`,
      [problemId]
    );
    if (problems.length === 0) return null;
    const problem = problems[0];

    const { rows: testCases } = await db.raw(
      `SELECT id, input, "expectedOutput", points FROM "testCases" WHERE "problemId" = ? ORDER BY "orderIndex" ASC`,
      [problemId]
    );
    problem.testCases = testCases;

    return problem;
  }

  async findByUser(userId: string, filters: any = {}) {
    const { page = 1, limit = 20, problemId, status } = filters;
    const skip = (page - 1) * limit;

    let whereClauses = [`"userId" = ?`];
    let bindings: any[] = [userId];

    if (problemId) {
      whereClauses.push(`"problemId" = ?`);
      bindings.push(problemId);
    }
    if (status) {
      whereClauses.push(`status = ?`);
      bindings.push(status);
    }

    const whereString = `WHERE ${whereClauses.join(' AND ')}`;

    const { rows: submissions } = await db.raw(
      `SELECT s.*, p.title, p.difficulty 
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       ${whereString}
       ORDER BY s."createdAt" DESC
       LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );

    const formattedSubmissions = submissions.map((row: any) => {
      const { title, difficulty, ...sub } = row;
      return { ...sub, problem: { id: sub.problemId, title, difficulty } };
    });

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM submissions ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    return {
      submissions: formattedSubmissions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}

export default new SubmissionRepository();
