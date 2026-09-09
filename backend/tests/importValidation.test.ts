import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizedProblemSchema } from '../src/validations/importValidation';

test('standardized problem import carries assessment metadata and language-neutral starter code', () => {
  const parsed = normalizedProblemSchema.parse({
    title: 'Shipment Status Timeline',
    statement: 'Implement the latest status function.',
    type: 'AI_ASSISTED_CODE',
    assessment: {
      aiSubtype: 'FEATURE_DEVELOPMENT',
      aiEnabled: true,
      aiTokenBudget: 100000,
      starterCode: {
        cpp: 'string latestStatus(...) { return "UNKNOWN"; }',
        python: 'def latest_status(events):\n    return "UNKNOWN"',
        java: 'static String latestStatus(...) { return "UNKNOWN"; }',
      },
    },
    examples: [{ input: '[]', output: 'UNKNOWN' }],
    testCases: [{
      input: '[]',
      expectedOutput: 'UNKNOWN',
      isHidden: false,
      evaluatorType: 'EXACT_MATCH',
    }],
  });

  assert.equal(parsed.type, 'AI_ASSISTED');
  assert.equal(parsed.aiSubtype, 'FEATURE_DEVELOPMENT');
  assert.equal(parsed.aiEnabled, true);
  assert.equal(parsed.aiTokenBudget, 100000);
  assert.deepEqual(Object.keys(parsed.starterCode || {}).sort(), ['cpp', 'java', 'python']);
  assert.equal(parsed.testCases[0].evaluatorType, 'EXACT_MATCH');
});

test('standardized prompt-engineering import accepts evaluator rules without Java-specific fields', () => {
  const parsed = normalizedProblemSchema.parse({
    format: 'shastra.problem.v1',
    title: 'Hotel Booking Extractor',
    statement: 'Write one prompt that extracts booking details as JSON.',
    assessment: { type: 'PROMPT_ENGINEERING' },
    testCases: [{
      input: '{"message":"Book one room tomorrow"}',
      expectedOutput: '{"rooms":1}',
      isHidden: true,
      evaluatorType: 'JSON',
      evaluatorConfig: { requiredKeys: ['rooms'], allowExtraKeys: false },
    }],
  });

  assert.equal(parsed.type, 'PROMPT_ENGINEERING');
  assert.equal(parsed.aiSubtype, undefined);
  assert.deepEqual(parsed.testCases[0].evaluatorConfig, { requiredKeys: ['rooms'], allowExtraKeys: false });
});

test('invalid standardized assessment combinations are rejected', () => {
  assert.throws(() => normalizedProblemSchema.parse({
    title: 'Invalid AI problem',
    statement: 'A sufficiently descriptive statement for validation.',
    type: 'AI_ASSISTED',
  }));
  assert.throws(() => normalizedProblemSchema.parse({
    title: 'Invalid standard problem',
    statement: 'A sufficiently descriptive statement for validation.',
    type: 'STANDARD',
    assessment: { aiAllowedFullCode: true },
  }));
});
