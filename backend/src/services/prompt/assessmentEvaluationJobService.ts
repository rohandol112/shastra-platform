import crypto from 'node:crypto';
import db from '../../config/db';
import { env } from '../../config/env';

export interface PromptEvaluationJob {
  id: string;
  kind: 'PROMPT_FINAL';
  userId: string;
  contestId: string | null;
  sectionId: string | null;
  attemptId: string | null;
  problemId: string;
  promptSubmissionId: string;
  idempotencyKey: string;
  status: 'QUEUED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  attempts: number;
  maxAttempts: number;
  availableAt: Date;
  payload: { promptText: string };
  result: any;
  errorMessage: string | null;
}

export interface CreatePromptEvaluationJobInput {
  userId: string;
  problemId: string;
  contestId?: string | null;
  sectionId?: string | null;
  attemptId?: string | null;
  promptText: string;
  provider?: string | null;
  model?: string | null;
  configVersion: string;
  modelSettings?: Record<string, unknown> | null;
  requestId?: string | null;
}

function promptIdempotencyKey(input: CreatePromptEvaluationJobInput): string {
  const request = input.requestId?.trim();
  if (request) {
    return `prompt-request:${crypto.createHash('sha256').update(`${input.userId}:${request}`).digest('hex')}`;
  }
  return `prompt-final:${crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        input.userId,
        input.contestId || null,
        input.sectionId || null,
        input.attemptId || null,
        input.problemId,
        input.configVersion,
        input.promptText.trim(),
      ]),
    )
    .digest('hex')}`;
}

export class AssessmentEvaluationJobService {
  async enqueuePrompt(input: CreatePromptEvaluationJobInput): Promise<{ job: any; submission: any; created: boolean }> {
    const idempotencyKey = promptIdempotencyKey(input);
    return db.transaction(async (trx) => {
      const { rows: existingJobs } = await trx.raw(
        `SELECT j.*, ps.status AS "submissionStatus", ps.score AS "submissionScore", ps."testResults" AS "submissionResults"
         FROM assessment_evaluation_jobs j
         LEFT JOIN prompt_submissions ps ON ps.id = j."promptSubmissionId"
         WHERE j."idempotencyKey" = ? FOR UPDATE OF j`,
        [idempotencyKey],
      );
      if (existingJobs.length > 0) {
        const existing = existingJobs[0];
        return {
          created: false,
          job: existing,
          submission: {
            id: existing.promptSubmissionId,
            status: existing.submissionStatus,
            score: Number(existing.submissionScore || 0),
            testResults: existing.submissionResults,
          },
        };
      }

      const { rows: submissions } = await trx.raw(
        `INSERT INTO prompt_submissions
           ("userId", "problemId", "contestId", "sectionId", "attemptId", "promptText", status, score,
            "passedCount", "totalCount", "testResults", "modelUsed", provider, model, "configVersion",
            "modelSettings", "requestId", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, 'QUEUED', 0, 0, 0, NULL, ?, ?, ?, ?, ?::jsonb, ?, NOW(), NOW())
         RETURNING *`,
        [
          input.userId,
          input.problemId,
          input.contestId ?? null,
          input.sectionId ?? null,
          input.attemptId ?? null,
          input.promptText.trim(),
          input.model ?? null,
          input.provider ?? null,
          input.model ?? null,
          input.configVersion,
          JSON.stringify(input.modelSettings ?? {}),
          input.requestId?.trim() || null,
        ],
      );
      const submission = submissions[0];

      const { rows: jobs } = await trx.raw(
        `INSERT INTO assessment_evaluation_jobs
           (kind, "userId", "contestId", "sectionId", "attemptId", "problemId", "promptSubmissionId",
            "idempotencyKey", status, attempts, "maxAttempts", "availableAt", payload, "createdAt", "updatedAt")
         VALUES ('PROMPT_FINAL', ?, ?, ?, ?, ?, ?, ?, 'QUEUED', 0, ?, NOW(), ?::jsonb, NOW(), NOW())
         RETURNING *`,
        [
          input.userId,
          input.contestId ?? null,
          input.sectionId ?? null,
          input.attemptId ?? null,
          input.problemId,
          submission.id,
          idempotencyKey,
          env.promptJobMaxAttempts,
          JSON.stringify({ promptText: input.promptText.trim() }),
        ],
      );
      const job = jobs[0];
      await trx.raw(`UPDATE prompt_submissions SET "evaluationJobId" = ?, "updatedAt" = NOW() WHERE id = ?`, [job.id, submission.id]);
      return { created: true, job, submission };
    });
  }

