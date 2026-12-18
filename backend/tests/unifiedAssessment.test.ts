import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProblemSchema, createTestCaseSchema } from '../src/validations/problemValidation';
import { SECTION_KINDS, MCQ_KINDS, type SectionKind } from '../src/repositories/contestSectionRepository';
import { toPublicProblem } from '../src/repositories/portalProblemRepository';

test('Unified Assessment - Schema Validation for AI-Assisted and Prompt Engineering Problems', () => {
  // 1. AI-Assisted Debugging Problem
  const debugProblem = createProblemSchema.parse({
    title: 'Debug Circular Buffer Overflow',
    statement: 'Identify the index wrapping bug and fix the memory overrun.',
    difficulty: 'MEDIUM',
    type: 'AI_ASSISTED',
    aiSubtype: 'DEBUGGING',
    aiEnabled: true,
    aiTokenBudget: 5000,
    aiSystemPrompt: 'Internal system prompt: guide candidate without giving away line numbers.',
    aiAllowedFullCode: false,
    starterCode: {
      python: 'class CircularBuffer:\n    def __init__(self, size):\n        self.buf = [0]*size\n',
      javascript: 'class CircularBuffer {\n    constructor(size) { this.buf = new Array(size); }\n}',
    },
  });

  assert.equal(debugProblem.type, 'AI_ASSISTED');
  assert.equal(debugProblem.aiSubtype, 'DEBUGGING');
  assert.equal(debugProblem.aiTokenBudget, 5000);
  assert.equal(debugProblem.aiAllowedFullCode, false);
  assert.ok(debugProblem.starterCode);

  // 2. Prompt Engineering Problem
  const promptProblem = createProblemSchema.parse({
    title: 'Customer Sentiment JSON Classifier',
    statement: 'Write a system prompt that classifies feedback into JSON {sentiment: "POSITIVE"|"NEGATIVE"}.',
    difficulty: 'EASY',
    type: 'PROMPT_ENGINEERING',
  });

  assert.equal(promptProblem.type, 'PROMPT_ENGINEERING');

  // 3. Test Cases with Evaluator Types
  const tcJson = createTestCaseSchema.parse({
    input: 'The product arrived damaged and customer support was unhelpful.',
    expectedOutput: '{"sentiment": "NEGATIVE"}',
    isHidden: true,
    points: 25,
    evaluatorType: 'JSON',
    evaluatorConfig: {
      requiredJsonKeys: ['sentiment'],
      strictTypeChecking: true,
    },
  });

  assert.equal(tcJson.evaluatorType, 'JSON');
  assert.equal(tcJson.points, 25);
  assert.deepEqual(tcJson.evaluatorConfig?.requiredJsonKeys, ['sentiment']);

  const tcNumeric = createTestCaseSchema.parse({
    input: 'Calculate the mortgage payment for 300k at 4.5% over 30 years',
    expectedOutput: '1520.06',
    isHidden: false,
    points: 15,
    evaluatorType: 'NUMERIC',
    evaluatorConfig: { tolerance: 0.5 },
  });

  assert.equal(tcNumeric.evaluatorType, 'NUMERIC');
  assert.equal(tcNumeric.evaluatorConfig?.tolerance, 0.5);
});

test('Unified Assessment - Section Kinds and MCQ classification', () => {
  const expectedKinds: SectionKind[] = [
    'CODING',
    'APTITUDE',
    'TECHNICAL',
    'AI_ASSISTED_CODE',
    'PROMPT_ENGINEERING',
  ];

  for (const kind of expectedKinds) {
    assert.ok(SECTION_KINDS.includes(kind), `SECTION_KINDS should include ${kind}`);
  }

  // Verify MCQ kinds vs Problem kinds
  assert.equal(MCQ_KINDS.includes('APTITUDE'), true);
  assert.equal(MCQ_KINDS.includes('TECHNICAL'), true);
  assert.equal(MCQ_KINDS.includes('CODING'), false);
  assert.equal(MCQ_KINDS.includes('AI_ASSISTED_CODE'), false);
  assert.equal(MCQ_KINDS.includes('PROMPT_ENGINEERING'), false);
});

