import crypto from 'node:crypto';
import db from '../../config/db';
import { env } from '../../config/env';

export type PromptAdmissionKind = 'VISIBLE_TEST' | 'FINAL_SUBMISSION';
export type PromptAdmissionErrorCode =
  | 'EVALUATION_BUSY'
  | 'EVALUATION_COOLDOWN'
  | 'RUN_LIMIT_EXCEEDED'
  | 'EVALUATION_CAPACITY';

export class PromptAdmissionError extends Error {
  public readonly status = 429;

  constructor(
    public readonly code: PromptAdmissionErrorCode,
    message: string,
    public readonly retryAfter: number,
  ) {
    super(message);
    this.name = 'PromptAdmissionError';
  }
}

export interface PromptScopeInput {
  problemId: string;
  contestId?: string | null;
  sectionId?: string | null;
  attemptId?: string | null;
}

/** The same assessment attempt is one concurrency/quota scope. */
export function promptEvaluationScopeKey(input: PromptScopeInput): string {
  if (input.attemptId) return `attempt:${input.attemptId}`;
  if (input.sectionId) return `section:${input.sectionId}`;
  if (input.contestId) return `contest:${input.contestId}`;
  return `practice:${input.problemId}`;
}

export function cooldownRetryAfter(
  lastStartedAt: Date | string | null | undefined,
  nowMs = Date.now(),
  cooldownMs = env.promptEvaluationCooldownMs,
): number {
  if (!lastStartedAt || cooldownMs <= 0) return 0;
  const startedMs = new Date(lastStartedAt).getTime();
  if (!Number.isFinite(startedMs)) return 0;
  return Math.max(0, Math.ceil((startedMs + cooldownMs - nowMs) / 1000));
}

export function shouldApplyPromptCooldown(kind: PromptAdmissionKind): boolean {
  // A candidate may test visible cases and then immediately submit the prompt
  // for grading. The final job remains serialized and quota-limited, but the
  // exploratory-test cooldown must not make the primary submit action appear
  // broken.
  return kind === 'VISIBLE_TEST';
}

export interface PromptAdmissionReservation {
  token: string;
  scopeKey: string;
  runsUsed: number;
  runsRemaining: number;
  kind: PromptAdmissionKind;
}

function lockKey(userId: string, scopeKey: string): string {
  return `prompt-admission:${userId}:${scopeKey}`;
}

