import db from '../config/db';
import { v4 as uuidv4 } from 'uuid';

export class UserRepository {
  /** Minimal name lookup for display purposes — skips findById's stats joins. */
  async findNameById(userId: string): Promise<{ firstName: string | null; lastName: string | null } | null> {
    const { rows } = await db.raw(
      `SELECT "firstName", "lastName" FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async findById(userId: string) {
    const { rows: users } = await db.raw(
      `SELECT id, email, username, phone, "firstName", "lastName", avatar, provider, role, "isActive", "isVerified", "collegeId", uid, "lastLoginAt", "createdAt", "updatedAt"
       FROM users WHERE id = ?`,
      [userId]
    );

    if (users.length === 0) return null;
    const user = users[0];

    const { rows: stats } = await db.raw(
      `SELECT COUNT(id) as "submissionsCount" FROM submissions WHERE "userId" = ?`,
      [userId]
    );

    const { rows: participations } = await db.raw(
      `SELECT COUNT(id) as "participationsCount" FROM "contestParticipations" WHERE "userId" = ?`,
      [userId]
    );

    return {
      ...user,
      _count: {
        submissions: parseInt(stats[0].submissionsCount || '0', 10),
        contestParticipations: parseInt(participations[0].participationsCount || '0', 10),
      }
    };
  }

  async findAuthState(userId: string): Promise<{
    id: string;
    email: string | null;
    role: string;
    isActive: boolean;
    collegeId: string | null;
  } | null> {
    const { rows } = await db.raw(
      `SELECT id, email, role, "isActive", "collegeId"
       FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async findMany({ page = 1, limit = 20, role, isActive, search, sortBy = 'createdAt', sortOrder = 'desc' }: any) {
    const skip = (page - 1) * limit;

    let whereClauses: string[] = [];
    let bindings: any[] = [];

    if (role) {
      whereClauses.push(`role = ?`);
      bindings.push(role);
    }
    if (typeof isActive === 'boolean') {
      whereClauses.push(`"isActive" = ?`);
      bindings.push(isActive);
    }
    if (search) {
      whereClauses.push(`(email ILIKE ? OR username ILIKE ? OR "firstName" ILIKE ? OR "lastName" ILIKE ?)`);
      const searchParam = `%${search}%`;
      bindings.push(searchParam, searchParam, searchParam, searchParam);
    }

    const whereString = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    
    const allowedSortColumns = ['createdAt', 'email', 'username', 'role', 'isActive'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `"${sortBy}"` : '"createdAt"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: users } = await db.raw(
      `SELECT id, email, username, phone, "firstName", "lastName", avatar, provider, role, "isActive", "isVerified", "lastLoginAt", "createdAt"
       FROM users
       ${whereString}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT ? OFFSET ?`,
      [...bindings, limit, skip]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(id) as total FROM users ${whereString}`,
      bindings
    );

    const total = parseInt(countResult[0].total, 10);

    return {
      users,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  async findByCredentials(key: string, value: string) {
    // Allowlist prevents any chance of column-name injection.
    // providerId is needed by the Google OAuth flow to find a returning user
    // whose Google email changed since sign-up.
    const allowedKeys = ['id', 'email', 'username', 'phone', 'providerId'];
    if (!allowedKeys.includes(key) || !value) return null;
    const { rows } = await db.raw(`SELECT * FROM users WHERE "${key}" = ? LIMIT 1`, [value]);
    return rows.length > 0 ? rows[0] : null;
  }

  async create(data: any) {
    const id = uuidv4();
    const keys = Object.keys(data);
    const columns = keys.map(k => `"${k}"`).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    const values = Object.values(data) as any[];
    
    const { rows } = await db.raw(
      `INSERT INTO users (id, ${columns}) VALUES (?, ${placeholders}) RETURNING *`,
      [id, ...values]
    );
    return rows[0];
  }

  async update(id: string, data: any) {
    const keys = Object.keys(data);
    if (keys.length === 0) return this.findById(id);

    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(data), id] as any[];

    const { rows } = await db.raw(
      `UPDATE users SET ${setClause}, "updatedAt" = NOW() WHERE id = ? RETURNING *`,
      values
    );
    return rows[0];
  }

  async updateRole(id: string, role: string) {
    return this.update(id, { role });
  }

  async updateStatus(id: string, isActive: boolean) {
    return this.update(id, { isActive });
  }

  async deleteById(id: string) {
    await db.raw(`DELETE FROM users WHERE id = ?`, [id]);
    return true;
  }
}

export default new UserRepository();
