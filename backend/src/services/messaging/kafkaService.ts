import { Kafka, Producer, Consumer } from 'kafkajs';
import { logger } from '../../utils/logger';
import { randomUUID } from 'crypto';

// Silence the noisy KafkaJS v2 default-partitioner warning
process.env.KAFKAJS_NO_PARTITIONER_WARNING = process.env.KAFKAJS_NO_PARTITIONER_WARNING || '1';

export const KAFKA_TOPICS = {
  SUBMISSION_CREATED: 'submission_created',
  SUBMISSION_FINISHED: 'submission_finished',
};

class KafkaService {
  private kafka: Kafka;
  private producer: Producer;
  private isConnected = false;

  constructor() {
    this.kafka = new Kafka({
      clientId: 'coding-platform-api',
      brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
      retry: {
        initialRetryTime: 100,
        retries: 8,
      },
    });

    this.producer = this.kafka.producer();
  }

  async connect() {
    if (this.isConnected) return;
    try {
      await this.producer.connect();
      this.isConnected = true;
      logger.info('✓ Kafka producer connected');
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Failed to connect Kafka producer');
      throw error;
    }
  }

  async disconnect() {
    if (!this.isConnected) return;
    try {
      await this.producer.disconnect();
      this.isConnected = false;
      logger.info('✓ Kafka producer disconnected');
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Failed to disconnect Kafka producer');
    }
  }

  async publishSubmissionCreated(event: any) {
    await this.ensureConnected();
    try {
      await this.producer.send({
        topic: KAFKA_TOPICS.SUBMISSION_CREATED,
        messages: [{
          key: event.submissionId || randomUUID(),
          value: JSON.stringify(event),
          timestamp: Date.now().toString(),
        }],
      });
      logger.info(`✓ Published submission_created: ${event.submissionId}`);
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Failed to publish submission_created event');
      throw error;
    }
  }

  async publishSubmissionFinished(event: any) {
    await this.ensureConnected();
    try {
      await this.producer.send({
        topic: KAFKA_TOPICS.SUBMISSION_FINISHED,
        messages: [{
          key: event.submissionId || randomUUID(),
          value: JSON.stringify(event),
          timestamp: Date.now().toString(),
        }],
      });
      logger.info(`✓ Published submission_finished: ${event.submissionId}`);
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Failed to publish submission_finished event');
      throw error;
    }
  }

  private async ensureConnected() {
    if (!this.isConnected) {
      await this.connect();
    }
  }
  
  createConsumer(groupId: string): Consumer {
    return this.kafka.consumer({ groupId });
  }
}

export const kafkaService = new KafkaService();
