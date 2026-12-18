import type { Context } from 'hono';
import { env } from '../config/env';
import { promptJudgingService } from '../services/prompt/promptJudgingService';
import { AssessmentAccessError, assessmentAccessService } from '../services/assessment/assessmentAccessService';
import { logger } from '../utils/logger';
import db from '../config/db';
import {
  PromptAdmissionError,
  promptEvaluationAdmissionService,
} from '../services/prompt/promptEvaluationAdmissionService';
import { isCopiedProblemStatement } from '../services/prompt/promptInputPolicy';

function accessFailure(c: Context, err: unknown) {
  if (err instanceof AssessmentAccessError) {
    return c.json({ success: false, error: err.message, message: err.message, code: err.code }, err.status as any);
  }
  throw err;
}

function admissionFailure(c: Context, err: PromptAdmissionError) {
  if (err.retryAfter > 0) c.header('Retry-After', String(err.retryAfter));
  return c.json(
    {
      success: false,
      error: err.message,
      message: err.message,
      code: err.code,
      data: { retryAfter: err.retryAfter },
    },
    429,
  );
}

function publicPromptError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/prompt is too long|no visible test cases|no test cases configured/i.test(message)) return message;
  return 'Prompt evaluation could not be completed. Please try again.';
}

function loggableError(error: unknown) {
  const value = error as any;
  return {
    name: value?.name || 'unknown',
    message: value?.message || String(error || ''),
    code: value?.code,
    detail: value?.detail,
    constraint: value?.constraint,
    table: value?.table,
    column: value?.column,
    stack: value?.stack,
  };
}

function copiedStatementFailure(c: Context) {
  const message = 'Write a task-specific prompt instead of pasting the question statement.';
  return c.json({ success: false, error: message, message, code: 'PROMPT_COPIES_PROBLEM' }, 422);
}

function publicCaseResults(value: unknown): any[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((raw: any, index) => {
    const hidden = raw?.isHidden === true || raw?.hidden === true;
    if (hidden) {
      return {
        index: Number(raw?.index || index + 1),
        testCaseId: raw?.testCaseId,
        isHidden: true,
        hidden: true,
        status: 'HIDDEN',
        feedback: 'Hidden test details are intentionally redacted.',
      };
    }
    return {
      index: Number(raw?.index || index + 1),
      testCaseId: raw?.testCaseId,
      isHidden: false,
      status: raw?.status || (raw?.passed ? 'PASSED' : 'FAILED'),
      passed: Boolean(raw?.passed),
      score: Number(raw?.score || 0),
      input: typeof raw?.input === 'string' ? raw.input : null,
      expectedOutput: typeof raw?.expectedOutput === 'string' ? raw.expectedOutput : null,
      actualOutput: typeof raw?.actualOutput === 'string' ? raw.actualOutput : typeof raw?.output === 'string' ? raw.output : null,
      feedback: typeof raw?.feedback === 'string' ? raw.feedback : '',
      executionTimeMs: Number(raw?.executionTimeMs || raw?.timeMs || 0),
    };
  });
}

async function resolvePromptAccess(c: Context, body: any, requireAttempt: boolean) {
  const user = c.get('user');
  return assessmentAccessService.resolve({
    userId: user.id,
    userRole: user.role,
    contestId: body.contestId || null,
    sectionId: body.sectionId || null,
    attemptId: body.attemptId || null,
    problemId: body.problemId,
    requiredProblemType: 'PROMPT_ENGINEERING',
    requireActive: Boolean(body.contestId || body.sectionId || body.attemptId),
    requireAttempt,
    allowPractice: false,
  });
}

