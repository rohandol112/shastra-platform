import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalProblemType,
  isSectionProblemCompatible,
  isAttemptExpired,
  calculateUnifiedScore,
  buildPromptExecutionCacheKey,
} from '../src/services/assessment/assessmentDomain';

test('assessment domain normalizes the AI problem/section naming boundary', () => {
  assert.equal(canonicalProblemType('AI_ASSISTED'), 'AI_ASSISTED');
  assert.equal(canonicalProblemType('AI_ASSISTED_CODE'), 'AI_ASSISTED');
  assert.equal(canonicalProblemType('PROMPT_ENGINEERING'), 'PROMPT_ENGINEERING');
  assert.equal(isSectionProblemCompatible('AI_ASSISTED_CODE', 'AI_ASSISTED'), true);
  assert.equal(isSectionProblemCompatible('AI_ASSISTED_CODE', 'STANDARD'), false);
  assert.equal(isSectionProblemCompatible('PROMPT_ENGINEERING', 'PROMPT_ENGINEERING'), true);
  assert.equal(isSectionProblemCompatible('CODING', 'STANDARD'), true);
});

test('assessment domain expiry is server-authoritative and handles contest bounds', () => {
  const now = new Date('2026-09-08T10:00:00.000Z');
  assert.equal(
    isAttemptExpired({ expiresAt: new Date('2026-09-08T10:05:00.000Z'), contestEndTime: new Date('2026-09-08T10:10:00.000Z') }, now),
    false,
  );
  assert.equal(
    isAttemptExpired({ expiresAt: new Date('2026-09-08T10:05:00.000Z'), contestEndTime: new Date('2026-09-08T09:59:00.000Z') }, now),
    true,
  );
  assert.equal(
    isAttemptExpired({ expiresAt: null, contestEndTime: new Date('2026-09-08T10:10:00.000Z') }, now),
    false,
  );
});

test('unified score derives the legacy score + mcqScore columns exactly once', () => {
  const result = calculateUnifiedScore({
    codingSubmissions: [{ sectionKind: 'CODING', score: 100 }, { sectionKind: 'AI_ASSISTED_CODE', score: 999 }],
    sectionAttempts: [
      { kind: 'APTITUDE', score: 35, status: 'COMPLETED' },
      { kind: 'AI_ASSISTED_CODE', score: 85, status: 'COMPLETED' },
      { kind: 'PROMPT_ENGINEERING', score: 50, status: 'TIMED_OUT' },
      { kind: 'CODING', score: 999, status: 'COMPLETED' },
    ],
  });

  assert.equal(result.score, 235, 'score contains non-MCQ sections only');
  assert.equal(result.mcqScore, 35, 'mcqScore contains MCQ sections only');
  assert.equal(result.totalScore, 270, 'the final total is derived once');
  assert.deepEqual(result.sectionScores, {
    CODING: 100,
    APTITUDE: 35,
    AI_ASSISTED_CODE: 85,
    PROMPT_ENGINEERING: 50,
  });
});

test('prompt execution cache key isolates question, evaluator, model and config versions', () => {
  const base = {
    problemId: 'problem-a',
    testCaseId: 'case-a',
    promptText: 'Return JSON',
    input: 'hello',
    evaluatorType: 'JSON',
    evaluatorConfig: { requiredJsonKeys: ['sentiment'] },
    provider: 'qwen',
    model: 'qwen-30b',
    configVersion: 'prompt-v1',
  } as const;
  const key = buildPromptExecutionCacheKey(base);
  assert.notEqual(key, buildPromptExecutionCacheKey({ ...base, problemId: 'problem-b' }));
  assert.notEqual(key, buildPromptExecutionCacheKey({ ...base, testCaseId: 'case-b' }));
  assert.notEqual(key, buildPromptExecutionCacheKey({ ...base, model: 'qwen-32b' }));
  assert.notEqual(key, buildPromptExecutionCacheKey({ ...base, evaluatorConfig: { requiredJsonKeys: ['topic'] } }));
  assert.equal(key, buildPromptExecutionCacheKey({ ...base }));
});
