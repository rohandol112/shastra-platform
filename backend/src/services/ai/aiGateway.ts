import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import {
  getAIProvider,
  getAIProviderChain,
  type AIProvider,
  type AIMessage,
  type AIChatOptions,
  type AIChatChunk,
  type AIExecutionResult,
  AIProviderRequestError,
} from './aiProvider';

interface QueueTask {
  id: string;
  userId: string;
  queuedAt: number;
  signal?: AbortSignal;
  resolve: (provider: AIProvider) => void;
  reject: (reason?: unknown) => void;
  settled: boolean;
}

/**
 * Fail over only when retrying another provider has a reasonable chance of
 * helping. Invalid requests, auth failures, malformed responses, and other
 * normal 4xx errors must remain visible to the caller and must not fan out.
 */
export function isTransientAIError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (/cancelled|canceled/i.test(message)) return false;
  if (error instanceof AIProviderRequestError) {
    if (error.status === 429 || (error.status != null && error.status >= 500)) return true;
    if (error.status != null) return false;
  }
  const status = message.match(/\((\d{3})\)/)?.[1];
  if (status) {
    const code = Number(status);
    return code === 429 || code >= 500;
  }
  return /timed? ?out|timeout|network error|connection|socket|econn|fetch failed|temporarily unavailable/i.test(message);
}

function providerErrorSummary(error: unknown): string {
  if (error instanceof AIProviderRequestError && error.status != null) return `${error.name}:${error.status}`;
  if (error instanceof Error && /timed? ?out|timeout/i.test(error.message)) return 'timeout';
  if (error instanceof Error && /network|connection|socket|econn|fetch failed/i.test(error.message)) return 'network';
  return error instanceof Error ? error.name : 'unknown';
}

export class AIGateway {
  private activeConcurrency = 0;
  private readonly maxConcurrency: number;
  private readonly queue: QueueTask[] = [];
  private readonly maxQueueLength = 200;
  private readonly inFlightUsers = new Set<string>();
  private readonly userRequestTimestamps = new Map<string, number[]>();
  private readonly maxRequestsPerMinute = 20;
  private readonly queueDelaySamples: number[] = [];
  private consecutiveFailures = 0;
  private fallbackActive = false;

  constructor(maxConcurrency = env.aiConcurrency) {
    this.maxConcurrency = Math.max(1, maxConcurrency);
    const timer = setInterval(() => {
      const oneMinuteAgo = Date.now() - 60_000;
      for (const [userId, timestamps] of this.userRequestTimestamps.entries()) {
        const filtered = timestamps.filter((t) => t > oneMinuteAgo);
        if (filtered.length === 0) this.userRequestTimestamps.delete(userId);
        else this.userRequestTimestamps.set(userId, filtered);
      }
    }, 30_000);
    timer.unref?.();
  }

  public getStats() {
    const queueDelay = this.queueDelaySamples.length
      ? this.queueDelaySamples.reduce((sum, value) => sum + value, 0) / this.queueDelaySamples.length
      : 0;
    return {
      activeConcurrency: this.activeConcurrency,
      maxConcurrency: this.maxConcurrency,
      queueLength: this.queue.length,
      fallbackActive: this.fallbackActive,
      consecutiveFailures: this.consecutiveFailures,
      activeProvider: getAIProviderChain()[0]?.name || getAIProvider().name,
      averageQueueDelayMs: Math.round(queueDelay),
    };
  }

  private checkUserThrottling(userId: string): void {
    if (this.inFlightUsers.has(userId)) {
      throw new Error('You already have an active AI request in progress. Please wait for it to complete.');
    }
    const now = Date.now();
    const oneMinuteAgo = now - 60_000;
    const timestamps = (this.userRequestTimestamps.get(userId) || []).filter((t) => t > oneMinuteAgo);
    if (timestamps.length >= this.maxRequestsPerMinute) {
      throw new Error('Rate limit exceeded. You may make up to 20 AI requests per minute.');
    }
    timestamps.push(now);
    this.userRequestTimestamps.set(userId, timestamps);
  }

  private handleSuccess(): void {
    this.consecutiveFailures = 0;
  }

  private currentProvider(): AIProvider {
    return getAIProviderChain()[0] || getAIProvider();
  }

  private handleFailure(err: unknown): void {
    this.consecutiveFailures++;
    logger.warn(
      { consecutiveFailures: this.consecutiveFailures, error: providerErrorSummary(err) },
      'AI call failed in gateway',
    );
  }