test('Unified Assessment - Public Problem Sanitization protects AI guardrails', () => {
  const dbProblemRow: any = {
    id: 'prob_123',
    title: 'Fix Deadlock in Worker Pool',
    statement: 'Inspect thread synchronization...',
    difficulty: 'HARD',
    type: 'AI_ASSISTED',
    aiSubtype: 'DEBUGGING',
    aiEnabled: true,
    aiTokenBudget: 4000,
    aiSystemPrompt: 'CONFIDENTIAL: Candidate must not see this internal grading guidance.',
    aiAllowedFullCode: false,
    starterCode: 'def worker(): pass',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const publicView = toPublicProblem(dbProblemRow);

  // Sensitive admin system prompt MUST be stripped
  assert.equal((publicView as any).aiSystemPrompt, undefined, 'aiSystemPrompt must not leak to candidate');
  // Safe fields must remain
  assert.equal(publicView.id, 'prob_123');
  assert.equal(publicView.title, 'Fix Deadlock in Worker Pool');
  assert.equal(publicView.aiSubtype, 'DEBUGGING');
  assert.equal(publicView.aiEnabled, true);
  assert.equal(publicView.aiTokenBudget, 4000);
});

test('Unified Assessment - Multi-Section Timer and Score Rollup Logic', () => {
  // Simulate contest with 4 distinct sections
  const sections = [
    { id: 'sec_apt', kind: 'APTITUDE', durationMinutes: 20, totalMarks: 40 },
    { id: 'sec_code', kind: 'CODING', durationMinutes: 60, totalMarks: 100 },
    { id: 'sec_ai', kind: 'AI_ASSISTED_CODE', durationMinutes: 45, totalMarks: 100 },
    { id: 'sec_prompt', kind: 'PROMPT_ENGINEERING', durationMinutes: 30, totalMarks: 60 },
  ];

  // 1. Timer Expiry simulation
  const now = Date.now();
  const activeAttempt = {
    id: 'att_live',
    sectionId: 'sec_prompt',
    startedAt: new Date(now - 10 * 60 * 1000), // started 10m ago
    expiresAt: new Date(now + 20 * 60 * 1000), // expires in 20m
  };

  const expiredAttempt = {
    id: 'att_expired',
    sectionId: 'sec_apt',
    startedAt: new Date(now - 35 * 60 * 1000), // started 35m ago
    expiresAt: new Date(now - 15 * 60 * 1000), // expired 15m ago
  };

  const isExpired = (attempt: { expiresAt: Date }) => attempt.expiresAt.getTime() <= Date.now();

  assert.equal(isExpired(activeAttempt), false, 'Active section should not be expired');
  assert.equal(isExpired(expiredAttempt), true, 'Out-of-time section should be detected as expired');

  // 2. Score Rollup across all sections into sectionScores JSON
  const mockAttempts = [
    { sectionId: 'sec_apt', kind: 'APTITUDE', score: 35, status: 'COMPLETED' },
    { sectionId: 'sec_code', kind: 'CODING', score: 100, status: 'COMPLETED' },
    { sectionId: 'sec_ai', kind: 'AI_ASSISTED_CODE', score: 85, status: 'COMPLETED' },
    { sectionId: 'sec_prompt', kind: 'PROMPT_ENGINEERING', score: 50, status: 'COMPLETED' },
  ];

  const sectionScores: Record<string, number> = {};
  let totalContestScore = 0;

  for (const a of mockAttempts) {
    sectionScores[a.kind] = (sectionScores[a.kind] || 0) + a.score;
    totalContestScore += a.score;
  }

  assert.equal(totalContestScore, 270);
  assert.deepEqual(sectionScores, {
    APTITUDE: 35,
    CODING: 100,
    AI_ASSISTED_CODE: 85,
    PROMPT_ENGINEERING: 50,
  });
});