export class PromptEvaluationAdmissionService {
  async reserve(input: PromptScopeInput & { userId: string; kind: PromptAdmissionKind }): Promise<PromptAdmissionReservation> {
    const scopeKey = promptEvaluationScopeKey(input);
    const token = crypto.randomUUID();

    return db.transaction(async (trx) => {
      // Serialize all problems in one assessment scope for this user. The
      // row-level lock below protects the per-problem quota; this advisory
      // lock protects the broader "one active evaluation per scope" rule.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [lockKey(input.userId, scopeKey)]);

      const { rows: activeRows } = await trx.raw(
        `SELECT "activeSince" FROM prompt_evaluation_admissions
         WHERE "userId" = ? AND "scopeKey" = ? AND "activeToken" IS NOT NULL
         FOR UPDATE`,
        [input.userId, scopeKey],
      );
      const activeSince = activeRows[0]?.activeSince;
      if (activeSince) {
        const activeAge = Date.now() - new Date(activeSince).getTime();
        if (Number.isFinite(activeAge) && activeAge < env.promptAdmissionLeaseMs) {
          throw new PromptAdmissionError('EVALUATION_BUSY', 'Another prompt evaluation is already running for this assessment.', 1);
        }
        // A dead request is recoverable. The job worker has its own lease;
        // this only releases an orphaned admission marker.
        await trx.raw(
          `UPDATE prompt_evaluation_admissions
           SET "activeToken" = NULL, "activeJobId" = NULL, "activeSince" = NULL, "updatedAt" = NOW()
           WHERE "userId" = ? AND "scopeKey" = ? AND "activeSince" = ?`,
          [input.userId, scopeKey, activeSince],
        );
      }

      await trx.raw(
        `INSERT INTO prompt_evaluation_admissions
           ("userId", "problemId", "scopeKey", "runsUsed", "createdAt", "updatedAt")
         VALUES (?, ?, ?, 0, NOW(), NOW())
         ON CONFLICT ("userId", "problemId", "scopeKey") DO NOTHING`,
        [input.userId, input.problemId, scopeKey],
      );

      const { rows } = await trx.raw(
        `SELECT "runsUsed", "lastStartedAt", "activeToken"
         FROM prompt_evaluation_admissions
         WHERE "userId" = ? AND "problemId" = ? AND "scopeKey" = ?
         FOR UPDATE`,
        [input.userId, input.problemId, scopeKey],
      );
      const row = rows[0];
      const remainingCooldown = shouldApplyPromptCooldown(input.kind)
        ? cooldownRetryAfter(row?.lastStartedAt)
        : 0;
      if (remainingCooldown > 0) {
        throw new PromptAdmissionError(
          'EVALUATION_COOLDOWN',
          'Please wait before starting another prompt evaluation.',
          remainingCooldown,
        );
      }

      const runsUsed = Number(row?.runsUsed || 0);
      if (runsUsed >= env.promptTestRunLimit) {
        throw new PromptAdmissionError(
          'RUN_LIMIT_EXCEEDED',
          `Prompt evaluation limit reached (${env.promptTestRunLimit} runs for this assessment scope).`,
          0,
        );
      }

      const { rows: capacity } = await trx.raw(
        `SELECT COUNT(*)::int AS count
         FROM assessment_evaluation_jobs
         WHERE status IN ('QUEUED', 'PROCESSING')`,
      );
      if (Number(capacity[0]?.count || 0) >= env.promptEvaluationQueueCapacity) {
        throw new PromptAdmissionError(
          'EVALUATION_CAPACITY',
          'The prompt evaluation queue is full. Please try again shortly.',
          5,
        );
      }

      const { rows: updated } = await trx.raw(
        `UPDATE prompt_evaluation_admissions
         SET "runsUsed" = "runsUsed" + 1, "lastStartedAt" = NOW(),
             "activeToken" = ?, "activeJobId" = NULL, "activeSince" = NOW(), "updatedAt" = NOW()
         WHERE "userId" = ? AND "problemId" = ? AND "scopeKey" = ?
         RETURNING "runsUsed"`,
        [token, input.userId, input.problemId, scopeKey],
      );
      const nextRunsUsed = Number(updated[0]?.runsUsed || runsUsed + 1);
      return {
        token,
        scopeKey,
        runsUsed: nextRunsUsed,
        runsRemaining: Math.max(0, env.promptTestRunLimit - nextRunsUsed),
        kind: input.kind,
      };
    });
  }

  async linkJob(token: string, jobId: string): Promise<void> {
    await db.raw(
      `UPDATE prompt_evaluation_admissions
       SET "activeJobId" = ?, "updatedAt" = NOW()
       WHERE "activeToken" = ?`,
      [jobId, token],
    );
  }

  async touch(tokenOrJobId: string): Promise<void> {
    await db.raw(
      `UPDATE prompt_evaluation_admissions
       SET "activeSince" = NOW(), "updatedAt" = NOW()
       WHERE "activeToken" = ? OR "activeJobId"::text = ?`,
      [tokenOrJobId, tokenOrJobId],
    );
  }

  async release(tokenOrJobId: string): Promise<void> {
    await db.raw(
      `UPDATE prompt_evaluation_admissions
       SET "activeToken" = NULL, "activeJobId" = NULL, "activeSince" = NULL, "updatedAt" = NOW()
       WHERE "activeToken" = ? OR "activeJobId"::text = ?`,
      [tokenOrJobId, tokenOrJobId],
    );
  }
}

export const promptEvaluationAdmissionService = new PromptEvaluationAdmissionService();
