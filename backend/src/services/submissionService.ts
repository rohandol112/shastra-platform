import { randomUUID } from 'crypto';
import db from '../config/db';
import { env } from '../config/env';
import submissionAdminRepo from '../repositories/submissionAdminRepository';
import portalSubmissionRepo from '../repositories/portalSubmissionRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from '../validations/authMappers';
import {
  listSubmissionsQuerySchema,
  createSubmissionSchema,
  runCodeSchema,
  runSamplesSchema,
} from '../validations/submissionValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import {
  judge0Service,
  truncateOutput,
  computeLimits,
  buildRunPayload,
  classifyResult,
} from './external/judge0Service';
import { enqueueJudging, judgeSubmission, refreshContestScore } from './judgingService';
import { kafkaService } from './messaging/kafkaService';
import { redisService } from './external/redisService';
import { logger } from '../utils/logger';
import { mergeSampleCases } from '../utils/sampleCases';
import { AssessmentAccessError, assessmentAccessService } from './assessment/assessmentAccessService';
import {
  canManageCollegeResource,
  canManageOwnedResource,
  isGlobalAdmin,
  type AuthorizationUser,
} from '../utils/authorization';

function normalizeOut(v: string | null | undefined): string {
  return (v ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .trimEnd();
}

interface SampleCaseResult {
  index: number;
  input: string;
  expectedOutput: string;
  actualOutput: string | null;
  status: string;
  time: number;
  memory: number;
}

/**
 * Run code against a problem's VISIBLE (isHidden = false) sample cases only,
 * comparing each output to the expected value with the same normalization the
 * judge uses. Hidden cases are NEVER fetched here — those belong to Submit.
 * Stores an array result in Redis for the poll endpoint.
 */
async function executeSamplesInBackground(
  runId: string,
  userId: string,
  args: { problemId: string; language: string; code: string }
): Promise<void> {
  const store = (result: unknown) =>
    redisService.setRunResult(runId, { userId, status: 'DONE', result, createdAt: Date.now() }, 600);

  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.problemId);
    const probWhere = isUuid ? 'id = ?' : 'slug = ?';
    const { rows: problemRows } = await db.raw(
      `SELECT id, "timeLimit", "memoryLimit", examples, "isPublic" FROM problems WHERE ${probWhere}`,
      [args.problemId]
    );
    if (problemRows.length === 0) {
      await store({
        runId,
        kind: 'samples',
        status: 'FAILED',
        cases: [],
        passed: 0,
        total: 0,
        stderr: 'Problem not found.',
      });
      return;
    }
    const problemRow = problemRows[0];
    if (!problemRow.isPublic) {
      await store({
        runId,
        kind: 'samples',
        status: 'FAILED',
        cases: [],
        passed: 0,
        total: 0,
        stderr: 'Problem not found.',
      });
      return;
    }

    const { rows: visibleTestCases } = await db.raw(
      `SELECT id, input, "expectedOutput", "orderIndex"
       FROM "testCases"
       WHERE "problemId" = ? AND "isHidden" = false
       ORDER BY "orderIndex" ASC`,
      [problemRow.id]
    );

    // Anything staff entered under "Examples" while writing the statement is
    // also a sample case, even if they never duplicated it into Test Cases.
    const cases = mergeSampleCases(
      problemRow.examples,
      visibleTestCases.map((tc: { id: string; input: string; expectedOutput: string; orderIndex: number }) => ({
        id: tc.id,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        explanation: null,
        orderIndex: tc.orderIndex,
      }))
    );

    if (cases.length === 0) {
      await store({
        runId,
        kind: 'samples',
        status: 'FAILED',
        cases: [],
        passed: 0,
        total: 0,
        stderr: 'This problem has no visible sample test cases to run against.',
      });
      return;
    }

    const languageId = judge0Service.getLanguageId(args.language)!;
    const limits = computeLimits(args.language, problemRow.timeLimit ?? 1000, problemRow.memoryLimit ?? 262_144);

    const results: SampleCaseResult[] = [];
    let compileError: string | null = null;

    for (let i = 0; i < cases.length; i++) {
      const tc = cases[i];
      const run = await judge0Service.executeAndWait(
        buildRunPayload({ code: args.code, languageId, stdin: tc.input, limits })
      );
      const classified = classifyResult(run, limits);
      let status = classified.status;
      if (status === 'ACCEPTED' && normalizeOut(run.stdout) !== normalizeOut(tc.expectedOutput)) {
        status = 'WRONG_ANSWER';
      }
      if (status === 'COMPILE_ERROR') {
        compileError = truncateOutput(run.compile_output);
        // Compilation is identical for every case — stop early.
        results.push({
          index: i + 1,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: null,
          status,
          time: classified.timeMs,
          memory: classified.memoryKb,
        });
        break;
      }
      results.push({
        index: i + 1,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        actualOutput: truncateOutput(run.stdout),
        status,
        time: classified.timeMs,
        memory: classified.memoryKb,
      });
    }

    const passed = results.filter((r) => r.status === 'ACCEPTED').length;
    // Aggregate verdict: compile error wins; else all-passed = ACCEPTED; else
    // surface the FIRST failing case's real status (RUNTIME_ERROR / TLE / MLE /
    // WRONG_ANSWER) so the header isn't misleadingly labelled "Wrong Answer".
    const firstFail = results.find((r) => r.status !== 'ACCEPTED');
    const aggregate = compileError
      ? 'COMPILE_ERROR'
      : passed === cases.length
        ? 'ACCEPTED'
        : firstFail?.status ?? 'WRONG_ANSWER';

    await store({
      runId,
      kind: 'samples',
      status: aggregate,
      cases: results,
      passed,
      total: cases.length,
      compileOutput: compileError,
    });
  } catch (err) {
    logger.warn({ runId, err: err instanceof Error ? err.message : String(err) }, 'run-samples: failed');
    await store({
      runId,
      kind: 'samples',
      status: 'FAILED',
      cases: [],
      passed: 0,
      total: 0,
      stderr: 'Code execution service is temporarily unavailable. Please try again.',
    });
  }
}

