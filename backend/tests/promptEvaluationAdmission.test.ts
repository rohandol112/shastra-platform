import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cooldownRetryAfter,
  PromptAdmissionError,
  promptEvaluationScopeKey,
  shouldApplyPromptCooldown,
} from '../src/services/prompt/promptEvaluationAdmissionService';

test('prompt evaluation admission scopes an attempt before broader practice scopes', () => {
  assert.equal(promptEvaluationScopeKey({ problemId: 'p', attemptId: 'a', sectionId: 's', contestId: 'c' }), 'attempt:a');
  assert.equal(promptEvaluationScopeKey({ problemId: 'p', sectionId: 's', contestId: 'c' }), 'section:s');
  assert.equal(promptEvaluationScopeKey({ problemId: 'p', contestId: 'c' }), 'contest:c');
  assert.equal(promptEvaluationScopeKey({ problemId: 'p' }), 'practice:p');
});

test('prompt evaluation cooldown returns a server-safe retry duration', () => {
  const now = 1_000_000;
  assert.equal(cooldownRetryAfter(new Date(now - 4_000), now, 5_000), 1);
  assert.equal(cooldownRetryAfter(new Date(now - 5_000), now, 5_000), 0);
  assert.equal(cooldownRetryAfter(null, now, 5_000), 0);
});

test('final grading is not blocked by the visible-test cooldown', () => {
  assert.equal(shouldApplyPromptCooldown('VISIBLE_TEST'), true);
  assert.equal(shouldApplyPromptCooldown('FINAL_SUBMISSION'), false);
});

test('prompt admission errors carry a stable 429 contract', () => {
  const error = new PromptAdmissionError('EVALUATION_COOLDOWN', 'Please wait.', 3);
  assert.equal(error.status, 429);
  assert.equal(error.code, 'EVALUATION_COOLDOWN');
  assert.equal(error.retryAfter, 3);
});
