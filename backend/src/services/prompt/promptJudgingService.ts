import crypto from 'node:crypto';
import db from '../../config/db';
import { env } from '../../config/env';
import contestExamRepository from '../../repositories/contestExamRepository';
import { aiGateway } from '../ai/aiGateway';
import { getAIProviderDescriptor } from '../ai/aiProvider';
import { buildPromptExecutionCacheKey } from '../assessment/assessmentDomain';
import { getEvaluator } from './evaluators';
import {
  assessmentEvaluationJobService,
  type CreatePromptEvaluationJobInput,
  type PromptEvaluationJob,
} from './assessmentEvaluationJobService';
import { promptEvaluationAdmissionService } from './promptEvaluationAdmissionService';
import { logger } from '../../utils/logger';

interface TestCaseRow {
  id: string;
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  points: number;
  orderIndex: number;
  evaluatorType?: string;
  evaluatorConfig?: any;
}

export interface PromptCaseResult {
  index: number;
  testCaseId: string;
  isHidden: boolean;
  input: string | null;
  expectedOutput: string | null;
  actualOutput: string | null;
  passed?: boolean;
  score?: number;
  feedback: string;
  executionTimeMs: number;
}

function isHiddenCase(testCase: TestCaseRow): boolean {
  return testCase.isHidden === true || String(testCase.isHidden).toLowerCase() === 'true';
}

function promptTextHash(promptText: string): string {
  return crypto.createHash('sha256').update(promptText.trim()).digest('hex');
}

function publicCaseResult(index: number, testCase: TestCaseRow, outcome: {
  rawOutput: string;
  passed: boolean;
  score: number;
  feedback: string;
  latencyMs: number;
}, hideData: boolean): PromptCaseResult {
  const hidden = hideData || isHiddenCase(testCase);
  if (hidden) {
    return {
      index,
      testCaseId: testCase.id,
      isHidden: true,
      input: null,
      expectedOutput: null,
      actualOutput: null,
      feedback: 'Hidden test details are intentionally redacted.',
      executionTimeMs: outcome.latencyMs,
    };
  }
  return {
    index,
    testCaseId: testCase.id,
    isHidden: false,
    input: testCase.input,
    expectedOutput: testCase.expectedOutput,
    actualOutput: outcome.rawOutput,
    passed: outcome.passed,
    score: outcome.score,
    feedback: outcome.feedback,
    executionTimeMs: outcome.latencyMs,
  };
}

export class PromptJudgingService {
  async getTestCases(problemId: string, visibleOnly = false): Promise<TestCaseRow[]> {
    const where = visibleOnly ? `AND "isHidden" = false` : '';
    const { rows } = await db.raw(
      `SELECT id, input, "expectedOutput", "isHidden", points, "orderIndex", "evaluatorType", "evaluatorConfig"
       FROM "testCases" WHERE "problemId" = ? ${where} ORDER BY "orderIndex" ASC, id ASC`,
      [problemId],
    );
    return rows as TestCaseRow[];
  }