  /** Claims one job atomically; multiple API/worker replicas are safe. */
  async claimNext(workerId: string): Promise<PromptEvaluationJob | null> {
    await db.raw(
      `UPDATE assessment_evaluation_jobs
       SET status = CASE WHEN attempts < "maxAttempts" THEN 'QUEUED' ELSE 'FAILED' END,
           "lockedAt" = NULL, "lockedBy" = NULL, "availableAt" = NOW(),
           "errorMessage" = CASE WHEN attempts < "maxAttempts" THEN "errorMessage"
                                  ELSE COALESCE("errorMessage", 'Worker lease expired after the maximum attempts') END,
           "updatedAt" = NOW()
       WHERE status = 'PROCESSING' AND "lockedAt" < NOW() - (?::int * INTERVAL '1 millisecond')`,
      [env.promptAdmissionLeaseMs],
    );
    // A worker can die after claiming its final attempt. Reconcile that
    // terminal job with its submission so clients never see PROCESSING forever.
    await db.raw(
      `UPDATE prompt_submissions ps
       SET status = 'FAILED',
           "errorMessage" = COALESCE(ps."errorMessage", 'Prompt evaluation worker lease expired'),
           "updatedAt" = NOW()
       FROM assessment_evaluation_jobs j
       WHERE j."promptSubmissionId" = ps.id
         AND j.status = 'FAILED'
         AND ps.status = 'PROCESSING'`,
    );
    const { rows } = await db.raw(
      `WITH next_job AS (
         SELECT id FROM assessment_evaluation_jobs
         WHERE status = 'QUEUED' AND "availableAt" <= NOW()
         ORDER BY "createdAt" ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       UPDATE assessment_evaluation_jobs j
       SET status = 'PROCESSING', attempts = j.attempts + 1,
           "lockedAt" = NOW(), "lockedBy" = ?, "updatedAt" = NOW()
       FROM next_job
       WHERE j.id = next_job.id
       RETURNING j.*`,
      [workerId],
    );
    return rows[0] || null;
  }

  /** Extends a worker lease while a long hidden-test run is in progress. */
  async heartbeat(jobId: string, workerId: string): Promise<boolean> {
    const { rows } = await db.raw(
      `UPDATE assessment_evaluation_jobs
       SET "lockedAt" = NOW(), "updatedAt" = NOW()
       WHERE id = ? AND status = 'PROCESSING' AND "lockedBy" = ?
       RETURNING id`,
      [jobId, workerId],
    );
    return rows.length > 0;
  }

  async markSucceeded(jobId: string, result: unknown): Promise<void> {
    await db.raw(
      `UPDATE assessment_evaluation_jobs
       SET status = 'SUCCEEDED', result = ?::jsonb, "lockedAt" = NULL, "lockedBy" = NULL, "updatedAt" = NOW()
       WHERE id = ?`,
      [JSON.stringify(result ?? {}), jobId],
    );
  }

  async markFailed(job: PromptEvaluationJob, error: unknown): Promise<boolean> {
    const message = error instanceof Error ? error.message : String(error);
    const retry = Number(job.attempts) < Number(job.maxAttempts);
    const delaySeconds = Math.min(60, Math.max(1, 2 ** Math.max(0, Number(job.attempts) - 1)));
    await db.raw(
      `UPDATE assessment_evaluation_jobs
       SET status = ?, "availableAt" = CASE WHEN ? THEN NOW() + (?::int * INTERVAL '1 second') ELSE NOW() END,
           "lockedAt" = NULL, "lockedBy" = NULL, "errorMessage" = ?, "updatedAt" = NOW()
       WHERE id = ?`,
      [retry ? 'QUEUED' : 'FAILED', retry, delaySeconds, message.slice(0, 2000), job.id],
    );
    return retry;
  }

  async getForUser(jobId: string, userId: string): Promise<any | null> {
    const { rows } = await db.raw(
      `SELECT j.id, j.kind, j.status, j.attempts, j."maxAttempts", j."availableAt", j.result,
              j."errorMessage", j."createdAt", j."updatedAt", j."promptSubmissionId",
              ps."problemId", ps."contestId", ps."sectionId", ps."attemptId", ps.status AS "submissionStatus",
              ps.score, ps."passedCount", ps."totalCount", ps."testResults", ps."modelUsed", ps.provider, ps.model,
              ps."configVersion", ps."createdAt" AS "submissionCreatedAt", ps."completedAt"
       FROM assessment_evaluation_jobs j
       JOIN prompt_submissions ps ON ps.id = j."promptSubmissionId"
       WHERE j.id::text = ? AND j."userId" = ? LIMIT 1`,
      [jobId, userId],
    );
    return rows[0] || null;
  }
}

export const assessmentEvaluationJobService = new AssessmentEvaluationJobService();
