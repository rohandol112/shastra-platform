import db from '../config/db';

export class EditorialRepository {
  async create(data: any) {
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];

    const { rows } = await db.raw(
      `INSERT INTO editorials (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    const editorial = rows[0];
    editorial.hints = [];
    return editorial;
  }

  async findByProblemId(problemId: string) {
    const { rows: editorials } = await db.raw(`SELECT * FROM editorials WHERE "problemId" = ?`, [problemId]);
    if (editorials.length === 0) return null;
    const editorial = editorials[0];

    const { rows: hints } = await db.raw(`SELECT * FROM hints WHERE "editorialId" = ? ORDER BY "orderIndex" ASC`, [editorial.id]);
    editorial.hints = hints;

    const { rows: problems } = await db.raw(`SELECT id, title, slug, difficulty FROM problems WHERE id = ?`, [problemId]);
    if (problems.length > 0) editorial.problem = problems[0];

    return editorial;
  }

  async findById(editorialId: string) {
    const { rows: editorials } = await db.raw(`SELECT * FROM editorials WHERE id = ?`, [editorialId]);
    if (editorials.length === 0) return null;
    const editorial = editorials[0];

    const { rows: hints } = await db.raw(`SELECT * FROM hints WHERE "editorialId" = ? ORDER BY "orderIndex" ASC`, [editorialId]);
    editorial.hints = hints;

    const { rows: problems } = await db.raw(`SELECT id, title, slug, difficulty FROM problems WHERE id = ?`, [editorial.problemId]);
    if (problems.length > 0) editorial.problem = problems[0];

    return editorial;
  }

  async update(editorialId: string, data: any) {
    const keys = Object.keys(data);
    if (keys.length === 0) return await this.findById(editorialId);
    
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), editorialId] as any[];

    await db.raw(`UPDATE editorials SET ${setClause} WHERE id = ?`, values);
    return await this.findById(editorialId);
  }

  async delete(editorialId: string) {
    const { rows } = await db.raw(`DELETE FROM editorials WHERE id = ? RETURNING *`, [editorialId]);
    return rows[0];
  }

  async exists(problemId: string) {
    const { rows } = await db.raw(`SELECT id FROM editorials WHERE "problemId" = ?`, [problemId]);
    return rows.length > 0;
  }

  async createHint(editorialId: string, data: any) {
    const dataWithId = { ...data, editorialId };
    const keys = Object.keys(dataWithId);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(dataWithId) as any[];

    const { rows } = await db.raw(
      `INSERT INTO hints (${columns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    return rows[0];
  }

  async updateHint(hintId: string, data: any) {
    const keys = Object.keys(data);
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), hintId] as any[];

    const { rows } = await db.raw(`UPDATE hints SET ${setClause} WHERE id = ? RETURNING *`, values);
    return rows[0];
  }

  async deleteHint(hintId: string) {
    const { rows } = await db.raw(`DELETE FROM hints WHERE id = ? RETURNING *`, [hintId]);
    return rows[0];
  }

  async findMany(filters: any, user?: any) {
    const { page = 1, limit = 20, problemId, isPublished, search } = filters;
    const skip = (page - 1) * limit;
    const whereClauses: string[] = [];
    const bindings: any[] = [];
    if (problemId) { whereClauses.push(`e."problemId" = ?`); bindings.push(problemId); }
    if (typeof isPublished === 'boolean') { whereClauses.push(`e."isPublished" = ?`); bindings.push(isPublished); }
    if (search) { whereClauses.push(`e.content ILIKE ?`); bindings.push(`%${search}%`); }
    if (user && !['ADMIN', 'MODERATOR', 'SUPER_ADMIN'].includes(user.role)) {
      if (user.collegeId) {
        whereClauses.push(`(p."collegeId" IS NULL OR p."collegeId" = ?)`);
        bindings.push(user.collegeId);
      } else {
        whereClauses.push(`p."collegeId" IS NULL`);
      }
    }
    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const { rows } = await db.raw(
      `SELECT e.* FROM editorials e
       JOIN problems p ON p.id = e."problemId"
       ${whereString}
       ORDER BY e."createdAt" DESC LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );
    const { rows: countRows } = await db.raw(
      `SELECT COUNT(e.id) as total FROM editorials e JOIN problems p ON p.id = e."problemId" ${whereString}`,
      bindings
    );
    const total = parseInt(countRows[0]?.total || '0', 10);
    return { editorials: rows, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }
}

export default new EditorialRepository();
