// env must load before anything else reads process.env
import './config/env';
import { env } from './config/env';
import { logger } from './utils/logger';
import { startSubmissionWorker } from './workers/submissionWorker';
import { rabbitmqService } from './services/messaging/rabbitmqService';
import { judgeSubmission, recoverStrandedSubmissions } from './services/judgingService';
import { startPromptEvaluationWorker } from './services/prompt/promptJudgingService';

process.on('unhandledRejection', (reason) => {
  logger.error(
    { err: reason instanceof Error ? { message: reason.message, stack: reason.stack } : String(reason) },
    'worker: unhandled promise rejection'
  );
});
process.on('uncaughtException', (err) => {
  logger.error({ err: { message: err.message, stack: err.stack } }, 'worker: uncaught exception');
});

// Keep the Node event loop alive. IMPORTANT: an unresolved Promise does NOT
// keep Node running — an idle event loop exits (code 0) even with pending
// promises. We need a real handle, so a (non-unref'd) heartbeat timer holds the
// process open. Without this the worker exits immediately and Coolify's
// `restart: unless-stopped` restart-loops it.
const heartbeat = setInterval(() => {
  logger.debug('worker: idle heartbeat');
}, 60_000);

async function main(): Promise<void> {
  if (env.assessmentWorkerEnabled) {
    void startPromptEvaluationWorker().catch((err: Error) =>
      logger.warn({ err: err.message }, 'worker: prompt evaluation consumer failed to start'),
    );
  }

  // Submissions are consumed from RabbitMQ so judging is spread across worker
  // replicas and survives an API restart. Each replica takes `prefetch` at a
  // time; keep replicas x prefetch roughly at JUDGE0_MAX_INFLIGHT so the
  // workers cannot collectively overrun Judge0.
  if (env.rabbitmqEnabled) {
    // Retry forever with backoff instead of idling. The broker being briefly
    // unreachable at boot (a RabbitMQ restart, or the API coming up first) must
    // not leave this replica permanently useless — that silently halves judging
    // capacity with no error after the first log line.
    void (async () => {
      let delayMs = 2_000;
      for (;;) {
        try {
          await rabbitmqService.consumeSubmissionTasks(
            (submissionId, canRetry) => judgeSubmission(submissionId, { retryOnFailure: canRetry }),
            env.judgeWorkerPrefetch
          );
          logger.info({ prefetch: env.judgeWorkerPrefetch }, '👷 Submission worker consuming from RabbitMQ');
          return;
        } catch (err) {
          logger.error(
            { err: err instanceof Error ? err.message : String(err), retryInMs: delayMs },
            'worker: submission consumer failed to start; retrying'
          );
          await new Promise((r) => setTimeout(r, delayMs));
          delayMs = Math.min(delayMs * 2, 60_000);
        }
      }
    })();

    // Runs regardless of broker state: submissions left QUEUED by a crash, a
    // redeploy, or a shed are re-dispatched here, so nothing can sit unjudged
    // forever even while the consumer is still reconnecting.
    await recoverStrandedSubmissions(60);
    setInterval(() => {
      void recoverStrandedSubmissions(120);
    }, 120_000);
  }

  if (env.kafkaEnabled) {
    try {
      await startSubmissionWorker();
      logger.info('👷 Kafka submission worker running.');
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'worker: kafka consumer failed to start; idling'
      );
    }
  }

  if (!env.rabbitmqEnabled && !env.kafkaEnabled) {
    logger.warn(
      'Nothing to consume: both RabbitMQ and Kafka are disabled, so the API judges in-process. ' +
        'Idling to avoid a restart loop.'
    );
  }
  // The heartbeat timer keeps us alive from here on.
  void heartbeat;
}

void main();
