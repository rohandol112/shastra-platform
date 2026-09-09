import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ExactMatchEvaluator,
  NormalizedExactMatchEvaluator,
  RegexEvaluator,
  JsonEvaluator,
  NumericEvaluator,
  getEvaluator,
} from '../src/services/prompt/evaluators';

test('Prompt Evaluator - EXACT_MATCH', () => {
  const evaluator = new ExactMatchEvaluator();

  // Exact equality
  const res1 = evaluator.evaluate('hello world', 'hello world');
  assert.equal(res1.passed, true);
  assert.equal(res1.score, 1);

  // Whitespace trimmed equality
  const res2 = evaluator.evaluate('  hello world \n', '\thello world  ');
  assert.equal(res2.passed, true);
  assert.equal(res2.score, 1);

  // Case mismatch fails
  const res3 = evaluator.evaluate('Hello World', 'hello world');
  assert.equal(res3.passed, false);
  assert.equal(res3.score, 0);

  // Content mismatch fails
  const res4 = evaluator.evaluate('foo', 'bar');
  assert.equal(res4.passed, false);
  assert.equal(res4.score, 0);
});

test('Prompt Evaluator - NORMALIZED_EXACT_MATCH', () => {
  const evaluator = new NormalizedExactMatchEvaluator();

  // CRLF vs LF and line end trimming
  const expected = 'line 1   \r\nline 2   \r\nline 3';
  const actual = 'line 1\nline 2\nline 3';
  const res1 = evaluator.evaluate(expected, actual);
  assert.equal(res1.passed, true);
  assert.equal(res1.score, 1);

  // Collapse whitespace
  const res2 = evaluator.evaluate('The quick brown fox', 'The   quick \t brown   fox', {
    collapseWhitespace: true,
  });
  assert.equal(res2.passed, true);
  assert.equal(res2.score, 1);

  // Case-insensitive normalization
  const res3 = evaluator.evaluate('HELLO WORLD', 'hello world', { ignoreCase: true });
  assert.equal(res3.passed, true);
  assert.equal(res3.score, 1);

  // Mismatch fails
  const res4 = evaluator.evaluate('Result: 42', 'Result: 43');
  assert.equal(res4.passed, false);
  assert.equal(res4.score, 0);
});

test('Prompt Evaluator - REGEX', () => {
  const evaluator = new RegexEvaluator();

  // Pattern match
  const res1 = evaluator.evaluate('^User \\d+ authenticated$', 'User 12345 authenticated');
  assert.equal(res1.passed, true);
  assert.equal(res1.score, 1);

  // Pattern mismatch
  const res2 = evaluator.evaluate('^User \\d+ authenticated$', 'User ABC authenticated');
  assert.equal(res2.passed, false);
  assert.equal(res2.score, 0);

  // Case-insensitive regex
  const res3 = evaluator.evaluate('^success: true', 'SUCCESS: true', { ignoreCase: true });
  assert.equal(res3.passed, true);

  const resConfig = evaluator.evaluate('ignored', 'answer-42', { pattern: '^answer-\\d+$' });
  assert.equal(resConfig.passed, true);

  // Gracefully handles invalid regex without throwing
  const res4 = evaluator.evaluate('[unclosed-bracket', 'test');
  assert.equal(res4.passed, false);
  assert.equal(res4.score, 0);
  assert.match(res4.feedback, /Invalid regular expression/);
});