export async function portalTestPrompt(c: Context) {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { problemId, promptText } = body;
  if (!problemId || !promptText || typeof promptText !== 'string' || !promptText.trim()) {
    return c.json({ success: false, error: 'problemId and promptText are required', code: 'INVALID_INPUT' }, 400);
  }
  if (promptText.trim().length > env.promptMaxLength) {
    return c.json({ success: false, error: `Prompt is too long (maximum ${env.promptMaxLength} characters)`, code: 'INVALID_INPUT' }, 400);
  }

  let access;
  try {
    access = await resolvePromptAccess(c, body, Boolean(body.contestId || body.sectionId || body.attemptId));
  } catch (err) {
    return accessFailure(c, err);
  }
  const contestId = access.contest?.id ?? null;
  const attemptId = access.attempt?.id ?? null;
  if (isCopiedProblemStatement(promptText, access.problem!.statement)) return copiedStatementFailure(c);
  let admission;
  try {
    admission = await promptEvaluationAdmissionService.reserve({
      userId: user.id,
      problemId: access.problem!.id,
      contestId,
      sectionId: access.section?.id ?? null,
      attemptId,
      kind: 'VISIBLE_TEST',
    });
  } catch (err) {
    if (err instanceof PromptAdmissionError) return admissionFailure(c, err);
    throw err;
  }

  try {
    const outcome = await promptJudgingService.runVisiblePromptSamples({
      userId: user.id,
      problemId: access.problem!.id,
      contestId,
      attemptId,
      promptText,
    });
    return c.json({
      success: true,
      data: { problemId: access.problem!.id, runsRemaining: admission.runsRemaining, ...outcome },
    });
  } catch (err: any) {
    logger.error({ error: err?.name || 'unknown', userId: user.id, problemId: access.problem!.id }, 'Test prompt execution failed');
    return c.json({ success: false, error: publicPromptError(err), code: 'EXECUTION_FAILED' }, 500);
  } finally {
    await promptEvaluationAdmissionService.release(admission.token).catch(() => undefined);
  }
}

export async function portalSubmitPrompt(c: Context) {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { problemId, promptText } = body;
  if (!problemId || !promptText || typeof promptText !== 'string' || !promptText.trim()) {
    return c.json({ success: false, error: 'problemId and promptText are required', code: 'INVALID_INPUT' }, 400);
  }
  if (promptText.trim().length > env.promptMaxLength) {
    return c.json({ success: false, error: `Prompt is too long (maximum ${env.promptMaxLength} characters)`, code: 'INVALID_INPUT' }, 400);
  }

  let access;
  try {
    access = await resolvePromptAccess(c, body, Boolean(body.contestId || body.sectionId || body.attemptId));
  } catch (err) {
    return accessFailure(c, err);
  }
  if (isCopiedProblemStatement(promptText, access.problem!.statement)) return copiedStatementFailure(c);

  let admission;
  try {
    admission = await promptEvaluationAdmissionService.reserve({
      userId: user.id,
      problemId: access.problem!.id,
      contestId: access.contest?.id ?? null,
      sectionId: access.section?.id ?? null,
      attemptId: access.attempt?.id ?? null,
      kind: 'FINAL_SUBMISSION',
    });
  } catch (err) {
    if (err instanceof PromptAdmissionError) return admissionFailure(c, err);
    throw err;
  }

  try {
    const queued = await promptJudgingService.enqueuePromptSubmission({
      userId: user.id,
      problemId: access.problem!.id,
      contestId: access.contest?.id ?? null,
      sectionId: access.section?.id ?? null,
      attemptId: access.attempt?.id ?? null,
      promptText,
      requestId: typeof body.requestId === 'string' ? body.requestId : null,
      configVersion: env.promptConfigVersion,
      modelSettings: {
        temperature: env.aiEvaluatorTemperature,
        seed: env.aiEvaluatorSeed,
        maxTokens: Math.min(env.aiMaxOutputTokens, env.promptJobMaxOutputTokens),
      },
    });
    if (queued.created) await promptEvaluationAdmissionService.linkJob(admission.token, queued.job.id);
    else await promptEvaluationAdmissionService.release(admission.token);
    return c.json(
      {
        success: true,
        message: queued.created ? 'Prompt queued for hidden-test evaluation' : 'Prompt submission already queued',
        data: {
          jobId: queued.job.id,
          submissionId: queued.submission.id || queued.job.promptSubmissionId,
          status: queued.job.status,
          submissionStatus: queued.submission.status,
        },
      },
      202,
    );
  } catch (err: any) {
    await promptEvaluationAdmissionService.release(admission.token).catch(() => undefined);
    logger.error({ error: loggableError(err), userId: user.id, problemId: access.problem!.id }, 'Prompt judging enqueue failed');
    return c.json({ success: false, error: publicPromptError(err), code: 'JUDGING_FAILED' }, 500);
  }
}

