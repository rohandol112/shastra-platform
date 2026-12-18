import Redis from 'ioredis';
import { logger } from '../../utils/logger';

export const REDIS_KEYS = {
  SUBMISSION_RESULT: 'sub_res:',
  SUBMISSION_STATUS: 'sub_status:',
};

class RedisService {
  private client: Redis | null = null;

  getClient(): Redis {
    if (!this.client) {
      const options = {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        retryStrategy: (times: number) => Math.min(times * 50, 2000),
      };

      this.client = process.env.REDIS_URL
        ? new Redis(process.env.REDIS_URL, options)
        : new Redis({
            host: process.env.REDIS_HOST || 'localhost',
            port: parseInt(process.env.REDIS_PORT || '6379', 10),
            password: process.env.REDIS_PASSWORD || undefined,
            ...options,
          });

      this.client.on('connect', () => logger.info('✓ Redis connected'));
      this.client.on('error', (err: any) => logger.error('Redis error:', err.message));
    }
    return this.client;
  }

  async cacheSubmissionResult(submissionId: string, result: any, ttl = 3600) {
    try {
      const key = REDIS_KEYS.SUBMISSION_RESULT + submissionId;
      await this.getClient().setex(key, ttl, JSON.stringify(result));
    } catch (error: any) {
      logger.error('Failed to cache submission result:', error.message);
    }
  }

  async getCachedSubmissionResult(submissionId: string) {
    try {
      const key = REDIS_KEYS.SUBMISSION_RESULT + submissionId;
      const cached = await this.getClient().get(key);
      return cached ? JSON.parse(cached) : null;
    } catch (error: any) {
      logger.error('Failed to get cached submission result:', error.message);
      return null;
    }
  }

  async updateSubmissionStatus(submissionId: string, status: string, ttl = 300) {
    try {
      const key = REDIS_KEYS.SUBMISSION_STATUS + submissionId;
      await this.getClient().setex(key, ttl, status);
    } catch (error: any) {
      logger.error('Failed to update submission status:', error.message);
    }
  }

  async getSubmissionStatus(submissionId: string) {
    try {
      const key = REDIS_KEYS.SUBMISSION_STATUS + submissionId;
      return await this.getClient().get(key);
    } catch (error: any) {
      logger.error('Failed to get submission status:', error.message);
      return null;
    }
  }
}

export const redisService = new RedisService();
