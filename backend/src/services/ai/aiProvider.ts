import { env } from '../../config/env';
import { logger } from '../../utils/logger';

export type AITransport = 'openai_compatible' | 'gemini';

export class AIProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIProviderConfigurationError';
  }
}

/** Provider failures retain status for server-side failover classification. */
export class AIProviderRequestError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'AIProviderRequestError';
  }
}

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIChatOptions {
  /** Assessment sessions pass their persisted provider pin here. */
  provider?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  seed?: number;
  signal?: AbortSignal;
  thinkingEnabled?: boolean;
  reasoningEffort?: string;
  geminiThinkingBudget?: number;
}

export interface AIChatChunk {
  delta: string;
  finishReason: string | null;
  provider?: string;
  modelUsed?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface AIExecutionResult {
  content: string;
  provider?: string;
  modelUsed: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

export interface AIProviderProfile {
  name: string;
  transport: AITransport;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Qwen-compatible endpoints accept chat_template_kwargs for thinking. */
  thinkingFormat?: 'qwen' | 'none';
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  readonly transport: AITransport;
  chatStream(messages: AIMessage[], options?: AIChatOptions): AsyncGenerator<AIChatChunk, void, unknown>;
  execute(messages: AIMessage[], options?: AIChatOptions): Promise<AIExecutionResult>;
  countTokens(text: string): number;
}

/** Fast token count estimator when the model endpoint omits usage telemetry. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const words = text.trim().split(/\s+/).length;
  return Math.max(1, Math.round(text.length / 3.8 + words * 0.2));
}

/** Parses data-only Server-Sent Events from OpenAI-compatible/Gemini streams. */
async function* parseSSEStream(response: Response): AsyncGenerator<string, void, unknown> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const read = await reader.read();
      if (read.done) break;
      buffer += decoder.decode(read.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (trimmed.startsWith('data:')) {
          const data = trimmed.slice(5).trim();
          if (data === '[DONE]') return;
          if (data) yield data;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function normalizeTransport(value: unknown): AITransport {
  const normalized = String(value || 'openai_compatible').trim().toLowerCase().replace(/[-\s]/g, '_');
  if (normalized === 'gemini' || normalized === 'google_gemini') return 'gemini';
  if (normalized === 'openai_compatible' || normalized === 'openai' || normalized === 'openai_api') {
    return 'openai_compatible';
  }
  throw new AIProviderConfigurationError(
    `Unsupported AI transport "${String(value)}". Use "openai_compatible" or "gemini".`,
  );
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function valueOf(values: Record<string, string | undefined>, key: string): string {
  return String(values[key] || '').trim();
}

function profileFromValues(
  values: Record<string, string | undefined>,
  prefix: string,
  defaults: { name: string; transport: string; baseUrl: string; apiKey: string; model: string },
): AIProviderProfile {
  const name = valueOf(values, prefix + '_PROVIDER') || defaults.name;
  const transport = normalizeTransport(valueOf(values, prefix + '_TRANSPORT') || defaults.transport);
  const baseUrl = normalizeBaseUrl(valueOf(values, prefix + '_BASE_URL') || defaults.baseUrl);
  const apiKey = valueOf(values, prefix + '_API_KEY') || defaults.apiKey;
  const model = valueOf(values, prefix + '_MODEL') || defaults.model;
  const explicitThinkingFormat = valueOf(values, prefix + '_THINKING_FORMAT').toLowerCase();

  return {
    name: name.toLowerCase(),
    transport,
    baseUrl,
    apiKey,
    model,
    thinkingFormat:
      explicitThinkingFormat === 'none'
        ? 'none'
        : explicitThinkingFormat === 'qwen' || name.toLowerCase().includes('qwen')
          ? 'qwen'
          : 'none',
  };
}

/**
 * Reads the generic provider profile environment contract.
 *
 * AI_PRIMARY_* is preferred. QWEN_* and DEEPSEEK_* remain supported as aliases
 * so existing deployments can migrate without changing behavior.
 */
export function parseProviderProfiles(values: Record<string, string | undefined> = process.env): AIProviderProfile[] {
  const primaryName = valueOf(values, 'AI_PRIMARY_PROVIDER') || valueOf(values, 'AI_PROVIDER') || 'qwen';
  const normalizedPrimaryName = primaryName.toLowerCase();
  const primaryDefaults = {
    name: primaryName,
    transport:
      valueOf(values, 'AI_TRANSPORT') ||
      (normalizedPrimaryName === 'gemini' ? 'gemini' : 'openai_compatible'),
    baseUrl:
      valueOf(values, 'AI_BASE_URL') ||
      (normalizedPrimaryName === 'qwen' ? valueOf(values, 'QWEN_API_URL') : '') ||
      (normalizedPrimaryName === 'deepseek' ? valueOf(values, 'DEEPSEEK_API_URL') : '') ||
      (normalizedPrimaryName === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta'
        : 'http://localhost:8000/v1'),
    apiKey:
      valueOf(values, 'AI_API_KEY') ||
      (normalizedPrimaryName === 'qwen' ? valueOf(values, 'QWEN_API_KEY') : '') ||
      (normalizedPrimaryName === 'deepseek' ? valueOf(values, 'DEEPSEEK_API_KEY') : ''),
    model:
      valueOf(values, 'AI_MODEL_NAME') ||
      (normalizedPrimaryName === 'qwen' ? valueOf(values, 'QWEN_MODEL_NAME') : '') ||
      (normalizedPrimaryName === 'deepseek' ? valueOf(values, 'DEEPSEEK_MODEL_NAME') : '') ||
      (normalizedPrimaryName === 'mock'
        ? 'mock-model-v1'
        : normalizedPrimaryName === 'gemini'
          ? 'gemini-2.5-flash'
          : 'qwen-30b'),
  };

  const profiles = [profileFromValues(values, 'AI_PRIMARY', primaryDefaults)];
  for (let index = 1; index <= 3; index++) {
    const prefix = 'AI_FALLBACK_' + index;
    const hasProfile = [
      prefix + '_PROVIDER',
      prefix + '_TRANSPORT',
      prefix + '_BASE_URL',
      prefix + '_API_KEY',
      prefix + '_MODEL',
    ].some((key) => valueOf(values, key));
    if (!hasProfile) continue;

    const fallbackName = valueOf(values, prefix + '_PROVIDER') || 'fallback-' + index;
    const normalizedFallbackName = fallbackName.toLowerCase();
    profiles.push(
      profileFromValues(values, prefix, {
        name: fallbackName,
        transport: valueOf(values, prefix + '_TRANSPORT') || (normalizedFallbackName === 'gemini' ? 'gemini' : 'openai_compatible'),
        baseUrl:
          valueOf(values, prefix + '_BASE_URL') ||
          (normalizedFallbackName === 'deepseek' ? valueOf(values, 'DEEPSEEK_API_URL') : '') ||
          (normalizedFallbackName === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : ''),
        apiKey: valueOf(values, prefix + '_API_KEY') || (normalizedFallbackName === 'deepseek' ? valueOf(values, 'DEEPSEEK_API_KEY') : ''),
        model: valueOf(values, prefix + '_MODEL') ||
          (normalizedFallbackName === 'deepseek' ? valueOf(values, 'DEEPSEEK_MODEL_NAME') : '') ||
          (normalizedFallbackName === 'gemini' ? 'gemini-2.5-flash' : fallbackName),
      }),
    );
  }

  // Preserve the previous emergency DeepSeek behavior if no generic fallback
  // slot is configured and a legacy DeepSeek key is present.
  const deepseekKey = valueOf(values, 'DEEPSEEK_API_KEY');
  if (profiles.length === 1 && normalizedPrimaryName !== 'deepseek' && deepseekKey) {
    profiles.push({
      name: 'deepseek',
      transport: 'openai_compatible',
      baseUrl: normalizeBaseUrl(valueOf(values, 'DEEPSEEK_API_URL') || 'https://api.deepseek.com/v1'),
      apiKey: deepseekKey,
      model: valueOf(values, 'DEEPSEEK_MODEL_NAME') || 'deepseek-chat',
      thinkingFormat: 'none',
    });
  }

  return profiles.slice(0, 4);
}

function usageFromOpenAI(usage: any, messages: AIMessage[], content: string) {
  if (!usage) {
    const promptTokens = estimateTokens(messages.map((message) => message.content).join(' '));
    const completionTokens = estimateTokens(content);
    return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens };
  }
  return {
    promptTokens: usage.prompt_tokens ?? usage.promptTokens ?? 0,
    completionTokens: usage.completion_tokens ?? usage.completionTokens ?? 0,
    totalTokens: usage.total_tokens ?? usage.totalTokens ?? 0,
  };
}

function thinkingOptions(options: AIChatOptions): { enabled: boolean; effort: string } {
  return {
    // Generic AI callers retain the global setting. Assessment chat always
    // passes thinkingEnabled: false explicitly at its release boundary.
    enabled: options.thinkingEnabled ?? env.aiThinkingEnabled,
    effort: options.reasoningEffort || env.aiReasoningEffort,
  };
}

export class OpenAICompatibleProvider implements AIProvider {
  readonly name: string;
  readonly model: string;
  readonly transport: AITransport = 'openai_compatible';

  constructor(protected readonly profile: AIProviderProfile) {
    this.name = profile.name;
    this.model = profile.model;
  }

  countTokens(text: string): number {
    return estimateTokens(text);
  }

  private buildPayload(messages: AIMessage[], options: AIChatOptions, stream: boolean): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      model: options.model || this.model,
      messages,
      temperature: options.temperature ?? env.aiAssistantTemperature,
      max_tokens: options.maxTokens ?? env.aiMaxOutputTokens,
      stream,
    };
    if (options.seed != null) payload.seed = options.seed;
    if (stream && env.aiStreamIncludeUsage) payload.stream_options = { include_usage: true };

    const thinking = thinkingOptions(options);
    if (thinking.enabled && (this.profile.thinkingFormat === 'qwen' || this.name.includes('qwen'))) {
      payload.chat_template_kwargs = {
        enable_thinking: true,
        ...(thinking.effort ? { reasoning_effort: thinking.effort } : {}),
      };
    }
    return payload;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.profile.apiKey) headers.Authorization = 'Bearer ' + this.profile.apiKey;
    return headers;
  }

  async *chatStream(messages: AIMessage[], options: AIChatOptions = {}): AsyncGenerator<AIChatChunk, void, unknown> {
    const model = options.model || this.model;
    const timeoutMs = options.timeoutMs || env.aiRequestTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const forwardAbort = () => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    if (options.signal?.aborted) controller.abort();

    let response: Response;
    try {
      response = await fetch(this.profile.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildPayload(messages, options, true)),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      if (err.name === 'AbortError') {
        throw new AIProviderRequestError(options.signal?.aborted ? this.name + ' request was cancelled' : this.name + ' request timed out after ' + timeoutMs + 'ms', 504);
      }
      throw new AIProviderRequestError(this.name + ' network error: ' + err.message);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      throw new AIProviderRequestError(this.name + ' API error (' + response.status + '): ' + (errText || response.statusText), response.status);
    }

    let accumulatedContent = '';
    try {
      for await (const dataStr of parseSSEStream(response)) {
        try {
          const parsed = JSON.parse(dataStr);
          const choice = parsed.choices?.[0];
          const delta = choice?.delta?.content || '';
          accumulatedContent += delta;
          yield {
            delta,
            finishReason: choice?.finish_reason || null,
            usage: parsed.usage ? usageFromOpenAI(parsed.usage, messages, accumulatedContent) : undefined,
            provider: this.name,
            modelUsed: model,
          };
        } catch {
          // Ignore provider keepalive/non-JSON SSE lines.
        }
      }
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }

  async execute(messages: AIMessage[], options: AIChatOptions = {}): Promise<AIExecutionResult> {
    const startTime = Date.now();
    const model = options.model || this.model;
    const timeoutMs = options.timeoutMs || env.aiRequestTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const forwardAbort = () => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    if (options.signal?.aborted) controller.abort();

    let response: Response;
    try {
      response = await fetch(this.profile.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildPayload(messages, options, false)),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      if (err.name === 'AbortError') {
        throw new AIProviderRequestError(options.signal?.aborted ? this.name + ' request was cancelled' : this.name + ' request timed out after ' + timeoutMs + 'ms', 504);
      }
      throw new AIProviderRequestError(this.name + ' network error: ' + err.message);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      throw new AIProviderRequestError(this.name + ' API error (' + response.status + '): ' + (errText || response.statusText), response.status);
    }

    try {
      const json: any = await response.json();
      const content = json.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new AIProviderConfigurationError(this.name + ' returned an invalid chat completion response');
      }
      return {
        content,
        provider: this.name,
        modelUsed: model,
        usage: usageFromOpenAI(json.usage, messages, content),
        latencyMs: Date.now() - startTime,
      };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }
}

function geminiText(value: any): string {
  return (value?.candidates?.[0]?.content?.parts || [])
    .filter((part: any) => typeof part?.text === 'string' && !part.thought)
    .map((part: any) => part.text)
    .join('');
}

function usageFromGemini(value: any, messages: AIMessage[], content: string) {
  if (value) {
    return {
      promptTokens: Number(value.promptTokenCount || 0),
      completionTokens: Number(value.candidatesTokenCount || 0),
      totalTokens: Number(value.totalTokenCount || 0),
    };
  }
  return usageFromOpenAI(null, messages, content);
}

export class GeminiProvider implements AIProvider {
  readonly name: string;
  readonly model: string;
  readonly transport: AITransport = 'gemini';

  constructor(protected readonly profile: AIProviderProfile) {
    this.name = profile.name;
    this.model = profile.model;
  }

  countTokens(text: string): number {
    return estimateTokens(text);
  }

  private buildPayload(messages: AIMessage[], options: AIChatOptions): Record<string, unknown> {
    const systemMessages = messages.filter((message) => message.role === 'system');
    const contents = messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      }));
    const generationConfig: Record<string, unknown> = {
      temperature: options.temperature ?? env.aiAssistantTemperature,
      maxOutputTokens: options.maxTokens ?? env.aiMaxOutputTokens,
    };
    const thinking = thinkingOptions(options);
    const thinkingBudget = options.geminiThinkingBudget ?? env.aiGeminiThinkingBudget;
    if (thinking.enabled && thinkingBudget > 0) {
      generationConfig.thinkingConfig = { thinkingBudget };
    }

