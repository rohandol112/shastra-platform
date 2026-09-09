import { rabbitmqService } from '../services/messaging/rabbitmqService';
import { redisService } from '../services/external/redisService';
import { judge0Service, truncateOutput } from '../services/external/judge0Service';
import { logger } from '../utils/logger';
import { env } from '../config/env';

export async function startRunWorker(): Promise<void> {
  if (!env.rabbitmqEnabled) {
    logger.warn('RABBITMQ_ENABLED is false — run worker will not start.');
    return;
  }

  await rabbitmqService.consumeRunCodeTasks(async (task) => {
    const { runId, userId, code, language, stdin } = task;
    logger.info({ runId }, 'runWorker: processing code execution task');

    try {
      const { raw, classified } = await judge0Service.runWithLimits({
        code,
        language,
        stdin,
        baseTimeMs: 5000,
        baseMemoryKb: 262_144,
      });

      const result = {
        runId,
        status: classified.status,
        language,
        time: classified.timeMs,
        memory: classified.memoryKb,
        stdout: truncateOutput(raw.stdout),
        stderr: [classified.hint, classified.stderr].filter(Boolean).join('\n') || null,
        compilationError: truncateOutput(raw.compile_output),
      };

      // Write final result to Redis
      await redisService.setRunResult(runId, {
        userId,
        status: 'DONE',
        result,
        createdAt: Date.now() // or preserve original
      }, 600); // 10 min TTL

      logger.info({ runId, status: classified.status }, 'runWorker: task completed');
    } catch (err) {
      logger.error({ runId, err: err instanceof Error ? err.message : String(err) }, 'runWorker: execution failed');
      // On internal failure, we still write DONE to Redis with a failed status
      // so the frontend doesn't hang forever, but only if it's a fatal error.
      // If it's a transient Judge0 error, we might throw to trigger a retry via RabbitMQ.
      
      // Let's throw to trigger the retry logic in rabbitmqService
      throw err;
    }
  });
}