  /** Executes one case with an isolated, versioned cache key. */
  async executeCase(params: {
    userId: string;
    problemId: string;
    contestId?: string | null;
    attemptId?: string | null;
    promptText: string;
    testCase: TestCaseRow;
  }): Promise<{ rawOutput: string; passed: boolean; score: number; feedback: string; latencyMs: number; modelUsed: string; provider: string }> {
    const { userId, problemId, contestId = null, attemptId = null, promptText, testCase } = params;
    const descriptor = getAIProviderDescriptor();
    const evaluatorType = (testCase.evaluatorType || 'EXACT_MATCH').toUpperCase();
    const cacheKey = buildPromptExecutionCacheKey({
      problemId,
      testCaseId: testCase.id,
      promptText,
      input: testCase.input,
      evaluatorType,
      evaluatorConfig: testCase.evaluatorConfig || null,
      provider: descriptor.provider,
      model: descriptor.model,
      configVersion: env.promptConfigVersion,
      userId,
      contestId,
      attemptId,
    } as any);

    const { rows: cached } = await db.raw(
      `SELECT * FROM prompt_executions
       WHERE "cacheKey" = ? AND "userId" = ? AND "problemId" = ? AND "testCaseId" = ? LIMIT 1`,
      [cacheKey, userId, problemId, testCase.id],
    );
    if (cached.length > 0) {
      const row = cached[0];
      return {
        rawOutput: String(row.rawOutput || '').slice(0, env.promptJobMaxOutputChars),
        passed: Boolean(row.passed),
        score: Number(row.score || 0),
        feedback: row.feedback || '',
        latencyMs: Number(row.executionTimeMs || 0),
        modelUsed: row.model || row.modelUsed || descriptor.model,
        provider: row.provider || descriptor.provider,
      };
    }

    const messages = [
      { role: 'system' as const, content: promptText.trim() },
      { role: 'user' as const, content: testCase.input.trim() },
    ];
    const execResult = await aiGateway.executePrompt(userId, messages, {
      temperature: env.aiEvaluatorTemperature,
      seed: env.aiEvaluatorSeed,
      thinkingEnabled: false,
      maxTokens: Math.min(env.aiMaxOutputTokens, env.promptJobMaxOutputTokens),
      timeoutMs: env.promptJobTimeoutMs,
    });
    if (execResult.content.length > env.promptJobMaxOutputChars) {
      throw new Error('Prompt evaluator output exceeded the configured limit.');
    }
    const evaluator = getEvaluator(evaluatorType, testCase.expectedOutput, testCase.evaluatorConfig);
    const evalResult = evaluator.evaluate(testCase.expectedOutput, execResult.content, testCase.evaluatorConfig);
    const finalScore = Number(testCase.points || 10) * Math.max(0, Math.min(1, evalResult.score));
    const provider = execResult.provider || descriptor.provider;
    const model = execResult.modelUsed || descriptor.model;

    try {
      await db.raw(
        `INSERT INTO prompt_executions
           ("userId", "problemId", "contestId", "attemptId", "promptHash", "promptText", "testCaseId",
            "cacheKey", "rawOutput", passed, score, feedback, "executionTimeMs", "modelUsed", provider, model,
            "configVersion", "evaluatorVersion", "modelSettings", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, NOW())`,
        [
          userId,
          problemId,
          contestId,
          attemptId,
          promptTextHash(promptText),
          promptText.trim(),
          testCase.id,
          cacheKey,
          execResult.content,
          evalResult.passed,
          finalScore,
          evalResult.feedback,
          execResult.latencyMs,
          model,
          provider,
          model,
          env.promptConfigVersion,
          env.promptEvaluatorVersion,
          JSON.stringify({
            temperature: env.aiEvaluatorTemperature,
            seed: env.aiEvaluatorSeed,
            thinkingEnabled: false,
            maxTokens: Math.min(env.aiMaxOutputTokens, env.promptJobMaxOutputTokens),
          }),
        ],
      );
    } catch (err: any) {
      // Another request may have won the unique cache race. Read it back and
      // return the canonical result; unrelated DB errors still surface.
      if (err?.code !== '23505') throw err;
    }

    const { rows: recorded } = await db.raw(
      `SELECT * FROM prompt_executions WHERE "cacheKey" = ? AND "userId" = ? LIMIT 1`,
      [cacheKey, userId],
    );
    const row = recorded[0];
    return {
      rawOutput: row?.rawOutput ?? execResult.content,
      passed: row ? Boolean(row.passed) : evalResult.passed,
      score: row ? Number(row.score || 0) : finalScore,
      feedback: row?.feedback ?? evalResult.feedback,
      latencyMs: row ? Number(row.executionTimeMs || 0) : execResult.latencyMs,
      modelUsed: row?.model || row?.modelUsed || model,
      provider: row?.provider || provider,
    };
  }

