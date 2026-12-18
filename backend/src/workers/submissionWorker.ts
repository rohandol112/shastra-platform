import { env } from '../config/env';
import { logger } from '../utils/logger';
import { kafkaService, KAFKA_TOPICS } from '../services/messaging/kafkaService';
import { judgeSubmission } from '../services/judgingService';

// Kafka-driven judge worker. Uses the exact same judging logic as the API's
// in-process queue, so verdicts are identical regardless of transport.
export async function startSubmissionWorker(): Promise<void> {
  if (!env.kafkaEnabled) {
    logger.warn(
      'KAFKA_ENABLED is false — the API judges submissions in-process, a separate worker is not needed. Exiting.'
    );
    return;
  }

  const consumer = kafkaService.createConsumer('judge-worker-group');

  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_TOPICS.SUBMISSION_CREATED, fromBeginning: false });

  logger.info('👷 Submission worker listening for events');

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      let event: { submissionId?: string };
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        logger.warn('worker: skipping malformed message');
        return;
      }
      if (!event.submissionId) return;

      logger.info({ submissionId: event.submissionId }, 'worker: judging submission');
      await judgeSubmission(event.submissionId); // never throws
    },
  });
}
