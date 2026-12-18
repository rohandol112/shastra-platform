import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiProvider,
  OpenAICompatibleProvider,
  parseProviderProfiles,
  type AIProviderProfile,
} from '../src/services/ai/aiProvider';
import { isTransientAIError } from '../src/services/ai/aiGateway';

test('provider configuration preserves primary plus at most three ordered fallbacks', () => {
  const profiles = parseProviderProfiles({
    AI_PRIMARY_PROVIDER: 'qwen',
    AI_PRIMARY_TRANSPORT: 'openai_compatible',
    AI_PRIMARY_BASE_URL: 'https://qwen.example/v1',
    AI_PRIMARY_API_KEY: 'qwen-secret',
    AI_PRIMARY_MODEL: 'qwen3.6',
    AI_FALLBACK_1_PROVIDER: 'gemini',
    AI_FALLBACK_1_TRANSPORT: 'gemini',
    AI_FALLBACK_1_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta',
    AI_FALLBACK_1_API_KEY: 'gemini-secret',
    AI_FALLBACK_1_MODEL: 'gemini-2.5-flash',
    AI_FALLBACK_2_PROVIDER: 'backup-two',
    AI_FALLBACK_2_TRANSPORT: 'openai-compatible',
    AI_FALLBACK_2_BASE_URL: 'https://backup-two.example/v1',
    AI_FALLBACK_2_API_KEY: 'two-secret',
    AI_FALLBACK_2_MODEL: 'model-two',
    AI_FALLBACK_3_PROVIDER: 'backup-three',
    AI_FALLBACK_3_BASE_URL: 'https://backup-three.example/v1',
    AI_FALLBACK_3_API_KEY: 'three-secret',
    AI_FALLBACK_3_MODEL: 'model-three',
    AI_FALLBACK_4_PROVIDER: 'must-not-be-used',
    AI_FALLBACK_4_BASE_URL: 'https://invalid.example/v1',
  });

  assert.deepEqual(profiles.map((profile) => profile.name), ['qwen', 'gemini', 'backup-two', 'backup-three']);
  assert.equal(profiles[0].transport, 'openai_compatible');
  assert.equal(profiles[1].transport, 'gemini');
  assert.equal(profiles[2].transport, 'openai_compatible');
  assert.equal(profiles[3].model, 'model-three');
});

test('OpenAI-compatible Qwen requests include the configured thinking controls', async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: any = null;
  globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'hint' } }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const profile: AIProviderProfile = {
      name: 'qwen',
      transport: 'openai_compatible',
      baseUrl: 'https://qwen.example/v1',
      apiKey: 'secret',
      model: 'qwen3.6',
    };
    const result = await new OpenAICompatibleProvider(profile).execute(
      [{ role: 'user', content: 'Find the bug.' }],
      { thinkingEnabled: true, reasoningEffort: 'medium', maxTokens: 64 },
    );

    assert.equal(result.content, 'hint');
    assert.equal(requestBody.model, 'qwen3.6');
    assert.deepEqual(requestBody.chat_template_kwargs, {
      enable_thinking: true,
      reasoning_effort: 'medium',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAI-compatible providers omit Qwen thinking controls when thinking is disabled', async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: any = null;
  globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'hint' } }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const profile: AIProviderProfile = {
      name: 'qwen',
      transport: 'openai_compatible',
      baseUrl: 'https://qwen.example/v1',
      apiKey: 'secret',
      model: 'qwen3.6',
    };
    await new OpenAICompatibleProvider(profile).execute(
      [{ role: 'user', content: 'Return JSON.' }],
      { thinkingEnabled: false, maxTokens: 64 },
    );
    assert.equal('chat_template_kwargs' in requestBody, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('provider configuration rejects unknown transports instead of silently changing the backend', () => {
  assert.throws(
    () => parseProviderProfiles({
      AI_PRIMARY_PROVIDER: 'primary',
      AI_PRIMARY_TRANSPORT: 'not-a-real-transport',
      AI_PRIMARY_BASE_URL: 'https://example.test/v1',
      AI_PRIMARY_API_KEY: 'secret',
      AI_PRIMARY_MODEL: 'model',
    }),
    /Unsupported AI transport/,
  );
});

test('fallback classification only allows transient provider failures', () => {
  assert.equal(isTransientAIError(new Error('primary request timed out after 1000ms')), true);
  assert.equal(isTransientAIError(new Error('primary network error: socket closed')), true);
  assert.equal(isTransientAIError(new Error('primary API error (429): busy')), true);
  assert.equal(isTransientAIError(new Error('primary API error (503): unavailable')), true);
  assert.equal(isTransientAIError(new Error('primary API error (400): invalid request')), false);
  assert.equal(isTransientAIError(new Error('primary API error (401): unauthorized')), false);
  assert.equal(isTransientAIError(new Error('malformed provider response')), false);
});

test('Gemini transport maps chat messages and keeps its API key in the server request', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestBody: any = null;
  let requestHeaders: HeadersInit | undefined;
  globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body));
    requestHeaders = init?.headers;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Gemini response' }] } }],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const profile: AIProviderProfile = {
      name: 'gemini',
      transport: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'gemini-secret',
      model: 'gemini-2.5-flash',
    };
    const result = await new GeminiProvider(profile).execute([
      { role: 'system', content: 'Be concise.' },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
    ], { thinkingEnabled: true, geminiThinkingBudget: 512, maxTokens: 128 });

    assert.equal(result.content, 'Gemini response');
    assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(new Headers(requestHeaders).get('x-goog-api-key'), 'gemini-secret');
    assert.deepEqual(requestBody.systemInstruction, { parts: [{ text: 'Be concise.' }] });
    assert.deepEqual(requestBody.contents.map((content: any) => content.role), ['user', 'model']);
    assert.deepEqual(requestBody.generationConfig.thinkingConfig, { thinkingBudget: 512 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