  async runVisiblePromptSamples(params: {
    userId: string;
    problemId: string;
    contestId?: string | null;
    attemptId?: string | null;
    promptText: string;
  }): Promise<{ cases: PromptCaseResult[]; passedCount: number; totalCount: number; aggregateStatus: string }> {
    const testCases = await this.getTestCases(params.problemId, true);
    if (testCases.length === 0) throw new Error('This prompt question has no visible test cases configured.');
    if (testCases.length > env.promptJobMaxCases) throw new Error('Prompt evaluation has too many test cases configured.');

    const results: PromptCaseResult[] = [];
    let passedCount = 0;
    const startedAt = Date.now();
    for (let i = 0; i < testCases.length; i++) {
      if (i >= env.promptJobMaxProviderCalls || Date.now() - startedAt > env.promptJobTimeoutMs) {
        throw new Error('Prompt evaluation exceeded its configured execution limit.');
      }
      const testCase = testCases[i];
      const outcome = await this.executeCase({ ...params, testCase });
      if (outcome.passed) passedCount++;
      results.push(publicCaseResult(i + 1, testCase, outcome, false));
    }
    return {
      cases: results,
      passedCount,
      totalCount: testCases.length,
      aggregateStatus: passedCount === testCases.length ? 'ACCEPTED' : passedCount > 0 ? 'PARTIAL' : 'WRONG_ANSWER',
    };
  }

  /** Creates a durable final-evaluation job. It never runs hidden cases inline. */
  async enqueuePromptSubmission(input: CreatePromptEvaluationJobInput): Promise<any> {
    if (input.promptText.trim().length > env.promptMaxLength) {
      throw new Error(`Prompt is too long (maximum ${env.promptMaxLength} characters).`);
    }
    const descriptor = getAIProviderDescriptor();
    return assessmentEvaluationJobService.enqueuePrompt({
      ...input,
      provider: input.provider ?? descriptor.provider,
      model: input.model ?? descriptor.model,
      configVersion: input.configVersion || env.promptConfigVersion,
    });
  }

  /** Processes one claimed durable job. Called by API/worker pollers. */
  async processNextJob(workerId: string): Promise<boolean> {
    const job = await assessmentEvaluationJobService.claimNext(workerId);
    if (!job) return false;
    const heartbeatTimer = setInterval(() => {
      void assessmentEvaluationJobService.heartbeat(job.id, workerId).catch(() => undefined);
      void promptEvaluationAdmissionService.touch(job.id).catch(() => undefined);
    }, Math.max(5_000, Math.floor(env.promptAdmissionLeaseMs / 3)));
    try {
      const result = await this.processJob(job);
      await assessmentEvaluationJobService.markSucceeded(job.id, result);
    } catch (err) {
      logger.error({ error: err instanceof Error ? err.name : 'unknown', jobId: job.id }, 'Prompt evaluation job failed');
      await db.raw(
        `UPDATE prompt_submissions SET status = CASE WHEN ? THEN 'QUEUED' ELSE 'FAILED' END,
                "errorMessage" = ?, "updatedAt" = NOW() WHERE id = ?`,
        [Number(job.attempts) < Number(job.maxAttempts), err instanceof Error ? err.message.slice(0, 2000) : String(err).slice(0, 2000), job.promptSubmissionId],
      );
      await assessmentEvaluationJobService.markFailed(job, err);
    } finally {
      clearInterval(heartbeatTimer);
      await promptEvaluationAdmissionService.release(job.id).catch(() => undefined);
    }
    return true;
  }

