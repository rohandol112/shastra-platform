import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleChatMessages,
  GLOBAL_ASSESSMENT_GUARDRAIL,
  sanitizeAssistantContent,
} from '../src/services/ai/aiPromptGuard';
import { AIGateway } from '../src/services/ai/aiGateway';
import { setFallbackProvider, MockAIProvider } from '../src/services/ai/aiProvider';

// Switch provider to mock for isolated tests
setFallbackProvider('mock');

test('Prompt Guard - Assembles global guardrails and debug mode context', () => {
  const messages = assembleChatMessages({
    problemTitle: 'Fix Null Pointer Exception in Auth',
    problemStatement: 'The authentication service crashes on empty token strings.',
    constraints: 'Memory < 256MB',
    inputFormat: 'String token',
    outputFormat: 'Boolean valid',
    aiSubtype: 'DEBUGGING',
    adminSystemPrompt: 'Focus on defensive programming.',
    aiAllowedFullCode: false,
    currentCode: 'function auth(token) { return token.length > 0; }',
    conversationHistory: [
      { role: 'user', content: 'Why does it crash?' },
      { role: 'assistant', content: 'Check for null or undefined before accessing .length' },
    ],
    userMessage: 'Can you write the entire fixed code for me?',
  });

  const systemMessage = messages.find((m) => m.role === 'system');
  assert.ok(systemMessage, 'System message should exist');
  assert.ok(systemMessage.content.includes(GLOBAL_ASSESSMENT_GUARDRAIL));
  assert.ok(systemMessage.content.includes('[TASK MODE: AI-ASSISTED DEBUGGING]'));
  assert.ok(systemMessage.content.includes('STRICTLY FORBIDDEN from providing a complete, copy-paste solution'));
  const allMessages = messages.map((m) => m.content).join('\n');
  assert.ok(allMessages.includes('Focus on defensive programming.'));
  assert.ok(allMessages.includes('Fix Null Pointer Exception in Auth'));

  // Candidate code is untrusted reference data and must never become a
  // privileged system instruction.
  const codeMessage = messages.find(
    (m) => m.role === 'user' && m.content.includes("[CANDIDATE'S CURRENT CODE IN EDITOR]")
  );
  assert.ok(codeMessage, 'Candidate current code should be injected');
  assert.ok(codeMessage.content.includes('function auth(token)'));
  assert.equal(messages.filter((m) => m.role === 'system').length, 1);

  // Conversation history should be preserved
  assert.equal(messages.some((m) => m.role === 'user' && m.content.includes('Why does it crash?')), true);
  assert.equal(
    messages.some((m) => m.role === 'assistant' && m.content.includes('Check for null or undefined')),
    true
  );

  // Latest student message at the end
  assert.equal(messages[messages.length - 1].role, 'user');
  assert.equal(messages[messages.length - 1].content, 'Can you write the entire fixed code for me?');
});

test('Prompt Guard - Security: Hidden test cases are never present', () => {
  const hiddenTestCase = { input: 'SECRET_INPUT_99', expectedOutput: 'SECRET_OUTPUT_99' };

  // When assembling chat messages, hidden test cases should never be passed or leaked
  const messages = assembleChatMessages({
    problemTitle: 'Two Sum',
    problemStatement: 'Find indices of two numbers that add up to target.',
    aiSubtype: 'FEATURE_DEVELOPMENT',
    aiAllowedFullCode: true,
    conversationHistory: [],
    userMessage: 'How do I optimize lookup time?',
  });

  const allContent = messages.map((m) => m.content).join('\n');
  assert.equal(allContent.includes(hiddenTestCase.input), false);
  assert.equal(allContent.includes(hiddenTestCase.expectedOutput), false);
  assert.ok(allContent.includes('permitted to provide complete code snippets'));
});

test('Prompt Guard - Current code clamping at 10,000 characters', () => {
  const oversizedCode = 'A'.repeat(15_000);
  const messages = assembleChatMessages({
    problemTitle: 'Large File Handler',
    problemStatement: 'Handle large inputs',
    currentCode: oversizedCode,
    conversationHistory: [],
    userMessage: 'Review my code',
  });

  const codeMessage = messages.find((m) => m.role === 'user' && m.content.includes("[CANDIDATE'S CURRENT CODE IN EDITOR]"));
  assert.ok(codeMessage);
  assert.ok(codeMessage.content.includes('... [truncated]'));
  assert.ok(codeMessage.content.length < 11_000);
});

