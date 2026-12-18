import db from '../config/db';
import contestRepo from '../repositories/contestRepository';
import portalContestRepo from '../repositories/portalContestRepository';
import problemRepo from '../repositories/problemRepository';
import { logger } from '../utils/logger';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from '../validations/authMappers';
import {
  listContestsQuerySchema,
  createContestSchema,
  updateContestSchema,
  updateContestStatusSchema,
  addProblemToContestSchema,
} from '../validations/contestValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import { canManageCollegeResource, canManageOwnedResource, isGlobalAdmin } from '../utils/authorization';

type Requester = { id: string; role: string; collegeId?: string | null };

async function creatorCollegeId(contest: any): Promise<string | null> {
  if (!contest?.createdBy) return null;
  const { rows } = await db.raw(`SELECT "collegeId" FROM users WHERE id = ? LIMIT 1`, [contest.createdBy]);
  return rows[0]?.collegeId ?? null;
}

async function canManageContest(contest: any, user: Requester | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (isGlobalAdmin(user)) return true;
  return canManageOwnedResource(user, await creatorCollegeId(contest));
}

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `contest-${Date.now()}`
  );
}

// Legal contest lifecycle transitions.
const STATUS_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SCHEDULED', 'RUNNING', 'CANCELLED'],
  SCHEDULED: ['RUNNING', 'CANCELLED', 'DRAFT'],
  RUNNING: ['ENDED', 'CANCELLED'],
  ENDED: [],
  CANCELLED: ['DRAFT'],
};