// Runs currently executing or waiting for a Judge0 slot on this replica.
// Used for backpressure in runPublic.
let activeRuns = 0;

/**
 * Execute a Run in the background (in-process) and store the verdict in Redis.
 * Runs the SAME limit computation + classification as real judging, so Run and
 * Submit never disagree about MLE/TLE. Never throws — a failure is stored as a
 * FAILED result so the client's poll resolves instead of hanging.
 */
async function executeRunInBackground(
  runId: string,
  userId: string,
  data: { code: string; language: string; stdin: string }
): Promise<void> {
  try {
    const { raw, classified } = await judge0Service.runWithLimits({
      code: data.code,
      language: data.language,
      stdin: data.stdin,
      baseTimeMs: 5000,
      baseMemoryKb: 262_144,
    });

    await redisService.setRunResult(
      runId,
      {
        userId,
        status: 'DONE',
        result: {
          runId,
          status: classified.status,
          language: data.language,
          time: classified.timeMs,
          memory: classified.memoryKb,
          stdout: truncateOutput(raw.stdout),
          stderr: [classified.hint, classified.stderr].filter(Boolean).join('\n') || null,
          compilationError: truncateOutput(raw.compile_output),
        },
        createdAt: Date.now(),
      },
      600
    );
  } catch (err) {
    logger.warn({ runId, err: err instanceof Error ? err.message : String(err) }, 'run: execution failed');
    await redisService.setRunResult(
      runId,
      {
        userId,
        status: 'DONE',
        result: {
          runId,
          status: 'FAILED',
          language: data.language,
          time: 0,
          memory: 0,
          stdout: null,
          stderr: 'Code execution service is temporarily unavailable. Please try again.',
          compilationError: null,
        },
        createdAt: Date.now(),
      },
      600
    );
  }
}

