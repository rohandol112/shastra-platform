import bcrypt from 'bcrypt';
import db from '../config/db';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from '../validations/authMappers';
import {
  createCollegeSchema,
  createStaffSchema,
  bulkStudentsSchema,
  listStudentsQuerySchema,
} from '../validations/collegeValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import { logger } from '../utils/logger';

const BCRYPT_ROUNDS = 12;
const INSERT_CHUNK_SIZE = 500;

interface StaffUser {
  id: string;
  role: string;
  collegeId?: string | null;
}

export const collegeService = {
  // ----- Colleges (super admin) -----

  async createCollege(input: unknown, userId: string): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createCollegeSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const { rows: existing } = await db.raw(`SELECT id FROM colleges WHERE code = ?`, [data.code]);
    if (existing.length > 0) return fail(errorCodes.conflict, 'A college with this code already exists.');

    const { rows } = await db.raw(
      `INSERT INTO colleges (name, code, "createdBy") VALUES (?, ?, ?) RETURNING *`,
      [data.name, data.code, userId]
    );
    return ok(rows[0]);
  },

  async listColleges(): Promise<ServiceResult<unknown>> {
    const { rows: colleges } = await db.raw(
      `SELECT c.*,
              (SELECT COUNT(id) FROM users WHERE "collegeId" = c.id AND role = 'USER') as "studentCount",
              (SELECT COUNT(id) FROM users WHERE "collegeId" = c.id AND role IN ('TEACHER', 'COLLEGE_ADMIN')) as "staffCount"
       FROM colleges c
       ORDER BY c."createdAt" DESC`
    );
    return ok({
      colleges: colleges.map((c: Record<string, unknown>) => ({
        ...c,
        studentCount: parseInt(String(c.studentCount), 10),
        staffCount: parseInt(String(c.staffCount), 10),
      })),
    });
  },

  async createStaff(collegeId: string, input: unknown): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createStaffSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const { rows: colleges } = await db.raw(`SELECT id, code FROM colleges WHERE id = ?`, [collegeId]);
    if (colleges.length === 0) return fail(errorCodes.notFound, 'College not found.');
    const collegeCode = colleges[0].code;

    const { rows: existingUsers } = await db.raw(`SELECT id FROM users WHERE email = ?`, [data.email]);
    if (existingUsers.length > 0) return fail(errorCodes.conflict, 'A user with this email already exists.');

    // Ensure globally unique username
    const baseUsername = data.email.split('@')[0].replace(/[^a-z0-9_-]/g, '');
    const username = `${collegeCode}_${baseUsername}_${Date.now().toString().slice(-4)}`;

    const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

    const { rows } = await db.raw(
      `INSERT INTO users (username, email, "passwordHash", "firstName", "lastName", role, "collegeId", gender, "isActive", "isVerified")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, true, true)
       RETURNING id, username, email, "firstName", "lastName", role, gender`,
      [
        username,
        data.email,
        passwordHash,
        data.firstName,
        data.lastName || null,
        data.role,
        collegeId,
        data.gender || null,
      ]
    );

    return ok(rows[0]);
  },

  // ----- Bulk student import (teacher / college admin / super admin) -----

  async bulkCreateStudents(input: unknown, staff: StaffUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(bulkStudentsSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    // Staff import into their own college; only super admins may target any.
    const isSuperAdmin = staff.role === 'ADMIN' || staff.role === 'MODERATOR' || staff.role === 'SUPER_ADMIN';
    const collegeId = isSuperAdmin ? (data.collegeId ?? staff.collegeId) : staff.collegeId;
    if (!collegeId) {
      return fail(
        errorCodes.validationError,
        isSuperAdmin ? 'collegeId is required.' : 'Your account is not linked to a college.'
      );
    }

    const { rows: colleges } = await db.raw(`SELECT id, code FROM colleges WHERE id = ?`, [collegeId]);
    if (colleges.length === 0) return fail(errorCodes.notFound, 'College not found.');
    const collegeCode = colleges[0].code as string;

    // Same password for the whole batch → hash ONCE (hashing 10k times at
    // cost 12 would take minutes of CPU for zero extra security).
    const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

    // De-duplicate within the sheet itself.
    const seen = new Set<string>();
    const students = data.students.filter((s) => {
      const key = s.uid.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    let created = 0;
    let skipped = 0;
    const errors: { uid: string; reason: string }[] = [];

    // Chunked multi-row INSERT ... ON CONFLICT DO NOTHING — one round-trip
    // per 500 students instead of 10k individual inserts.
    for (let offset = 0; offset < students.length; offset += INSERT_CHUNK_SIZE) {
      const chunk = students.slice(offset, offset + INSERT_CHUNK_SIZE);

      const valuesSql: string[] = [];
      const bindings: any[] = [];
      for (const s of chunk) {
        const uid = s.uid.trim();
        // Username must be globally unique — prefix with the college code.
        const username = `${collegeCode}_${uid}`.toLowerCase().replace(/[^a-z0-9_-]/g, '');
        valuesSql.push(`(?, ?, ?, ?, ?, ?, ?, 'USER', true, ?)`);
        bindings.push(
          username,
          s.email ?? null,
          s.phone ?? null,
          passwordHash,
          s.firstName ?? null,
          s.lastName ?? null,
          uid,
          collegeId
        );
      }

      try {
        const { rows } = await db.raw(
          `INSERT INTO users (username, email, phone, "passwordHash", "firstName", "lastName", uid, role, "isActive", "collegeId")
           VALUES ${valuesSql.join(', ')}
           ON CONFLICT DO NOTHING
           RETURNING id`,
          bindings
        );
        created += rows.length;
        skipped += chunk.length - rows.length;
      } catch (err) {
        // A bad chunk (e.g. malformed email constraint) shouldn't kill the
        // whole import — fall back to row-by-row for this chunk.
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'students bulk: chunk insert failed, retrying row-by-row'
        );
        for (const s of chunk) {
          const uid = s.uid.trim();
          const username = `${collegeCode}_${uid}`.toLowerCase().replace(/[^a-z0-9_-]/g, '');
          try {
            const { rows } = await db.raw(
              `INSERT INTO users (username, email, phone, "passwordHash", "firstName", "lastName", uid, role, "isActive", "collegeId")
               VALUES (?, ?, ?, ?, ?, ?, ?, 'USER', true, ?)
               ON CONFLICT DO NOTHING
               RETURNING id`,
              [username, s.email ?? null, s.phone ?? null, passwordHash, s.firstName ?? null, s.lastName ?? null, uid, collegeId]
            );
            if (rows.length > 0) created += 1;
            else skipped += 1;
          } catch (rowErr) {
            errors.push({ uid, reason: rowErr instanceof Error ? rowErr.message.slice(0, 120) : 'insert failed' });
          }
        }
      }
    }

    logger.info({ collegeId, created, skipped, failed: errors.length }, 'students bulk import finished');
    return ok({
      created,
      skipped,
      failed: errors.length,
      errors: errors.slice(0, 20),
      total: students.length,
      loginHint: `Students sign in with username "<collegecode>_<uid>" (e.g. ${collegeCode}_${students[0]?.uid ?? 'UID'}) and the shared password.`,
    });
  },

  async listStudents(input: unknown, staff: StaffUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listStudentsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const q = parsed.data;

    const isSuperAdmin = staff.role === 'ADMIN' || staff.role === 'MODERATOR' || staff.role === 'SUPER_ADMIN';
    const collegeId = isSuperAdmin ? (q.collegeId ?? staff.collegeId) : staff.collegeId;
    if (!collegeId) return fail(errorCodes.validationError, 'collegeId is required.');

    const whereClauses = [`"collegeId" = ?`, `role = 'USER'`];
    const bindings: any[] = [collegeId];

    if (q.search) {
      whereClauses.push(`(uid ILIKE ? OR username ILIKE ? OR "firstName" ILIKE ? OR "lastName" ILIKE ?)`);
      const s = `%${q.search}%`;
      bindings.push(s, s, s, s);
    }

    const whereString = `WHERE ${whereClauses.join(' AND ')}`;
    const skip = (q.page - 1) * q.limit;

    const { rows: students } = await db.raw(
      `SELECT id, uid, username, email, phone, "firstName", "lastName", "isActive", "createdAt", "lastLoginAt"
       FROM users ${whereString}
       ORDER BY uid ASC
       LIMIT ? OFFSET ?`,
      [...bindings, q.limit, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM users ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    return ok({
      students,
      pagination: { page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) },
    });
  },
};