export const contestService = {
  // ----- Admin -----

  async listAdmin(input: unknown, user: Requester): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listContestsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const data = await contestRepo.findMany(parsed.data, user);
    return ok(data);
  },

  async getAdmin(id: string, includeDetails = false, user?: Requester): Promise<ServiceResult<unknown>> {
    const data = await contestRepo.findById(id, {
      includeProblems: includeDetails,
      includeParticipants: includeDetails,
    });
    if (!data) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(data, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
    return ok(data);
  },

  async createAdmin(input: unknown, userId: string): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createContestSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const slug = data.slug || slugify(data.title);
    if (await contestRepo.slugExists(slug)) {
      return fail(errorCodes.slugExists, errorMessages[errorCodes.slugExists]);
    }

    // Duration defaults to the start→end window.
    const duration =
      data.duration ?? Math.max(5, Math.round((data.endTime.getTime() - data.startTime.getTime()) / 60_000));

    const created = await contestRepo.create({
      title: data.title,
      slug,
      description: data.description,
      startTime: data.startTime,
      endTime: data.endTime,
      duration,
      type: data.type,
      status: 'DRAFT',
      rules: data.rules ?? null,
      prizes: data.prizes ?? null,
      maxParticipants: data.maxParticipants ?? null,
      registrationDeadline: data.registrationDeadline ?? null,
      isPublic: data.isPublic,
      createdBy: userId,
    });
    return ok(created);
  },

  async updateAdmin(id: string, input: unknown, user?: Requester): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(updateContestSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const existing = await contestRepo.findById(id);
    if (!existing) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(existing, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    if (data.slug && data.slug !== existing.slug && (await contestRepo.slugExists(data.slug, id))) {
      return fail(errorCodes.slugExists, errorMessages[errorCodes.slugExists]);
    }

    const startTime = data.startTime ?? new Date(existing.startTime);
    const endTime = data.endTime ?? new Date(existing.endTime);
    if (endTime <= startTime) {
      return fail(errorCodes.validationError, 'End time must be after start time');
    }

    const row: Record<string, unknown> = { ...data, updatedAt: new Date() };
    const updated = await contestRepo.update(id, row);
    return ok(updated);
  },

  async deleteAdmin(id: string, user?: Requester): Promise<ServiceResult<unknown>> {
    const existing = await contestRepo.findById(id);
    if (!existing) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(existing, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
    await contestRepo.deleteById(id);
    return ok({ deleted: true });
  },

  async updateStatus(id: string, input: unknown, user?: Requester): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(updateContestStatusSchema, input);
    if (!parsed.ok) return parsed.result;
    const { status } = parsed.data;

    const existing = await contestRepo.findById(id);
    if (!existing) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(existing, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    if (existing.status === status) return ok(existing);

    const allowed = STATUS_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(status)) {
      return fail(
        errorCodes.conflict,
        `Cannot change status from ${existing.status} to ${status}.`
      );
    }

    const updated = await contestRepo.update(id, { status, updatedAt: new Date() });

    // When a SUPER-ADMIN contest ends, auto-publish any draft problems it used
    // so participants can upsolve them from the practice archive. Upsolve
    // submissions go through the normal practice path (no contestId) and never
    // touch the finished contest's leaderboard, so marks stay frozen.
    if (status === 'ENDED') {
      try {
        const { rowCount } = await db.raw(
          `UPDATE problems SET "isPublic" = true, "updatedAt" = NOW()
           WHERE "isPublic" = false
             AND id IN (SELECT "problemId" FROM "contestProblems" WHERE "contestId" = ?)
             AND EXISTS (
               SELECT 1 FROM contests c JOIN users u ON u.id = c."createdBy"
               WHERE c.id = ? AND u.role IN ('ADMIN', 'SUPER_ADMIN')
             )`,
          [id, id]
        );
        if (rowCount > 0) {
          logger.info({ contestId: id, published: rowCount }, 'contest ended: auto-published draft problems for upsolving');
        }
      } catch (err) {
        logger.warn(
          { contestId: id, err: err instanceof Error ? err.message : String(err) },
          'contest ended: failed to auto-publish draft problems'
        );
      }
    }

    return ok(updated);
  },

  async addProblem(contestId: string, input: unknown, user?: Requester): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(addProblemToContestSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(contest, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    const problem = await problemRepo.findById(data.problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageCollegeResource(user, problem.collegeId)) {
      return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
    }

    // Idempotent: adding a problem already in the contest updates its
    // points/bonus/order (the repo upserts), which the edit flow relies on.
    const created = await contestRepo.addProblem(contestId, data.problemId, data);
    return ok(created);
  },

  async removeProblem(contestId: string, problemId: string, user?: Requester): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(contest, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    const removed = await contestRepo.removeProblem(contestId, problemId);
    if (!removed) return fail(errorCodes.problemNotInContest, errorMessages[errorCodes.problemNotInContest]);
    return ok({ removed: true });
  },

  async getParticipants(contestId: string, query: Record<string, string>, user?: Requester): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(contest, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit || '50', 10) || 50));
    const data = await contestRepo.getParticipants(contestId, { page, limit });
    return ok(data);
  },

  async exportResultsAsCsv(contestId: string, user?: Requester): Promise<ServiceResult<string>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canManageContest(contest, user))) return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);

    const data = await contestRepo.getExportData(contestId);
    
    // Build CSV header
    const baseHeaders = ['uid', 'firstName', 'lastName', 'email', 'phone'];
    const problemHeaders = data.problems.map((p: any, i: number) => `P${i + 1} - ${p.title.replace(/,/g, '')}`);
    const summaryHeaders = ['Total Marks', 'Percentile'];
    
    const headers = [...baseHeaders, ...problemHeaders, ...summaryHeaders];
    let csv = headers.join(',') + '\n';

    // Build CSV rows
    for (const p of data.participants) {
      const row = [
        p.user.uid,
        p.user.firstName,
        p.user.lastName,
        p.user.email,
        p.user.phone,
        ...data.problems.map((prob: any) => p.problems[prob.id] ?? 0),
        p.score,
        p.percentile
      ].map(val => {
        if (typeof val === 'string') {
          // Escape quotes and wrap in quotes if there's a comma
          const escaped = val.replace(/"/g, '""');
          return val.includes(',') ? `"${escaped}"` : escaped;
        }
        return val;
      });
      csv += row.join(',') + '\n';
    }

    return ok(csv);
  },

  // ----- Portal -----

  async listPublic(input: unknown, userId: string | null = null): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listContestsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const data = await portalContestRepo.findPublicContests(parsed.data, userId);
    return ok(data);
  },

  async getPublicBySlug(slug: string, userId: string | null = null): Promise<ServiceResult<unknown>> {
    const data = await portalContestRepo.findPublicContestBySlug(slug, userId);
    if (!data) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    return ok(data);
  },

  async registerUser(contestId: string, userId: string): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);

    if (!contest.isPublic || contest.type === 'PRIVATE') {
      return fail(errorCodes.forbidden, 'This contest is not open for public registration.');
    }

    if (contest.type === 'COLLEGE') {
      const { rows: creators } = await db.raw(
        `SELECT "collegeId" FROM users WHERE id = ? LIMIT 1`,
        [contest.createdBy]
      );
      const user = await db.raw(`SELECT "collegeId" FROM users WHERE id = ? LIMIT 1`, [userId]);
      if (!creators[0]?.collegeId || !user.rows[0]?.collegeId || creators[0].collegeId !== user.rows[0].collegeId) {
        return fail(errorCodes.forbidden, 'You are not eligible for this college contest.');
      }
    }

    if (contest.status === 'DRAFT' || contest.status === 'ENDED' || contest.status === 'CANCELLED') {
      return fail(errorCodes.contestEnded, errorMessages[errorCodes.contestEnded]);
    }

    const now = new Date();

    // Late entry is allowed while the contest is still running. Closing
    // registration the instant the clock starts locks out anyone who arrives
    // late, loses a session, or is added at the door — and because sitting any
    // section requires a participation row, a locked-out student cannot take
    // the exam at all. Set registrationDeadline explicitly to close early.
    if (now >= new Date(contest.endTime)) {
      return fail(errorCodes.contestEnded, errorMessages[errorCodes.contestEnded]);
    }

    if (contest.registrationDeadline && new Date(contest.registrationDeadline) <= now) {
      return fail(errorCodes.registrationClosed, errorMessages[errorCodes.registrationClosed]);
    }

    const isRegistered = await portalContestRepo.isUserRegistered(contestId, userId);
    if (isRegistered) return ok({ alreadyRegistered: true }, 'Already registered');

    if (contest.maxParticipants) {
      const { pagination } = await contestRepo.getParticipants(contestId, { page: 1, limit: 1 });
      if (pagination.total >= contest.maxParticipants) {
        return fail(errorCodes.contestFull, errorMessages[errorCodes.contestFull]);
      }
    }

    try {
      const data = await portalContestRepo.registerForContest(contestId, userId);
      return ok(data);
    } catch (err: any) {
      if (err?.code === 'CONTEST_FULL') {
        return fail(errorCodes.contestFull, errorMessages[errorCodes.contestFull]);
      }
      if (err?.code === 'REGISTRATION_CLOSED') {
        return fail(errorCodes.registrationClosed, errorMessages[errorCodes.registrationClosed]);
      }
      if (err?.code === 'CONTEST_NOT_OPEN') {
        return fail(errorCodes.forbidden, 'This contest is not open for public registration.');
      }
      throw err;
    }
  },

  async finishContest(contestId: string, userId: string): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (contest.status !== 'RUNNING' && contest.status !== 'ENDED') {
      return fail(errorCodes.contestNotRunning, errorMessages[errorCodes.contestNotRunning]);
    }

    const finished = await portalContestRepo.finishParticipation(contestId, userId);
    if (!finished) return fail(errorCodes.notRegistered, errorMessages[errorCodes.notRegistered]);
    return ok({ finished: true });
  },

  async unregisterUser(contestId: string, userId: string): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);

    if (contest.status === 'RUNNING' || contest.status === 'ENDED') {
      return fail(errorCodes.conflict, 'Cannot unregister after the contest has started.');
    }

    const removed = await portalContestRepo.unregisterFromContest(contestId, userId);
    if (!removed) return fail(errorCodes.notRegistered, errorMessages[errorCodes.notRegistered]);
    return ok({ unregistered: true });
  },

  async getLeaderboard(
    contestId: string,
    query: Record<string, string>,
    requester?: Requester,
    viewer?: Requester,
  ): Promise<ServiceResult<unknown>> {
    const contest = await contestRepo.findById(contestId);
    if (!contest) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);

    if (requester) {
      if (!(await canManageContest(contest, requester))) {
        return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
      }
    } else if (!contest.isPublic || contest.type === 'PRIVATE' || contest.status === 'DRAFT' || contest.status === 'CANCELLED') {
      return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    } else if (contest.type === 'COLLEGE') {
      if (!viewer) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
      const ownerCollegeId = await creatorCollegeId(contest);
      if (!ownerCollegeId || ownerCollegeId !== viewer.collegeId) {
        return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
      }
    }

    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(query.limit || '100', 10) || 100));
    const data = await portalContestRepo.getContestLeaderboard(contestId, { page, limit });
    return ok(data);
  },

  async getMyContests(userId: string, query: Record<string, string>): Promise<ServiceResult<unknown>> {
    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query.limit || '10', 10) || 10));
    const data = await portalContestRepo.getUserContests(userId, { page, limit });
    return ok(data);
  },

  async getUpcoming(userId: string | null = null): Promise<ServiceResult<unknown>> {
    const contests = await portalContestRepo.getUpcomingContests(5, userId);
    return ok({ contests });
  },

  async getRunning(userId: string | null = null): Promise<ServiceResult<unknown>> {
    const contests = await portalContestRepo.getRunningContests(userId);
    return ok({ contests });
  },
};