  private release(userId: string): void {
    this.inFlightUsers.delete(userId);
    this.activeConcurrency = Math.max(0, this.activeConcurrency - 1);
    this.pump();
  }

  private async start(task: QueueTask): Promise<void> {
    if (task.settled) return;
    task.settled = true;
    this.activeConcurrency++;
    this.queueDelaySamples.push(Math.max(0, Date.now() - task.queuedAt));
    if (this.queueDelaySamples.length > 1000) this.queueDelaySamples.shift();
    if (task.signal?.aborted) {
      task.reject(new Error('AI request was cancelled'));
      this.release(task.userId);
      return;
    }
    task.resolve(this.currentProvider());
  }

  private pump(): void {
    while (this.activeConcurrency < this.maxConcurrency && this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) return;
      void this.start(task);
    }
  }

  private acquire(userId: string, signal?: AbortSignal): Promise<{ provider: AIProvider; release: () => void }> {
    this.checkUserThrottling(userId);
    const taskId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return new Promise((resolve, reject) => {
      const task: QueueTask = {
        id: taskId,
        userId,
        queuedAt: Date.now(),
        signal,
        settled: false,
        resolve: (provider) => resolve({ provider, release: () => this.release(userId) }),
        reject,
      };
      this.inFlightUsers.add(userId);

      const abortQueued = () => {
        if (task.settled) return;
        task.settled = true;
        const index = this.queue.indexOf(task);
        if (index >= 0) this.queue.splice(index, 1);
        this.inFlightUsers.delete(userId);
        reject(new Error('AI request was cancelled'));
      };
      signal?.addEventListener('abort', abortQueued, { once: true });

      if (this.activeConcurrency < this.maxConcurrency) {
        void this.start(task);
      } else if (this.queue.length >= this.maxQueueLength) {
        task.settled = true;
        this.inFlightUsers.delete(userId);
        signal?.removeEventListener('abort', abortQueued);
        reject(new Error('The AI service is experiencing very high traffic. Please try again in a moment.'));
      } else {
        this.queue.push(task);
      }
    });
  }

  public async executeTask<T>(
    userId: string,
    action: (provider: AIProvider) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const lease = await this.acquire(userId, signal);
    try {
      const chain = getAIProviderChain();
      let lastError: unknown;
      for (let index = 0; index < chain.length; index++) {
        const provider = chain[index] || lease.provider;
        try {
          const result = await action(provider);
          this.handleSuccess();
          this.fallbackActive = index > 0;
          return result;
        } catch (err) {
          lastError = err;
          this.handleFailure(err);
          if (!isTransientAIError(err) || index >= chain.length - 1) throw err;
          logger.warn(
            { fromProvider: provider.name, toProvider: chain[index + 1]?.name, error: providerErrorSummary(err) },
            'Transient AI provider failure; trying ordered fallback',
          );
        }
      }
      throw lastError || new Error('No AI provider is configured');
    } finally {
      lease.release();
    }
  }

  /** Holds the bounded slot for the lifetime of the async generator. */
  public async *streamChat(
    userId: string,
    messages: AIMessage[],
    options: AIChatOptions = {},
  ): AsyncGenerator<AIChatChunk, void, unknown> {
    const lease = await this.acquire(userId, options.signal);
    try {
      // An assessment session passes its persisted provider pin. Supplying a
      // pin intentionally reduces the chain to one provider, so a transient
      // failure becomes a service error instead of a per-candidate model swap.
      const chain = getAIProviderChain(options.provider);
      let emitted = false;
      for (let index = 0; index < chain.length; index++) {
        const provider = chain[index] || lease.provider;
        try {
          const stream = provider.chatStream(messages, options);
          for await (const chunk of stream) {
            emitted = true;
            yield chunk;
          }
          this.handleSuccess();
          this.fallbackActive = index > 0;
          return;
        } catch (err) {
          this.handleFailure(err);
          if (emitted || !isTransientAIError(err) || index >= chain.length - 1) throw err;
          logger.warn(
            { fromProvider: provider.name, toProvider: chain[index + 1]?.name, error: providerErrorSummary(err) },
            'Transient streaming failure before output; trying ordered fallback',
          );
        }
      }
    } finally {
      // Calling return() on an async generator from the controller's finally
      // closes the provider response body before releasing our slot.
      lease.release();
    }
  }

  public async executePrompt(
    userId: string,
    messages: AIMessage[],
    options: AIChatOptions = {},
  ): Promise<AIExecutionResult> {
    return this.executeTask(userId, (provider) => provider.execute(messages, options), options.signal);
  }
}

export const aiGateway = new AIGateway();
