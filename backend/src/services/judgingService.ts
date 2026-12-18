import db from '../config/db';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import {
  judge0Service,
  computeLimits,
  buildRunPayload,
  classifyResult,
  truncateOutput,
} from './external/judge0Service';
import { redisService } from './cache/redisService';
import { kafkaService } from './messaging/kafkaService';
import { rabbitmqService } from './messaging/rabbitmqService';
import { webSocketService } from './websocket/webSocketService';
import contestExamRepository from '../repositories/contestExamRepository';

interface TestCaseRow {
  id: string;
  input: string;
  expectedOutput: string;
  points: number;
}

interface TestCaseResult {
  testCaseId: string;
  status: string;
  time: number; // ms
  memory: number; // KB
  points: number;
}

const VERDICT_PRIORITY = ['COMPILE_ERROR', 'RUNTIME_ERROR', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'WRONG_ANSWER', 'FAILED'];

function normalizeOutput(value: string | null): string {
  return (value ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

/**
 * Judge one submission end-to-end: fetch problem + test cases, run each test
 * case through Judge0, aggregate the verdict, persist everything, update the
 * contest scoreboard, and notify listeners. RabbitMQ workers may release a
 * transient failure for retry; in-process judging keeps its terminal outcome.
 */
export async function judgeSubmission(
  submissionId: string,
  { retryOnFailure = false }: { retryOnFailure?: boolean } = {}
): Promise<void> {
  try {
    const { rows: submissions } = await db.raw(`SELECT * FROM submissions WHERE id = ?`, [submissionId]);
    if (submissions.length === 0) {
      logger.warn({ submissionId }, 'judge: submission vanished before judging');
      return;
    }
    const submission = submissions[0];

    const { rowCount: claimed } = await db.raw(
      `UPDATE submissions SET status = 'RUNNING', "judgeStartedAt" = NOW()
       WHERE id = ? AND status = 'QUEUED'`,
      [submissionId]
    );
    if (claimed === 0) {
      logger.info({ submissionId }, 'judge: submission already claimed or terminal');
      return;
    }
    await redisService.updateSubmissionStatus(submissionId, 'RUNNING');

    const { rows: problems } = await db.raw(
      `SELECT id, "timeLimit", "memoryLimit" FROM problems WHERE id = ?`,
      [submission.problemId]
    );
    if (problems.length === 0) {
      await finalize(submissionId, submission, { status: 'FAILED', stderr: 'Problem no longer exists' });
      return;
    }
    const problem = problems[0];

    const { rows: testCases } = (await db.raw(
      `SELECT id, input, "expectedOutput", points FROM "testCases" WHERE "problemId" = ? ORDER BY "orderIndex" ASC`,
      [submission.problemId]
    )) as { rows: TestCaseRow[] };

    if (testCases.length === 0) {
      await finalize(submissionId, submission, {
        status: 'FAILED',
        stderr: 'No test cases configured for this problem yet',
      });
      return;
    }

    const languageId = judge0Service.getLanguageId(submission.language);
    if (!languageId) {
      await finalize(submissionId, submission, { status: 'FAILED', stderr: `Unsupported language: ${submission.language}` });
      return;
    }

    // Effective limits: problem config × language multiplier, clamped to
    // what the Judge0 server accepts. Every limit (cpu, wall, memory, output
    // size) is set explicitly per run.
    const limits = computeLimits(
      submission.language,
      problem.timeLimit ?? 1000,
      problem.memoryLimit ?? 262_144
    );

    const results: TestCaseResult[] = [];
    let firstFailure: { status: string; stderr: string | null; compileOutput: string | null; stdout: string | null } | null = null;

    // Run test cases with limited parallelism so one submission can't hog
    // every Judge0 worker.
    const queue = [...testCases];
    const workers = Array.from({ length: Math.min(env.judgeConcurrency, queue.length) }, async () => {
      while (queue.length > 0) {
        // Stop early on compile errors — every remaining case would fail identically.
        if (firstFailure?.status === 'COMPILE_ERROR') return;
        const tc = queue.shift();
        if (!tc) return;

        const run = await judge0Service.executeAndWait(
          buildRunPayload({ code: submission.code, languageId, stdin: tc.input, limits })
        );

        // classifyResult repairs Judge0's blind spots: memory kills reported
        // as Runtime Error / TLE become MEMORY_LIMIT_EXCEEDED, kills during
        // cpu_extra_time become TIME_LIMIT_EXCEEDED.
        const classified = classifyResult(run, limits);
        let status = classified.status;

        // Judge0 without expected_output returns ACCEPTED whenever the program
        // ran — compare outputs ourselves so trailing whitespace never flips a verdict.
        if (status === 'ACCEPTED' && normalizeOutput(run.stdout) !== normalizeOutput(tc.expectedOutput)) {
          status = 'WRONG_ANSWER';
        }

        results.push({
          testCaseId: tc.id,
          status,
          time: classified.timeMs,
          memory: classified.memoryKb,
          points: status === 'ACCEPTED' ? tc.points : 0,
        });

        if (status !== 'ACCEPTED' && !firstFailure) {
          const stderrParts = [classified.hint, classified.stderr].filter(Boolean);
          firstFailure = {
            status,
            stderr: stderrParts.length > 0 ? stderrParts.join('\n') : null,
            compileOutput: truncateOutput(run.compile_output),
            stdout: truncateOutput(run.stdout),
          };
        }
      }
    });
    await Promise.all(workers);

    const passed = results.filter((r) => r.status === 'ACCEPTED').length;
    const totalPoints = testCases.reduce((acc, tc) => acc + tc.points, 0);
    const earnedPoints = results.reduce((acc, r) => acc + r.points, 0);
    const score = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;

    let verdict: string;
    if (passed === results.length && results.length === testCases.length) {
      verdict = 'ACCEPTED';
    } else if (firstFailure) {
      const failure = firstFailure as { status: string };
      // PARTIAL when some cases passed and the failure is a wrong answer;
      // hard failures (CE/RE/TLE) keep their own verdict.
      verdict =
        passed > 0 && failure.status === 'WRONG_ANSWER'
          ? 'PARTIAL'
          : VERDICT_PRIORITY.find((v) => v === failure.status) ?? failure.status;
    } else {
      verdict = 'FAILED';
    }

    const maxTime = results.reduce((acc, r) => Math.max(acc, r.time), 0);
    const maxMemory = results.reduce((acc, r) => Math.max(acc, r.memory), 0);
    const failure = firstFailure as { stderr: string | null; compileOutput: string | null } | null;

    await finalize(submissionId, submission, {
      status: verdict,
      time: maxTime,
      memory: maxMemory,
      score,
      stdout: null,
      stderr: failure?.stderr ?? null,
      compileOutput: failure?.compileOutput ?? null,
      testCaseResults: JSON.stringify(results),
    });

    logger.info({ submissionId, verdict, passed, total: testCases.length, score }, 'judge: verdict stored');
  } catch (err) {
    logger.error(
      { submissionId, err: err instanceof Error ? { message: err.message, stack: err.stack } : String(err) },
      'judge: judging failed'
    );
    if (retryOnFailure) {
      try {
        // RabbitMQ can only retry a submission after its claim is released.
        await db.raw(
          `UPDATE submissions SET status = 'QUEUED', "judgeStartedAt" = NULL
           WHERE id = ? AND status = 'RUNNING'`,
          [submissionId]
        );
        await redisService.updateSubmissionStatus(submissionId, 'QUEUED').catch(() => {});
      } catch {
        // Recovery expires the RUNNING lease once the database is reachable.
      }
      throw err;
    } else {
      try {
        await db.raw(
          `UPDATE submissions
           SET status = 'FAILED', "judgedAt" = NOW(), "judgeStartedAt" = NULL, stderr = ?
           WHERE id = ? AND status IN ('QUEUED', 'RUNNING')`,
          ['Judging failed — the execution service may be unavailable. Please try again.', submissionId]
        );
      } catch {
        // DB is down too; nothing more we can do for this submission.
      }
    }
  }
}

async function finalize(
  submissionId: string,
  submission: { userId: string; contestId: string | null; problemId: string },
  fields: Record<string, unknown>
): Promise<void> {
  const data = { ...fields, judgedAt: new Date(), judgeStartedAt: null };
  const keys = Object.keys(data);
  const setClause = keys.map((k) => `"${k}" = ?`).join(', ');
  const { rowCount } = await db.raw(
    `UPDATE submissions SET ${setClause} WHERE id = ? AND status = 'RUNNING'`,
    [...Object.values(data), submissionId]
  );
  if (rowCount === 0) return;

  await redisService.updateSubmissionStatus(submissionId, String(fields.status ?? 'FAILED'));

  // Contest scoreboard: recompute this user's score from distinct solved
  // problems after every terminal verdict. Rejudging an old accepted
  // submission can turn it into a wrong answer, so updating only on ACCEPTED
  // would leave stale points on the leaderboard.
  if (submission.contestId) {
    try {
      await updateContestScore(submission.contestId, submission.userId);
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, 'judge: contest score update failed');
    }
  }

  // Best-effort realtime notifications — never block or fail the verdict.
  webSocketService.pushToUser(submission.userId, 'submission_update', {
    type: 'FINISHED',
    data: { submissionId, status: fields.status, score: fields.score ?? null },
  });
  if (env.kafkaEnabled) {
    kafkaService
      .publishSubmissionFinished({ submissionId, userId: submission.userId, status: fields.status })
      .catch((err) => logger.warn({ err: err.message }, 'judge: kafka publish failed'));
  }
}

async function updateContestScore(contestId: string, userId: string): Promise<void> {
  // The unified rollup keeps legacy score/mcqScore buckets coherent while
  // excluding AI/prompt submissions from the standard coding bucket.
  await contestExamRepository.syncParticipationScore(contestId, userId);
}

export async function refreshContestScore(contestId: string, userId: string): Promise<void> {
  await updateContestScore(contestId, userId);
}

// ---------------------------------------------------------------------------
// In-process submission queue. The API judges submissions itself (no Kafka
// needed). The pending list holds only submission IDs (cheap — the code/test
// cases are fetched from the DB when a job runs), so a 2000-submission spike
// costs ~KBs of memory here. How many actually hit Judge0 at once is bounded
// by the global gate in judge0Service, so this concurrency can be generous.
// ---------------------------------------------------------------------------

const pending: string[] = [];
let activeJobs = 0;
const MAX_CONCURRENT_JUDGING = Math.max(2, env.judge0MaxInflight);

/**
 * Hands a submission to the durable queue, falling back to the in-process one.
 *
 * The in-process queue is a plain array in this container's memory: a restart,
 * redeploy or OOM loses every submission still in it, and those rows sit at
 * QUEUED forever with nobody to judge them. Mid-exam that is a student's graded
 * answer silently vanishing, so the broker is the primary path and the array is
 * only the fallback for when the broker is unreachable.
 */
export function enqueueJudging(submissionId: string): void {
  if (!env.rabbitmqEnabled) {
    enqueueInProcess(submissionId);
    return;
  }

  rabbitmqService.publishSubmissionTask(submissionId).catch((err) => {
    // Never drop the submission because the broker is down — judge it here.
    logger.warn(
      { submissionId, err: err instanceof Error ? err.message : String(err) },
      'judge: broker publish failed, judging in-process instead'
    );
    enqueueInProcess(submissionId);
  });
}

/** Judge in this process. Used by the worker consumer and as broker fallback. */
export function enqueueInProcess(submissionId: string): void {
  // Shed rather than grow without bound: the cap exists so a flood cannot turn
  // into unbounded memory. Anything shed stays QUEUED and is picked up by
  // recoverStrandedSubmissions.
  if (pending.length >= env.submitMaxPending) {
    logger.error(
      { submissionId, pending: pending.length },
      'judge: in-process queue full, leaving submission QUEUED for recovery'
    );
    return;
  }
  pending.push(submissionId);
  drainQueue();
}

/**
 * Re-dispatches submissions left QUEUED by a crash, a redeploy, or a shed.
 *
 * `olderThanSeconds` avoids racing a submission that was enqueued moments ago
 * and is simply waiting its turn.
 */
export async function recoverStrandedSubmissions(
  olderThanSeconds = 120,
  staleRunningSeconds = 15 * 60
): Promise<number> {
  try {
    // A hard-killed worker cannot release its claim, so expire only old leases.
    await db.raw(
      `UPDATE submissions SET status = 'QUEUED', "judgeStartedAt" = NULL
       WHERE status = 'RUNNING'
         AND "judgeStartedAt" < NOW() - (? * interval '1 second')`,
      [staleRunningSeconds]
    );

    const { rows } = await db.raw(
      `SELECT id FROM submissions
       WHERE status = 'QUEUED' AND "createdAt" < NOW() - (? * interval '1 second')
       ORDER BY "createdAt" ASC
       LIMIT 5000`,
      [olderThanSeconds]
    );
    if (rows.length === 0) return 0;

    logger.warn({ count: rows.length }, 'judge: re-queueing stranded submissions');
    for (const row of rows) enqueueJudging(row.id);
    return rows.length;
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      'judge: failed to recover stranded submissions'
    );
    return 0;
  }
}

function drainQueue(): void {
  while (activeJobs < MAX_CONCURRENT_JUDGING && pending.length > 0) {
    const id = pending.shift()!;
    activeJobs += 1;
    judgeSubmission(id)
      .catch(() => {}) // judgeSubmission already handles its own errors
      .finally(() => {
        activeJobs -= 1;
        drainQueue();
      });
  }
}
