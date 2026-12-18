import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JsonEvaluator, RegexEvaluator } from '../src/services/prompt/evaluators';

test('JSON evaluator fails when required values differ, not only when keys/types differ', () => {
  const result = new JsonEvaluator().evaluate('{"sentiment":"POSITIVE"}', '{"sentiment":"NEGATIVE"}', {
    requiredJsonKeys: ['sentiment'],
    strictTypeChecking: true,
  });
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
});

test('JSON evaluator safely rejects primitive output when object keys are required', () => {
  const result = new JsonEvaluator().evaluate('', '42', { requiredJsonKeys: ['answer'] });
  assert.equal(result.passed, false);
  assert.match(result.feedback, /Missing required JSON key/);
});

test('regex evaluator rejects patterns that exceed the configured safety budget', () => {
  const result = new RegexEvaluator().evaluate('^(a+)+$', 'a'.repeat(1000) + '!', { maxPatternLength: 20 });
  assert.equal(result.passed, false);
  assert.match(result.feedback, /too long|unsafe/i);
});
