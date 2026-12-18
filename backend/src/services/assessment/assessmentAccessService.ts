import db from '../../config/db';
import { canonicalProblemType, isAttemptExpired, isSectionProblemCompatible } from './assessmentDomain';
import {
  getContestAssessmentDeadline,
  getQuestionAssessmentLimit,
} from './assessmentTiming';
import { contestQuestionAttemptRepository } from '../../repositories/contestQuestionAttemptRepository';

export type AssessmentAccessCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'NOT_REGISTERED'
  | 'CONTEST_NOT_RUNNING'
  | 'SECTION_CLOSED'
  | 'SECTION_EXPIRED'
  | 'QUESTION_EXPIRED'
  | 'PROBLEM_NOT_IN_SECTION'
  | 'INVALID_INPUT';

export class AssessmentAccessError extends Error {
  constructor(
    public readonly code: AssessmentAccessCode,
    message: string,
    public readonly status = code === 'NOT_FOUND' ? 404 : code === 'FORBIDDEN' || code === 'NOT_REGISTERED' ? 403 : 409,
  ) {
    super(message);
    this.name = 'AssessmentAccessError';
  }
}

export interface AssessmentAccessContext {
  contest: any | null;
  participation: any | null;
  section: any | null;
  attempt: any | null;
  problem: any | null;
  contestProblem: any | null;
}

export interface ResolveAssessmentAccessInput {
  userId: string;
  userRole?: string | null;
  contestId?: string | null;
  sectionId?: string | null;
  attemptId?: string | null;
  problemId?: string | null;
  requiredProblemType?: string | string[];
  /** Candidate operations default to true; internal workers can opt out. */
  requireActive?: boolean;
  requireAttempt?: boolean;
  allowPractice?: boolean;
}

const STAFF_ROLES = new Set(['ADMIN', 'MODERATOR', 'SUPER_ADMIN', 'COLLEGE_ADMIN', 'TEACHER']);

/**
 * Shared candidate access boundary for the assessment surface.
 *
 * It deliberately resolves identifiers with `::text` so a route slug cannot
 * cause Postgres to cast a non-UUID string before the slug branch is reached.
 */
export class AssessmentAccessService {
  async resolveContest(identifier: string): Promise<any> {
    const { rows } = await db.raw(
      `SELECT * FROM contests WHERE id::text = ? OR slug = ? LIMIT 1`,
      [identifier, identifier],
    );
    if (rows.length === 0) throw new AssessmentAccessError('NOT_FOUND', 'Contest not found');
    return rows[0];
  }

  async resolveProblem(identifier: string): Promise<any> {
    const { rows } = await db.raw(
      `SELECT * FROM problems WHERE id::text = ? OR slug = ? LIMIT 1`,
      [identifier, identifier],
    );
    if (rows.length === 0) throw new AssessmentAccessError('NOT_FOUND', 'Problem not found');
    return rows[0];
  }

  private async loadSection(sectionId: string): Promise<any> {
    const bindings: any[] = [sectionId];
    const predicate = `s.id::text = ?`;
    const { rows } = await db.raw(
      `SELECT s.*, c.id AS "resolvedContestId", c.slug AS "contestSlug", c.status AS "contestStatus",
              c."startTime" AS "contestStartTime", c."endTime" AS "contestEndTime",
              c.duration AS "contestDuration"
       FROM contest_sections s
       JOIN contests c ON c.id = s."contestId"
       WHERE ${predicate}
       LIMIT 1`,
      bindings,
    );
    if (rows.length === 0) throw new AssessmentAccessError('NOT_FOUND', 'Assessment section not found');
    return rows[0];
  }

  private async loadParticipation(contestId: string, userId: string): Promise<any> {
    const { rows } = await db.raw(
      `SELECT * FROM "contestParticipations"
       WHERE "contestId" = ? AND "userId" = ? LIMIT 1`,
      [contestId, userId],
    );
    if (rows.length === 0) throw new AssessmentAccessError('NOT_REGISTERED', 'Register for the contest first');
    return rows[0];
  }