export async function portalGetPromptEvaluation(c: Context) {
  const user = c.get('user');
  const job = await promptJudgingService.getEvaluationStatus(c.req.param('jobId') || '', user.id);
  if (!job) return c.json({ success: false, error: 'Evaluation not found', code: 'NOT_FOUND' }, 404);
  try {
    // Ownership is enforced by the job query, but the shared assessment
    // boundary also verifies that this job still points at the candidate's
    // contest/section/problem. Use a non-active read so a completed result
    // remains viewable after the assessment closes.
    await assessmentAccessService.resolve({
      userId: user.id,
      userRole: user.role,
      contestId: job.contestId,
      sectionId: job.sectionId,
      attemptId: job.attemptId,
      problemId: job.problemId,
      requiredProblemType: 'PROMPT_ENGINEERING',
      requireActive: false,
      requireAttempt: Boolean(job.attemptId),
      allowPractice: false,
    });
  } catch (err) {
    return accessFailure(c, err);
  }
  return c.json({
    success: true,
    data: {
      jobId: job.id,
      submissionId: job.promptSubmissionId,
      status: job.status === 'SUCCEEDED' ? job.submissionStatus : job.status,
      jobStatus: job.status,
      score: job.score == null ? null : Number(job.score),
      passedCount: job.passedCount == null ? null : Number(job.passedCount),
      totalCount: job.totalCount == null ? null : Number(job.totalCount),
      cases: publicCaseResults(job.testResults),
      error: job.errorMessage ? publicPromptError(new Error(job.errorMessage)) : null,
      provider: job.provider || null,
      model: job.model || job.modelUsed || null,
      configVersion: job.configVersion,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
    },
  });
}

export async function portalListPromptSubmissions(c: Context) {
  const user = c.get('user');
  const problemId = c.req.query('problemId');
  const contestId = c.req.query('contestId') || null;
  if (!problemId) return c.json({ success: false, error: 'problemId query parameter is required', code: 'INVALID_INPUT' }, 400);

  let access;
  try {
    access = await assessmentAccessService.resolve({
      userId: user.id,
      userRole: user.role,
      contestId,
      problemId,
      requiredProblemType: 'PROMPT_ENGINEERING',
      requireActive: false,
      allowPractice: false,
    });
  } catch (err) {
    return accessFailure(c, err);
  }
  const bindings: any[] = [user.id, access.problem!.id];
  let query = `SELECT ps.id, ps."problemId", ps."contestId", ps."sectionId", ps."attemptId", ps.status, ps.score,
                      ps."passedCount", ps."totalCount", ps."modelUsed", ps.provider, ps.model, ps."configVersion", ps."createdAt", ps."completedAt",
                      j.id AS "jobId", j.status AS "jobStatus", j."errorMessage"
               FROM prompt_submissions ps
               LEFT JOIN assessment_evaluation_jobs j ON j.id = ps."evaluationJobId"
               WHERE ps."userId" = ? AND ps."problemId" = ?`;
  if (contestId) {
    query += ` AND ps."contestId" = ?`;
    bindings.push(access.contest?.id ?? contestId);
  }
  query += ` ORDER BY ps."createdAt" DESC LIMIT 20`;
  const { rows } = await db.raw(query, bindings);
  return c.json({
    success: true,
    data: rows.map((row: any) => ({
      ...row,
      errorMessage: row.errorMessage ? publicPromptError(new Error(row.errorMessage)) : null,
    })),
  });
}