test('Prompt Evaluator - JSON', () => {
  const evaluator = new JsonEvaluator();

  // Direct valid JSON
  const actualJson = '{"name": "Alice", "age": 30, "role": "admin"}';
  const expectedJson = '{"name": "Alice", "age": 30, "role": "admin"}';
  const res1 = evaluator.evaluate(expectedJson, actualJson);
  assert.equal(res1.passed, true);
  assert.equal(res1.score, 1);

  // Markdown code-fenced JSON extraction
  const markdownActual = 'Here is the JSON response:\n```json\n{"status": "ok", "code": 200}\n```\nHope that helps!';
  const res2 = evaluator.evaluate('{"status": "ok", "code": 200}', markdownActual);
  assert.equal(res2.passed, true);

  // Embedded raw JSON extraction (without backticks)
  const embeddedActual = 'Response payload is {"valid": true} as requested.';
  const res3 = evaluator.evaluate('{"valid": true}', embeddedActual);
  assert.equal(res3.passed, true);

  // Invalid JSON syntax fails
  const invalidJson = '{"name": "Alice", age: 30}'; // unquoted key
  const res4 = evaluator.evaluate('{}', invalidJson);
  assert.equal(res4.passed, false);
  assert.match(res4.feedback, /Output is not valid JSON/);

  // Missing required keys check
  const missingKeyActual = '{"name": "Alice"}';
  const res5 = evaluator.evaluate('{"name": "Alice", "role": "admin"}', missingKeyActual, {
    requiredJsonKeys: ['name', 'role'],
  });
  assert.equal(res5.passed, false);
  assert.match(res5.feedback, /Missing required JSON key: "role"/);

  // Strict type checking
  const wrongTypeActual = '{"age": "30"}';
  const res6 = evaluator.evaluate('{"age": 30}', wrongTypeActual, {
    strictTypeChecking: true,
  });
  assert.equal(res6.passed, false);
  assert.match(res6.feedback, /Type mismatch for key "age"/);
});

test('Prompt Evaluator - JSON metadata upgrades exact-match cases and ignores presentation whitespace', () => {
  const expected = '{"guest_name":"Rohan Shah","city":"Pune","rooms":2,"check_in":"2026-09-12","check_out":"2026-09-15"}';
  const evaluator = getEvaluator('EXACT_MATCH', expected, {
    require_valid_json: true,
    allow_extra_keys: false,
    required_keys: ['guest_name', 'city', 'rooms', 'check_in', 'check_out'],
    compare: 'deep_equal',
  });
  assert.equal(evaluator.type, 'JSON');
  const result = evaluator.evaluate(
    expected,
    '```json\n{\n  "guest_name": "Rohan Shah",\n  "city": "Pune",\n  "rooms": 2,\n  "check_in": "2026-09-12",\n  "check_out": "2026-09-15"\n}\n```',
  );
  assert.equal(result.passed, true);
});

test('Prompt Evaluator - NUMERIC', () => {
  const evaluator = new NumericEvaluator();

  // Exact integer extraction
  const res1 = evaluator.evaluate('42', 'The calculated answer is 42.');
  assert.equal(res1.passed, true);
  assert.equal(res1.score, 1);

  // Floating point with default tolerance
  const res2 = evaluator.evaluate('3.14159', '3.14159265');
  assert.equal(res2.passed, true);

  // Custom tolerance bounds
  const res3 = evaluator.evaluate('100.0', '104.5', { tolerance: 5.0 });
  assert.equal(res3.passed, true);

  // Exceeds tolerance
  const res4 = evaluator.evaluate('100.0', '106.0', { tolerance: 5.0 });
  assert.equal(res4.passed, false);
  assert.equal(res4.score, 0);

  // Scientific notation
  const res5 = evaluator.evaluate('1e4', 'Result is 10000');
  assert.equal(res5.passed, true);

  // Non-numeric output fails
  const res6 = evaluator.evaluate('50', 'There is no number in this response');
  assert.equal(res6.passed, false);
  assert.match(res6.feedback, /Could not extract numeric value/);
});

test('Prompt Evaluator - Factory & Defaults', () => {
  assert.equal(getEvaluator('EXACT_MATCH').type, 'EXACT_MATCH');
  assert.equal(getEvaluator('normalized_exact_match').type, 'NORMALIZED_EXACT_MATCH');
  assert.equal(getEvaluator('REGEX').type, 'REGEX');
  assert.equal(getEvaluator('json').type, 'JSON');
  assert.equal(getEvaluator('numeric').type, 'NUMERIC');

  // Fallback default
  assert.equal(getEvaluator('UNKNOWN_TYPE').type, 'EXACT_MATCH');
  assert.equal(getEvaluator(undefined).type, 'EXACT_MATCH');
});