  private async processJob(job: PromptEvaluationJob): Promise<any> {
    const promptText = String((job.payload as any)?.promptText || '').trim();
    if (!promptText) throw new Error('Queued prompt payload is empty');
    await db.raw(
      `UPDATE prompt_submissions SET status = 'PROCESSING', "startedAt" = COALESCE("startedAt", NOW()), "updatedAt" = NOW() WHERE id = ?`,
      [job.promptSubmissionId],
    );

    const testCases = await this.getTestCases(job.problemId, false);
    if (testCases.length === 0) throw new Error('This problem has no test cases configured.');
    if (testCases.length > env.promptJobMaxCases) throw new Error('Prompt evaluation has too many test cases configured.');

    const results: PromptCaseResult[] = [];
    let earnedPoints = 0;
    let totalPoints = 0;
    let passedCount = 0;
    let lastModel = (job as any).model || getAIProviderDescriptor().model;
    let lastProvider = (job as any).provider || getAIProviderDescriptor().provider;
    const startedAt = Date.now();

    for (let i = 0; i < testCases.length; i++) {
      if (i >= env.promptJobMaxProviderCalls || Date.now() - startedAt > env.promptJobTimeoutMs) {
        throw new Error('Prompt evaluation exceeded its configured execution limit.');
      }
      const testCase = testCases[i];
      const outcome = await this.executeCase({
        userId: job.userId,
        problemId: job.problemId,
        contestId: job.contestId,
        attemptId: job.attemptId,
        promptText,
        testCase,
      });
      totalPoints += Number(testCase.points || 10);
      earnedPoints += outcome.score;
      if (outcome.passed) passedCount++;
      lastModel = outcome.modelUsed;
      lastProvider = outcome.provider;
      results.push(publicCaseResult(i + 1, testCase, outcome, isHiddenCase(testCase)));
    }

    const score = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    const status = passedCount === testCases.length ? 'ACCEPTED' : passedCount > 0 ? 'PARTIAL' : 'WRONG_ANSWER';
    await db.raw(
      `UPDATE prompt_submissions
       SET status = ?, score = ?, "passedCount" = ?, "totalCount" = ?, "testResults" = ?::jsonb,
           "modelUsed" = ?, provider = ?, model = ?, "completedAt" = NOW(), "updatedAt" = NOW(), "errorMessage" = NULL
       WHERE id = ?`,
      [status, score, passedCount, testCases.length, JSON.stringify(results), lastModel, lastProvider, lastModel, job.promptSubmissionId],
    );
    if (job.contestId && job.sectionId) {
      await this.syncSectionPromptScore(job.contestId, job.sectionId, job.userId, job.attemptId);
      // The job may finish after the candidate has already closed the section;
      // refresh the persisted participation buckets so the eventual prompt
      // score is reflected in the leaderboard without another candidate action.
      await contestExamRepository.syncParticipationScore(job.contestId, job.userId);
    }

    return { submissionId: job.promptSubmissionId, status, score, passedCount, totalCount: testCases.length, cases: results };
  }

  async getEvaluationStatus(jobId: string, userId: string): Promise<any | null> {
    return assessmentEvaluationJobService.getForUser(jobId, userId);
  }

  /** Recomputes the best score for the exact attempt/section, never another contest. */
  async syncSectionPromptScore(contestId: string, sectionId: string, userId: string, attemptId?: string | null): Promise<void> {
    try {
      const { rows } = await db.raw(
        `SELECT COALESCE(SUM(best_score), 0) AS "bestScore"
         FROM (
           SELECT MAX((ps.score / 100.0) * (COALESCE(cp.points, 100) + COALESCE(cp."bonusPoints", 0))) AS best_score
           FROM prompt_submissions ps
           JOIN "contestProblems" cp
             ON cp."contestId" = ps."contestId"
            AND cp."sectionId" = ps."sectionId"
            AND cp."problemId" = ps."problemId"
           WHERE ps."contestId" = ? AND ps."sectionId" = ? AND ps."userId" = ?
             AND ps.status IN ('ACCEPTED', 'PARTIAL', 'WRONG_ANSWER')
             AND ps."attemptId" IS NOT DISTINCT FROM CAST(? AS uuid)
           GROUP BY ps."problemId"
         ) scores`,
        [contestId, sectionId, userId, attemptId ?? null],
      );
      const bestScore = Number(rows[0]?.bestScore || 0);
      const whereAttempt = attemptId ? `AND id = ?` : `AND "contestId" = ? AND "sectionId" = ? AND "userId" = ?`;
      const bindings = attemptId ? [bestScore, attemptId] : [bestScore, contestId, sectionId, userId];
      await db.raw(
        `UPDATE contest_section_attempts SET score = ?, "updatedAt" = NOW() WHERE ${whereAttempt}`,
        bindings,
      );
    } catch (err: any) {
      logger.warn({ err: err.message, contestId, sectionId, userId }, 'syncSectionPromptScore failed');
    }
  }
}

export const promptJudgingService = new PromptJudgingService();

export async function startPromptEvaluationWorker(): Promise<() => void> {
  let stopped = false;
  const workerId = `prompt-worker:${process.pid}:${crypto.randomUUID()}`;
  const poll = async () => {
    while (!stopped) {
      try {
        const didWork = await promptJudgingService.processNextJob(workerId);
        if (!didWork) await new Promise((resolve) => setTimeout(resolve, env.assessmentWorkerPollMs));
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Prompt evaluation worker poll failed');
        await new Promise((resolve) => setTimeout(resolve, Math.max(1000, env.assessmentWorkerPollMs)));
      }
    }
  };
  void poll();
  return () => {
    stopped = true;
  };
}