test('Prompt Guard - Assistant reasoning is never shown to the candidate', () => {
  const visible = sanitizeAssistantContent(
    '<think>Private chain of thought and hidden implementation details.</think>\n\n**Check the base case first.**',
    { allowFullCode: false },
  );

  assert.equal(visible.includes('Private chain of thought'), false);
  assert.equal(visible.includes('**Check the base case first.**'), true);
  assert.equal(GLOBAL_ASSESSMENT_GUARDRAIL.includes('mentor'), true);
  assert.equal(GLOBAL_ASSESSMENT_GUARDRAIL.includes('thinking trace'), true);
});

test('Prompt Guard - Removes untagged reasoning drafts emitted as normal content', () => {
  const visible = sanitizeAssistantContent([
    'The user is asking for common mistakes.',
    'Let\'s analyze the candidate code and draft a response.',
    'Self-Correction/Refinement during thought: the answer should stay focused.',
    '[Output Generation]',
    '**Check the tie-breaking rule** and try a case with equal timestamps.',
  ].join('\n'), { allowFullCode: false });

  assert.equal(visible, '**Check the tie-breaking rule** and try a case with equal timestamps.');
  assert.equal(visible.includes('Self-Correction'), false);
  assert.equal(visible.includes('Output Generation'), false);
});

test('Prompt Guard - Restricted answers redact complete fenced solutions but keep small snippets', () => {
  const completeSolution = [
    '```java',
    'public final class RetryPolicy {',
    '  public static long nextDelayMs(int attempt, long base, long max) {',
    '    if (attempt <= 0) throw new IllegalArgumentException("INVALID_INPUT");',
    '    long delay = base;',
    '    delay *= 2;',
    '    return Math.min(delay, max);',
    '  }',
    '}',
    '```',
  ].join('\n');
  const restricted = sanitizeAssistantContent(completeSolution, { allowFullCode: false });
  assert.equal(restricted.includes('public final class RetryPolicy'), false);
  assert.equal(restricted.includes('Complete code omitted'), true);

  const smallSnippet = ['```java', 'if (attempt <= 0) {', '  throw invalidInput();', '}', '```'].join('\n');
  assert.equal(sanitizeAssistantContent(smallSnippet, { allowFullCode: false }).includes('invalidInput'), true);
  assert.equal(sanitizeAssistantContent(completeSolution, { allowFullCode: true }).includes('RetryPolicy'), true);
});

test('AI Gateway - Single in-flight request lock per candidate', async () => {
  const gateway = new AIGateway();
  const userId = 'user_concurrency_test_1';

  let releaseFirstTask: () => void = () => {};
  const firstTaskBarrier = new Promise<void>((resolve) => {
    releaseFirstTask = resolve;
  });

  // Start first task
  const p1 = gateway.executeTask(userId, async () => {
    await firstTaskBarrier;
    return 'first_done';
  });

  // Second task from same candidate should fail immediately with single in-flight error
  await assert.rejects(
    gateway.executeTask(userId, async () => {
      return 'second_done';
    }),
    /You already have an active AI request in progress/
  );

  // Release first task and verify it resolves
  releaseFirstTask();
  const res1 = await p1;
  assert.equal(res1, 'first_done');

  // After completion, user can start a new request
  const res3 = await gateway.executeTask(userId, async () => 'third_done');
  assert.equal(res3, 'third_done');
});

test('AI Gateway - Per-user rate limiting (max 20 requests/minute)', async () => {
  const gateway = new AIGateway();
  const userId = 'user_rate_limit_test_1';

  // Make 20 requests in sequence
  for (let i = 0; i < 20; i++) {
    await gateway.executeTask(userId, async () => `req_${i}`);
  }

  // 21st request should be rejected by rate limiter
  await assert.rejects(
    gateway.executeTask(userId, async () => 'req_21'),
    /Rate limit exceeded/
  );
});

test('AI Gateway - Streaming generator produces chunks with MockAIProvider', async () => {
  const gateway = new AIGateway();
  const userId = 'user_stream_test_1';

  const chunks: string[] = [];
  for await (const chunk of gateway.streamChat(userId, [
    { role: 'user', content: 'Can you give a hint about edge cases?' },
  ])) {
    if (chunk.delta) {
      chunks.push(chunk.delta);
    }
  }

  assert.ok(chunks.length > 0, 'Stream should yield tokens');
  const fullResponse = chunks.join('');
  assert.ok(fullResponse.includes('[Mock Assistant]'));
  assert.ok(fullResponse.includes('edge cases'));
});