    return {
      ...(systemMessages.length > 0
        ? { systemInstruction: { parts: systemMessages.map((message) => ({ text: message.content })) } }
        : {}),
      contents,
      generationConfig,
    };
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.profile.apiKey) headers['x-goog-api-key'] = this.profile.apiKey;
    return headers;
  }

  private endpoint(model: string, streaming: boolean): string {
    return this.profile.baseUrl + '/models/' + encodeURIComponent(model) + ':' +
      (streaming ? 'streamGenerateContent?alt=sse' : 'generateContent');
  }

  async *chatStream(messages: AIMessage[], options: AIChatOptions = {}): AsyncGenerator<AIChatChunk, void, unknown> {
    const model = options.model || this.model;
    const timeoutMs = options.timeoutMs || env.aiRequestTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const forwardAbort = () => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    if (options.signal?.aborted) controller.abort();

    let response: Response;
    try {
      response = await fetch(this.endpoint(model, true), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildPayload(messages, options)),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      if (err.name === 'AbortError') {
        throw new AIProviderRequestError(options.signal?.aborted ? this.name + ' request was cancelled' : this.name + ' request timed out after ' + timeoutMs + 'ms', 504);
      }
      throw new AIProviderRequestError(this.name + ' network error: ' + err.message);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      throw new AIProviderRequestError(this.name + ' API error (' + response.status + '): ' + (errText || response.statusText), response.status);
    }

    let accumulatedContent = '';
    try {
      for await (const dataStr of parseSSEStream(response)) {
        try {
          const parsed = JSON.parse(dataStr);
          const delta = geminiText(parsed);
          accumulatedContent += delta;
          yield {
            delta,
            finishReason: parsed.candidates?.[0]?.finishReason || null,
            provider: this.name,
            modelUsed: model,
            usage: parsed.usageMetadata ? usageFromGemini(parsed.usageMetadata, messages, accumulatedContent) : undefined,
          };
        } catch {
          // Ignore provider keepalive/non-JSON SSE lines.
        }
      }
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }

  async execute(messages: AIMessage[], options: AIChatOptions = {}): Promise<AIExecutionResult> {
    const startTime = Date.now();
    const model = options.model || this.model;
    const timeoutMs = options.timeoutMs || env.aiRequestTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const forwardAbort = () => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    if (options.signal?.aborted) controller.abort();

    let response: Response;
    try {
      response = await fetch(this.endpoint(model, false), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildPayload(messages, options)),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      if (err.name === 'AbortError') {
        throw new AIProviderRequestError(options.signal?.aborted ? this.name + ' request was cancelled' : this.name + ' request timed out after ' + timeoutMs + 'ms', 504);
      }
      throw new AIProviderRequestError(this.name + ' network error: ' + err.message);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
      throw new AIProviderRequestError(this.name + ' API error (' + response.status + '): ' + (errText || response.statusText), response.status);
    }

    try {
      const json: any = await response.json();
      const content = geminiText(json);
      if (!content && !json?.candidates?.length) {
        throw new AIProviderConfigurationError(this.name + ' returned an invalid chat completion response');
      }
      return {
        content,
        provider: this.name,
        modelUsed: model,
        usage: usageFromGemini(json.usageMetadata, messages, content),
        latencyMs: Date.now() - startTime,
      };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }
}

/** In-memory Mock Provider for offline tests and application load testing. */
export class MockAIProvider implements AIProvider {
  readonly name = 'mock';
  readonly model = 'mock-model-v1';
  readonly transport: AITransport = 'openai_compatible';

  countTokens(text: string): number {
    return estimateTokens(text);
  }

  async *chatStream(messages: AIMessage[]): AsyncGenerator<AIChatChunk, void, unknown> {
    const lastUserMsg = messages[messages.length - 1]?.content || '';
    const canned = '[Mock Assistant]: I can help with this question. Regarding \"' +
      lastUserMsg.slice(0, 30) + '...\", here is a hint. Check the edge cases with empty arrays.';
    const words = canned.split(' ');
    for (let i = 0; i < words.length; i++) {
      const isLast = i === words.length - 1;
      yield {
        delta: words[i] + ' ',
        finishReason: isLast ? 'stop' : null,
        provider: this.name,
        modelUsed: this.model,
        usage: isLast
          ? { promptTokens: 25, completionTokens: words.length, totalTokens: 25 + words.length }
          : undefined,
      };
    }
  }

  async execute(messages: AIMessage[]): Promise<AIExecutionResult> {
    const userMsg = messages.find((message) => message.role === 'user')?.content || '';
    return {
      content: userMsg ? '{\"status\": \"ok\", \"echo\": ' + JSON.stringify(userMsg.trim()) + '}' : 'OK',
      provider: this.name,
      modelUsed: this.model,
      usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
      latencyMs: 12,
    };
  }
}

const providerCache = new Map<string, AIProvider>();
let activeOverrideProvider: string | null = null;

function providerForProfile(profile: AIProviderProfile): AIProvider {
  const key = profile.name + ':' + profile.transport + ':' + profile.baseUrl + ':' + profile.model;
  const cached = providerCache.get(key);
  if (cached) return cached;
  const provider = profile.name === 'mock'
    ? new MockAIProvider()
    : profile.transport === 'gemini'
      ? new GeminiProvider(profile)
      : new OpenAICompatibleProvider(profile);
  providerCache.set(key, provider);
  return provider;
}

function profileForName(name: string): AIProviderProfile {
  const normalized = name.toLowerCase();
  const configured = parseProviderProfiles().find((profile) => profile.name === normalized);
  if (configured) return configured;
  if (normalized === 'mock') {
    return { name: 'mock', transport: 'openai_compatible', baseUrl: '', apiKey: '', model: 'mock-model-v1' };
  }
  if (normalized === 'deepseek') {
    return {
      name: 'deepseek',
      transport: 'openai_compatible',
      baseUrl: env.deepseekApiUrl,
      apiKey: env.deepseekApiKey,
      model: env.deepseekModelName,
      thinkingFormat: 'none',
    };
  }
  if (normalized === 'qwen' || normalized === 'gemini') {
    const transport = normalizeTransport(normalized === 'gemini' ? 'gemini' : env.aiTransport);
    return {
      name: normalized,
      transport,
      baseUrl: normalized === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : env.qwenApiUrl,
      apiKey: normalized === 'gemini' ? '' : env.qwenApiKey,
      model: normalized === 'gemini' ? 'gemini-2.5-flash' : env.qwenModelName,
      thinkingFormat: normalized === 'qwen' ? 'qwen' : 'none',
    };
  }
  throw new AIProviderConfigurationError(
    `Unknown AI provider "${name}". Configure it in AI_PRIMARY_PROVIDER or an AI_FALLBACK_N_PROVIDER slot.`,
  );
}

export function getConfiguredAIProviderProfiles(): AIProviderProfile[] {
  return parseProviderProfiles();
}

/** Test/development override; production failover is handled by AIGateway. */
export function setFallbackProvider(name: string): void {
  activeOverrideProvider = name.toLowerCase();
  logger.warn({ activeProvider: activeOverrideProvider }, 'AI Provider switchover applied');
}

export function clearProviderOverride(): void {
  activeOverrideProvider = null;
}

export function getAIProvider(name?: string): AIProvider {
  if (name) return providerForProfile(profileForName(name));
  if (activeOverrideProvider) return providerForProfile(profileForName(activeOverrideProvider));
  return providerForProfile(parseProviderProfiles()[0]);
}

export function getAIProviderChain(pinnedProvider?: string): AIProvider[] {
  if (pinnedProvider) return [getAIProvider(pinnedProvider)];
  if (activeOverrideProvider) return [getAIProvider(activeOverrideProvider)];
  return parseProviderProfiles().map(providerForProfile);
}

export function getAIProviderDescriptor(name?: string): { provider: string; model: string; transport: AITransport } {
  const provider = getAIProvider(name);
  return { provider: provider.name, model: provider.model, transport: provider.transport };
}