// Rate limits removed to support 2k-10k concurrent student bulk submissions

// ---------------------------------------------------------------------------
// Async Run store. POST /run answers in milliseconds with a runId and the
// execution happens in the background; the client polls GET /run/:runId.
// A synchronous Run held the HTTP connection open for the whole Judge0 queue
// wait — under load everything past the gateway's 15s window was severed
// (75/150 requests in the stress test) even though the workers were healthy.
// ---------------------------------------------------------------------------

// Async Run store moved to Redis + RabbitMQ.

// execution logic moved to worker

export const submissionService = {
  // ----- Admin -----

  async listAdmin(input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listSubmissionsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const data = await submissionAdminRepo.findMany(parsed.data, user);
    return ok(data);
  },

  async getAdmin(id: string, user?: any): Promise<ServiceResult<unknown>> {
    const data = await submissionAdminRepo.findById(id, user);
    if (!data) return fail(errorCodes.submissionNotFound, errorMessages[errorCodes.submissionNotFound]);
    return ok(data);
  },

  async deleteAdmin(id: string, user?: any): Promise<ServiceResult<unknown>> {
    const existing = await submissionAdminRepo.findById(id, user);
    if (!existing) return fail(errorCodes.submissionNotFound, errorMessages[errorCodes.submissionNotFound]);
    await submissionAdminRepo.delete(id);
    return ok({ deleted: true });
  },

  async rejudgeAdmin(id: string, user?: any): Promise<ServiceResult<unknown>> {
    const existing = await submissionAdminRepo.findById(id, user);
    if (!existing) return fail(errorCodes.submissionNotFound, errorMessages[errorCodes.submissionNotFound]);

    const { rowCount } = await db.raw(
      `UPDATE submissions
       SET status = 'QUEUED', score = NULL, time = NULL, memory = NULL, "judgedAt" = NULL
       WHERE id = ? AND status NOT IN ('QUEUED', 'RUNNING')`,
      [id]
    );
    if (rowCount === 0) return fail(errorCodes.conflict, 'Submission is already queued or being judged.');
    if (existing.status === 'ACCEPTED' && existing.contestId) {
      try {
        await refreshContestScore(existing.contestId, existing.userId);
      } catch (err) {
        logger.warn(
          { submissionId: id, err: err instanceof Error ? err.message : String(err) },
          'rejudge: failed to refresh contest score before judging'
        );
      }
    }
    enqueueJudging(id);
    return ok({ id, status: 'QUEUED' });
  },

  // ----- Portal -----

  async listPublic(input: unknown, userId: string): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listSubmissionsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const data = await portalSubmissionRepo.findUserSubmissions(userId, parsed.data);
    return ok(data);
  },

  async getPublic(id: string, userId: string): Promise<ServiceResult<unknown>> {
    const data = await portalSubmissionRepo.findById(id, userId);
    if (!data) return fail(errorCodes.submissionNotFound, errorMessages[errorCodes.submissionNotFound]);
    return ok(data);
  },

  async createPublic(input: unknown, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createSubmissionSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    // Staff (super admin / college admin / teacher) may test ANY problem —
    // draft or published — and submit to contest problems before, during or
    // after the contest, without registering. Students follow the normal rules.
    const isStaff = ['ADMIN', 'MODERATOR', 'SUPER_ADMIN', 'COLLEGE_ADMIN', 'TEACHER'].includes(user.role);

    // Problem must exist. Staff see drafts too; students only published ones.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.problemId);
    const query = isUuid
      ? `SELECT id, "isPublic", "collegeId" FROM problems WHERE id = ?`
      : `SELECT id, "isPublic", "collegeId" FROM problems WHERE slug = ?`;
    const { rows: problems } = await db.raw(query, [data.problemId]);
    if (problems.length === 0) {
      return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    }
    const actualProblemId = problems[0].id;

    if (isStaff && !canManageCollegeResource(user, problems[0].collegeId)) {
      return fail(errorCodes.forbidden, 'You are not authorized to test this problem.');
    }

    // Contest submissions use the same contest → participation → section →
    // attempt → problem access boundary as AI and prompt actions. Legacy
    // contests without sections remain compatible: contest membership and
    // problem inclusion are sufficient when no section attempt is supplied.
    if (data.contestId && !isStaff) {
      try {
        const access = await assessmentAccessService.resolve({
          userId: user.id,
          userRole: user.role,
          contestId: data.contestId,
          attemptId: data.attemptId ?? null,
          problemId: actualProblemId,
          requireActive: true,
          requireAttempt: Boolean(data.attemptId),
          allowPractice: false,
        });
        if (access.contestProblem?.sectionId && !data.attemptId) {
          return fail(errorCodes.forbidden, 'Start the assessment section before submitting this problem.');
        }
      } catch (err) {
        if (err instanceof AssessmentAccessError) {
          const mapped = err.code === 'NOT_REGISTERED'
            ? errorCodes.notRegistered
            : err.code === 'PROBLEM_NOT_IN_SECTION'
              ? errorCodes.problemNotInContest
              : err.code === 'CONTEST_NOT_RUNNING'
                ? errorCodes.contestNotRunning
                : err.code === 'QUESTION_EXPIRED' || err.code === 'SECTION_EXPIRED' || err.code === 'SECTION_CLOSED'
                  ? errorCodes.conflict
                : errorCodes.forbidden;
          return fail(mapped, err.message);
        }
        throw err;
      }
    } else if (data.contestId && isStaff && !isGlobalAdmin(user)) {
      const { rows: contests } = await db.raw(
        `SELECT creator."collegeId" AS "creatorCollegeId"
         FROM contests c
         LEFT JOIN users creator ON creator.id = c."createdBy"
         WHERE c.id = ?`,
        [data.contestId]
      );
      if (contests.length === 0) {
        return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
      }
      if (!canManageOwnedResource(user, contests[0].creatorCollegeId)) {
        return fail(errorCodes.forbidden, 'You are not authorized to test this contest.');
      }
    } else if (
      !data.contestId &&
      !isStaff &&
      (!problems[0].isPublic || !canManageCollegeResource(user, problems[0].collegeId))
    ) {
      // Students may only practice-submit against published problems in their
      // tenant (or the shared global problem pool).
      return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    }

    const created = await portalSubmissionRepo.createSubmission({
      problemId: actualProblemId,
      contestId: data.contestId ?? null,
      sectionAttemptId: data.attemptId ?? null,
      language: data.language,
      code: data.code,
      userId: user.id,
      status: 'QUEUED',
    });

    // Judge asynchronously: Kafka worker when enabled, otherwise in-process.
    if (env.kafkaEnabled) {
      kafkaService
        .publishSubmissionCreated({ submissionId: created.id, userId: user.id })
        .catch((err) => {
          logger.warn({ err: err.message }, 'Kafka dispatch failed; falling back to in-process judging');
          enqueueJudging(created.id);
        });
    } else {
      enqueueJudging(created.id);
    }

    return ok(created);
  },

  /**
   * Async "Run" against custom stdin — answers immediately with a runId;
   * the client polls getRunResult until the verdict lands. The HTTP request
   * never waits on Judge0, so gateway timeouts cannot sever it no matter how
   * deep the execution queue is.
   */
  async runPublic(input: unknown, userId: string): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(runCodeSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    if (!judge0Service.getLanguageId(data.language)) {
      return fail(errorCodes.unsupportedLanguage, errorMessages[errorCodes.unsupportedLanguage]);
    }

    const runId = (data as any).runId || randomUUID();

    // Backpressure: if too many runs are already queued/executing on this
    // replica, shed load with a terminal BUSY result instead of accepting work
    // we'd only hold in memory and time out. The client shows it and can retry.
    if (activeRuns >= env.runMaxPending) {
      return ok({
        runId,
        status: 'FAILED',
        language: data.language,
        time: 0,
        memory: 0,
        stdout: null,
        stderr: 'The judge is at full capacity right now. Please try again in a few seconds.',
        compilationError: null,
      });
    }

    // Save initial PENDING state to Redis with setnx for idempotency (a retried
    // POST with the same runId won't double-execute).
    let isNew = false;
    try {
      isNew = await redisService.setnxRunResult(
        runId,
        { userId, status: 'PENDING', result: null, createdAt: Date.now() },
        600
      );
    } catch {
      return fail(errorCodes.internalError, 'Failed to queue run. Please try again.');
    }

    if (!isNew) {
      return ok({ runId, status: 'PENDING', idempotent: true });
    }

    // Execute in the background on THIS process and write the verdict to the
    // shared Redis store. The HTTP request returns instantly (no gateway
    // timeout); polling works across replicas because the result lives in Redis.
    // The global Judge0 gate (judge0Service) caps how many actually hit Judge0.
    activeRuns += 1;
    void executeRunInBackground(runId, userId, {
      code: data.code,
      language: data.language,
      stdin: data.stdin || '',
    }).finally(() => {
      activeRuns -= 1;
    });

    return ok({ runId, status: 'PENDING' });
  },

  /**
   * Async "Run against sample cases" — runs the code against every VISIBLE
   * (non-hidden) test case of a problem and reports per-case pass/fail. Hidden
   * cases are never touched (that only happens on Submit). Returns a runId
   * immediately; the client polls getRunResult for the aggregated verdict.
   */
  async runSamplesPublic(input: unknown, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(runSamplesSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.problemId);
    const problemLookup = isUuid ? 'id = ?' : 'slug = ?';
    const { rows: problems } = await db.raw(
      `SELECT "isPublic", "collegeId" FROM problems WHERE ${problemLookup} LIMIT 1`,
      [data.problemId]
    );
    if (problems.length === 0 || !problems[0].isPublic || !canManageCollegeResource(user, problems[0].collegeId)) {
      return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    }

    if (!judge0Service.getLanguageId(data.language)) {
      return fail(errorCodes.unsupportedLanguage, errorMessages[errorCodes.unsupportedLanguage]);
    }

    const runId = randomUUID();

    if (activeRuns >= env.runMaxPending) {
      return ok({
        runId,
        status: 'FAILED',
        kind: 'samples',
        cases: [],
        passed: 0,
        total: 0,
        compileOutput: 'The judge is at full capacity right now. Please try again in a few seconds.',
      });
    }

    let isNew = false;
    try {
      isNew = await redisService.setnxRunResult(
        runId,
        { userId: user.id, status: 'PENDING', result: null, createdAt: Date.now() },
        600
      );
    } catch {
      return fail(errorCodes.internalError, 'Failed to queue run. Please try again.');
    }

    if (!isNew) {
      return ok({ runId, status: 'PENDING', idempotent: true });
    }

    activeRuns += 1;
    void executeSamplesInBackground(runId, user.id, {
      problemId: data.problemId,
      language: data.language,
      code: data.code,
    }).finally(() => {
      activeRuns -= 1;
    });

    return ok({ runId, status: 'PENDING' });
  },

  /** Poll endpoint for async runs. */
  async getRunResult(runId: string, userId: string): Promise<ServiceResult<unknown>> {
    const record = await redisService.getRunResult(runId);
    if (!record || record.userId !== userId) {
      return fail(errorCodes.notFound, 'Run not found or expired.');
    }
    if (record.status === 'PENDING') {
      return ok({ runId, status: 'PENDING' });
    }
    return ok(record.result);
  },

  // Shared by the Kafka worker so both paths use identical judging logic.
  judgeSubmission,
};
