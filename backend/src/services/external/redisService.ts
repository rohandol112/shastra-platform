import Redis from 'ioredis';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

export interface RunResultStore {
  setRunResult(runId: string, result: any, ttlSeconds?: number): Promise<void>;
  setnxRunResult(runId: string, result: any, ttlSeconds?: number): Promise<boolean>;
  getRunResult(runId: string): Promise<any | null>;
}

type MemoryRunResult = {
  value: any;
  expiresAt: number;
};

/**
 * Single-process result storage for local development. It deliberately is
 * not selected by default in production because it cannot share results
 * across replicas or survive a process restart.
 */
export class InMemoryRunResultStore implements RunResultStore {
  private readonly entries = new Map<string, MemoryRunResult>();

  private read(runId: string): any | null {
    const entry = this.entries.get(runId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(runId);
      return null;
    }
    return entry.value;
  }

  async setRunResult(runId: string, result: any, ttlSeconds = 600): Promise<void> {
    this.entries.set(runId, {
      value: result,
      expiresAt: Date.now() + Math.max(0, ttlSeconds * 1000),
    });
  }

  async setnxRunResult(runId: string, result: any, ttlSeconds = 600): Promise<boolean> {
    if (this.read(runId) !== null) return false;
    await this.setRunResult(runId, result, ttlSeconds);
    return true;
  }

  async getRunResult(runId: string): Promise<any | null> {
    return this.read(runId);
  }
}

class RedisService {
  private client: Redis | null = null;
  private readonly memoryStore = new InMemoryRunResultStore();
  private readonly memoryLocks = new Map<string, number>();

  private useInMemoryStore(): boolean {
    return env.runResultStore === 'memory';
  }

  connect(): void {
    if (this.useInMemoryStore()) return;

    if (!this.client && env.redisUrl) {
      // Coolify injects 'redis://default:password@...', but explicit 'default' username 
      // sometimes causes WRONGPASS in ioredis with Redis 7.2. Strip it out.
      const safeUrl = env.redisUrl.replace('redis://default:', 'redis://:');
      this.client = new Redis(safeUrl);
      
      this.client.on('connect', () => {
        logger.info('🗄️ Connected to Redis');
      });
      
      this.client.on('error', (err) => {
        logger.error({ err: err.message }, 'Redis connection error');
      });
    } else if (!this.client) {
      const port = env.redisPort || 6379;
      const host = env.redisHost || 'localhost';
      
      const opts: any = { host, port };
      if (env.redisPassword) opts.password = env.redisPassword;
      
      this.client = new Redis(opts);
      
      this.client.on('connect', () => {
        logger.info('🗄️ Connected to Redis');
      });
      
      this.client.on('error', (err) => {
        logger.error({ err: err.message }, 'Redis connection error');
      });
    }
  }

  async setRunResult(runId: string, result: any, ttlSeconds: number = 600): Promise<void> {
    if (this.useInMemoryStore()) {
      await this.memoryStore.setRunResult(runId, result, ttlSeconds);
      return;
    }

    if (!this.client) this.connect();
    
    try {
      await this.client?.setex(`run:${runId}`, ttlSeconds, JSON.stringify(result));
    } catch (err) {
      logger.error({ runId, err: err instanceof Error ? err.message : String(err) }, 'Failed to set run result in Redis');
    }
  }

  async setnxRunResult(runId: string, result: any, ttlSeconds: number = 600): Promise<boolean> {
    if (this.useInMemoryStore()) {
      return this.memoryStore.setnxRunResult(runId, result, ttlSeconds);
    }

    if (!this.client) this.connect();
    
    try {
      // setnx returns 1 if key was set, 0 if it already existed
      const set = await this.client?.setnx(`run:${runId}`, JSON.stringify(result));
      if (set === 1) {
        await this.client?.expire(`run:${runId}`, ttlSeconds);
        return true;
      }
      return false;
    } catch (err) {
      logger.error({ runId, err: err instanceof Error ? err.message : String(err) }, 'Failed to setnx run result in Redis');
      throw err; // Throw instead of returning false so callers know it failed
    }
  }

  /** Best-effort mutex. Returns true if the lock was acquired. */
  async acquireLock(key: string, ttlSeconds: number): Promise<boolean> {
    if (this.useInMemoryStore()) {
      const expiresAt = this.memoryLocks.get(key);
      if (expiresAt && expiresAt > Date.now()) return false;
      this.memoryLocks.set(key, Date.now() + Math.max(0, ttlSeconds * 1000));
      return true;
    }

    if (!this.client) this.connect();
    try {
      const res = await this.client?.set(`lock:${key}`, '1', 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    } catch (err) {
      logger.error({ key, err: err instanceof Error ? err.message : String(err) }, 'Failed to acquire lock');
      // Fail open: don't block work just because Redis hiccuped.
      return true;
    }
  }

  async releaseLock(key: string): Promise<void> {
    if (this.useInMemoryStore()) {
      this.memoryLocks.delete(key);
      return;
    }

    if (!this.client) this.connect();
    try {
      await this.client?.del(`lock:${key}`);
    } catch {
      // TTL will clean it up.
    }
  }

  async getRunResult(runId: string): Promise<any | null> {
    if (this.useInMemoryStore()) {
      return this.memoryStore.getRunResult(runId);
    }

    if (!this.client) this.connect();
    
    try {
      const data = await this.client?.get(`run:${runId}`);
      if (data) {
        return JSON.parse(data);
      }
      return null;
    } catch (err) {
      logger.error({ runId, err: err instanceof Error ? err.message : String(err) }, 'Failed to get run result from Redis');
      return null;
    }
  }
}

export const redisService = new RedisService();
