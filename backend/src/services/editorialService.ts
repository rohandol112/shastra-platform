import { ZodError } from 'zod';
import { EditorialRepository } from '../repositories/editorialRepository';
import { PortalEditorialRepository } from '../repositories/portalEditorialRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { zodErrorResult } from '../validations/authMappers';
import { listEditorialsQuerySchema, createEditorialSchema } from '../validations/editorialValidation';
import type { ServiceResult } from '../types/serviceResult';
import db from '../config/db';
import { canManageCollegeResource, type AuthorizationUser } from '../utils/authorization';

async function canManageProblem(user: any, problemId: string): Promise<boolean> {
  if (!user) return false;
  const { rows } = await db.raw(`SELECT "collegeId" FROM problems WHERE id = ? LIMIT 1`, [problemId]);
  return rows.length > 0 && canManageCollegeResource(user, rows[0].collegeId);
}

const editorialRepo = new EditorialRepository();
const portalEditorialRepo = new PortalEditorialRepository();

export const editorialService = {
  // Admin Service Methods
  async listAdmin(input: unknown, user: any): Promise<ServiceResult<any>> {
    try {
      const q = listEditorialsQuerySchema.parse(input);
      const data = await editorialRepo.findMany(q, user);
      return { success: true, data };
    } catch (err) {
      if (err instanceof ZodError) return zodErrorResult(err);
      throw err;
    }
  },

  async getAdmin(id: string, user: any): Promise<ServiceResult<any>> {
    const data = await editorialRepo.findById(id);
    if (!data) return { success: false, message: 'Editorial not found', code: 'NOT_FOUND' };
    if (!(await canManageProblem(user, data.problemId))) {
      return { success: false, message: 'Forbidden access', code: 'FORBIDDEN' };
    }
    return { success: true, data };
  },

  async createAdmin(input: unknown, user: any): Promise<ServiceResult<any>> {
    try {
      const data = createEditorialSchema.parse(input);
      if (!(await canManageProblem(user, data.problemId))) {
        return { success: false, message: 'Forbidden access', code: 'FORBIDDEN' };
      }
      const created = await editorialRepo.create({ ...data, authorId: user.id });
      return { success: true, data: created };
    } catch (err) {
      if (err instanceof ZodError) return zodErrorResult(err);
      throw err;
    }
  },

  // Portal Service Methods
  async getPublicByProblemId(problemId: string, user?: AuthorizationUser): Promise<ServiceResult<any>> {
    const { rows: problems } = await db.raw(
      `SELECT "isPublic", "collegeId" FROM problems WHERE id = ? LIMIT 1`,
      [problemId]
    );
    if (
      problems.length === 0 ||
      !problems[0].isPublic ||
      (problems[0].collegeId != null && !canManageCollegeResource(user, problems[0].collegeId))
    ) {
      return { success: false, message: 'Editorial not found', code: 'NOT_FOUND' };
    }
    const data = await portalEditorialRepo.getEditorialByProblemId(problemId);
    if (!data) return { success: false, message: 'Editorial not found', code: 'NOT_FOUND' };
    return { success: true, data };
  },
};