  private assertContestActive(contest: any): void {
    const now = Date.now();
    if (contest.status !== 'RUNNING' || new Date(contest.startTime).getTime() > now) {
      throw new AssessmentAccessError('CONTEST_NOT_RUNNING', 'This contest is not currently running');
    }
    const deadline = getContestAssessmentDeadline(contest);
    if (deadline && deadline.getTime() <= now) {
      throw new AssessmentAccessError('SECTION_EXPIRED', 'This contest has ended');
    }
  }

  private assertParticipationOpen(participation: any): void {
    if (participation.isFinished || participation.isDisqualified) {
      throw new AssessmentAccessError('FORBIDDEN', 'This contest participation is finished or disqualified');
    }
  }

  private assertRequiredType(problem: any, requiredProblemType?: string | string[]): void {
    if (!requiredProblemType) return;
    const allowed = (Array.isArray(requiredProblemType) ? requiredProblemType : [requiredProblemType]).map((v) =>
      canonicalProblemType(v),
    );
    if (!allowed.includes(canonicalProblemType(problem.type))) {
      throw new AssessmentAccessError('FORBIDDEN', 'This problem is not enabled for this assessment operation');
    }
  }

  async resolve(input: ResolveAssessmentAccessInput): Promise<AssessmentAccessContext> {
    const isStaff = STAFF_ROLES.has(String(input.userRole || '').toUpperCase());
    let contest: any | null = null;
    let participation: any | null = null;
    let section: any | null = null;
    let attempt: any | null = null;
    let problem: any | null = null;
    let contestProblem: any | null = null;

    if (input.attemptId) {
      const { rows } = await db.raw(
        `SELECT a.*, s.kind, s.title AS "sectionTitle", s."isEnabled", s."durationMinutes", s."aiTokenBudget",
                c.id AS "contestRowId", c.title AS "contestTitle", c.slug AS "contestSlug",
                c.status AS "contestStatus", c."startTime" AS "contestStartTime",
                c."endTime" AS "contestEndTime", c.duration AS "contestDuration",
                c."assessmentMode" AS "assessmentMode"
         FROM contest_section_attempts a
         JOIN contest_sections s ON s.id = a."sectionId"
         JOIN contests c ON c.id = a."contestId"
         WHERE a.id::text = ? AND a."userId" = ? LIMIT 1`,
        [input.attemptId, input.userId],
      );
      if (rows.length === 0) throw new AssessmentAccessError('FORBIDDEN', 'Attempt not found or belongs to another user');
      attempt = rows[0];
      contest = {
        id: rows[0].contestRowId,
        title: rows[0].contestTitle,
        slug: rows[0].contestSlug,
        status: rows[0].contestStatus,
        startTime: rows[0].contestStartTime,
        endTime: rows[0].contestEndTime,
        duration: rows[0].contestDuration,
        assessmentMode: rows[0].assessmentMode,
      };
      section = {
        id: rows[0].sectionId,
        contestId: rows[0].contestId,
        kind: rows[0].kind,
        title: rows[0].sectionTitle,
        isEnabled: rows[0].isEnabled,
        durationMinutes: rows[0].durationMinutes,
        aiTokenBudget: rows[0].aiTokenBudget,
      };
      if (
        input.contestId &&
        String(rows[0].contestId) !== String(input.contestId) &&
        String(rows[0].contestSlug) !== String(input.contestId)
      ) {
        throw new AssessmentAccessError('FORBIDDEN', 'Attempt does not belong to this contest');
      }
      if (input.sectionId && String(rows[0].sectionId) !== String(input.sectionId)) {
        throw new AssessmentAccessError('FORBIDDEN', 'Attempt does not belong to this section');
      }
    } else if (input.sectionId) {
      section = await this.loadSection(input.sectionId);
      contest = await this.resolveContest(section.contestId);
      if (input.contestId && String(contest.id) !== String(input.contestId) && String(contest.slug) !== String(input.contestId)) {
        throw new AssessmentAccessError('FORBIDDEN', 'Section does not belong to this contest');
      }
    } else if (input.contestId) {
      contest = await this.resolveContest(input.contestId);
    }

    if (contest) {
      // For candidate assessment actions, registration and participation state
      // are checked even when an attempt id was forged or omitted.
      participation = await this.loadParticipation(contest.id, input.userId);
      if (input.requireActive !== false && !isStaff) {
        this.assertContestActive(contest);
        this.assertParticipationOpen(participation);
      }
    }

    if (section && String(section.contestId) !== String(contest?.id)) {
      throw new AssessmentAccessError('FORBIDDEN', 'Section does not belong to this contest');
    }
    if (section?.isEnabled === false) throw new AssessmentAccessError('FORBIDDEN', 'This section is disabled');

    if (input.requireAttempt && !attempt) {
      throw new AssessmentAccessError('INVALID_INPUT', 'An active section attempt is required');
    }
    if (attempt && input.requireActive !== false && !isStaff) {
      if (attempt.status !== 'IN_PROGRESS') {
        throw new AssessmentAccessError('SECTION_CLOSED', 'This section is already submitted');
      }
      if (isAttemptExpired({
        expiresAt: attempt.expiresAt,
        contestEndTime: getContestAssessmentDeadline(contest) ?? contest.endTime,
      })) {
        throw new AssessmentAccessError('SECTION_EXPIRED', 'Time is up for this section');
      }
    }

    if (input.problemId) {
      problem = await this.resolveProblem(input.problemId);
      this.assertRequiredType(problem, input.requiredProblemType);

      if (!contest) {
        if (!input.allowPractice && !isStaff && !problem.isPublic) {
          throw new AssessmentAccessError('FORBIDDEN', 'This problem is not available for practice');
        }
      } else {
        const bindings: any[] = [contest.id, problem.id];
        let query = `SELECT cp.*, s.kind AS "sectionKind"
                     FROM "contestProblems" cp
                     LEFT JOIN contest_sections s ON s.id = cp."sectionId"
                     WHERE cp."contestId" = ? AND cp."problemId" = ?`;
        if (section) {
          query += ` AND cp."sectionId" = ?`;
          bindings.push(section.id);
        }
        query += ` LIMIT 1`;
        const { rows } = await db.raw(query, bindings);
        if (rows.length === 0) throw new AssessmentAccessError('PROBLEM_NOT_IN_SECTION', 'Problem is not part of this contest section');
        contestProblem = rows[0];

        if (section && !isSectionProblemCompatible(section.kind, problem.type)) {
          throw new AssessmentAccessError('FORBIDDEN', 'Problem type does not match this assessment section');
        }
        if (attempt && attempt.sectionId !== contestProblem.sectionId) {
          throw new AssessmentAccessError('FORBIDDEN', 'Problem does not belong to the active section attempt');
        }

        // Starting any contest-bound problem action creates the immutable
        // per-question timer. This is also the boundary used by coding,
        // prompt-engineering, and AI-assisted requests.
        if (attempt && input.requireActive !== false && !isStaff) {
          const timeLimitMinutes = getQuestionAssessmentLimit(
            contestProblem.questionTimeLimitMinutes,
            problem.questionTimeLimitMinutes,
          );
          const timer = await contestQuestionAttemptRepository.startOrGet({
            attemptId: attempt.id,
            userId: input.userId,
            itemType: 'PROBLEM',
            itemId: problem.id,
            timeLimitMinutes,
            sectionExpiresAt: attempt.expiresAt,
            contestDeadline: getContestAssessmentDeadline(contest),
          });
          if (contestQuestionAttemptRepository.isExpired(timer)) {
            throw new AssessmentAccessError('QUESTION_EXPIRED', 'Time is up for this question');
          }
        }
      }
    }

    return { contest, participation, section, attempt, problem, contestProblem };
  }
}

export const assessmentAccessService = new AssessmentAccessService();
