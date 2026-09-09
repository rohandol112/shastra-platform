import amqp, { ChannelModel, Channel, ConsumeMessage } from 'amqplib';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

const QUEUE_NAME = 'code_execution_queue';
const DLX_NAME = 'dlx';
const DLQ_NAME = 'code_execution_dlq';
const MAX_RETRY_COUNT = 3;

// Contest submissions get their own durable queue rather than sharing the run
// queue. A submission that is lost is a student's graded answer disappearing,
// so it must survive an API restart; a lost "run" is a button the student can
// press again. Separate queues also let the two carry different prefetch.
const SUBMISSION_QUEUE = 'submission_judge_queue';
const SUBMISSION_DLQ = 'submission_judge_dlq';

class RabbitMQService {
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private submissionChannel: Channel | null = null;

  async connect(): Promise<void> {
    try {
      const conn = await amqp.connect(env.rabbitmqUrl);
      this.connection = conn;
      const ch = await conn.createChannel();
      this.channel = ch;
      
      // Setup Dead Letter Exchange and Queue
      await ch.assertExchange(DLX_NAME, 'direct', { durable: true });
      await ch.assertQueue(DLQ_NAME, { durable: true });
      await ch.bindQueue(DLQ_NAME, DLX_NAME, QUEUE_NAME);

      // Ensure the main queue exists and routes to DLX on rejection
      await ch.assertQueue(QUEUE_NAME, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': DLX_NAME,
          'x-dead-letter-routing-key': QUEUE_NAME
        }
      });
      
      await ch.prefetch(5);
      
      logger.info('🐇 Connected to RabbitMQ (with DLQ configured)');
      
      conn.on('error', (err: Error) => {
        logger.error({ err: err.message }, 'RabbitMQ connection error');
      });
      
      conn.on('close', () => {
        logger.warn('RabbitMQ connection closed');
        this.connection = null;
        this.channel = null;
      });
      
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Failed to connect to RabbitMQ');
      throw err;
    }
  }

  async publishRunCodeTask(task: any, retryCount = 0): Promise<void> {
    if (!this.channel) {
      await this.connect();
    }
    
    if (this.channel) {
      this.channel.sendToQueue(QUEUE_NAME, Buffer.from(JSON.stringify(task)), {
        persistent: true,
        headers: { 'x-retry-count': retryCount }
      });
    } else {
      throw new Error('RabbitMQ channel is not available');
    }
  }

  /**
   * Dedicated channel for submission judging, with its own prefetch so a deep
   * submission backlog cannot starve interactive "run" traffic.
   */
  private async submissionCh(prefetch: number): Promise<Channel> {
    if (this.submissionChannel) return this.submissionChannel;
    if (!this.connection) await this.connect();
    if (!this.connection) throw new Error('RabbitMQ connection is not available');

    const ch = await this.connection.createChannel();
    await ch.assertQueue(SUBMISSION_DLQ, { durable: true });
    await ch.bindQueue(SUBMISSION_DLQ, DLX_NAME, SUBMISSION_QUEUE);
    await ch.assertQueue(SUBMISSION_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': DLX_NAME,
        'x-dead-letter-routing-key': SUBMISSION_QUEUE,
      },
    });
    await ch.prefetch(prefetch);

    ch.on('close', () => {
      this.submissionChannel = null;
    });

    this.submissionChannel = ch;
    return ch;
  }

  /** Queues a submission for judging. `persistent` so a broker restart keeps it. */
  async publishSubmissionTask(submissionId: string, retryCount = 0): Promise<void> {
    const ch = await this.submissionCh(1);
    ch.sendToQueue(SUBMISSION_QUEUE, Buffer.from(JSON.stringify({ submissionId })), {
      persistent: true,
      headers: { 'x-retry-count': retryCount },
    });
  }

  /**
   * Consumes submissions. Delivery is at-least-once, which is safe because
   * judgeSubmission claims the row with `WHERE status = 'QUEUED'` — a duplicate
   * delivery finds nothing to claim and returns without re-judging.
   */
  async consumeSubmissionTasks(
    handler: (submissionId: string, canRetry: boolean) => Promise<void>,
    prefetch: number
  ): Promise<void> {
    const ch = await this.submissionCh(prefetch);
    logger.info({ queue: SUBMISSION_QUEUE, prefetch }, '👷 Consuming submission judging queue');

    await ch.consume(
      SUBMISSION_QUEUE,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const { submissionId } = JSON.parse(msg.content.toString());
          const retryCount = Number(msg.properties.headers?.['x-retry-count']) || 0;
          await handler(submissionId, retryCount < MAX_RETRY_COUNT);
          ch.ack(msg);
        } catch (err) {
          logger.error(
            { err: err instanceof Error ? err.message : String(err) },
            'submission judging task failed'
          );
          const retryCount = (Number(msg.properties.headers?.['x-retry-count']) || 0) + 1;
          if (retryCount <= MAX_RETRY_COUNT) {
            try {
              const { submissionId } = JSON.parse(msg.content.toString());
              await this.publishSubmissionTask(submissionId, retryCount);
              ch.ack(msg);
            } catch {
              ch.nack(msg, false, true);
            }
          } else {
            // Straight to the DLQ so a poison submission cannot spin forever.
            ch.reject(msg, false);
          }
        }
      },
      { noAck: false }
    );
  }

  /** True when a broker connection is usable, so callers can fall back quietly. */
  isReady(): boolean {
    return this.connection !== null;
  }

  async consumeRunCodeTasks(handler: (task: any) => Promise<void>): Promise<void> {
    if (!this.channel) {
      await this.connect();
    }
    
    if (this.channel) {
      logger.info(`👷 Worker consuming from RabbitMQ queue: ${QUEUE_NAME}`);
      this.channel.consume(QUEUE_NAME, async (msg: ConsumeMessage | null) => {
        if (msg) {
          try {
            const task = JSON.parse(msg.content.toString());
            await handler(task);
            this.channel?.ack(msg);
          } catch (err) {
            logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Error processing RabbitMQ message');
            
            const retryCount = (msg.properties.headers?.['x-retry-count'] || 0) + 1;
            if (retryCount <= MAX_RETRY_COUNT) {
              logger.warn({ retryCount }, 'Retrying task...');
              try {
                const task = JSON.parse(msg.content.toString());
                await this.publishRunCodeTask(task, retryCount);
                this.channel?.ack(msg); // Ack original so it doesn't requeue natively
              } catch (republishErr) {
                // If republish fails, nack and requeue natively
                this.channel?.nack(msg, false, true);
              }
            } else {
              logger.error('Max retries exceeded, routing to DLQ');
              // Reject without requeue routes it to DLX automatically
              this.channel?.reject(msg, false);
            }
          }
        }
      }, { noAck: false });
    }
  }
}

export const rabbitmqService = new RabbitMQService();
