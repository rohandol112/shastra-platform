import { describe, it, expect } from 'vitest';
import {
  createProblemSchema,
  updateProblemSchema,
  createTestCaseSchema,
  updateTestCaseSchema,
  bulkTestCasesSchema,
} from '../src/validations/problemValidation';

describe('updateProblemSchema', () => {
  it('does not inject defaults for fields that were not sent', () => {
    const parsed = updateProblemSchema.parse({ isPublic: true });
    expect(parsed).toEqual({ isPublic: true });
    expect(parsed).not.toHaveProperty('examples');
    expect(parsed).not.toHaveProperty('tags');
    expect(parsed).not.toHaveProperty('timeLimit');
    expect(parsed).not.toHaveProperty('memoryLimit');
    expect(parsed).not.toHaveProperty('sourceLimit');
    expect(parsed).not.toHaveProperty('type');
    expect(parsed).not.toHaveProperty('aiEnabled');
    expect(parsed).not.toHaveProperty('aiAllowedFullCode');
  });

  it('keeps examples when they are sent', () => {
    const examples = [{ input: '1 2', output: '3', explanation: 'sum' }];
    expect(updateProblemSchema.parse({ examples }).examples).toEqual(examples);
  });

  it('rejects an empty update', () => {
    expect(updateProblemSchema.safeParse({}).success).toBe(false);
  });
});

describe('createProblemSchema', () => {
  it('still applies defaults on create', () => {
    const parsed = createProblemSchema.parse({ title: 'A', statement: 'B', difficulty: 'EASY' });
    expect(parsed.examples).toEqual([]);
    expect(parsed.tags).toEqual([]);
    expect(parsed.timeLimit).toBe(1000);
    expect(parsed.memoryLimit).toBe(262_144);
    expect(parsed.sourceLimit).toBe(50_000);
    expect(parsed.isPublic).toBe(false);
    expect(parsed.type).toBe('STANDARD');
    expect(parsed.aiEnabled).toBe(false);
  });
});

describe('updateTestCaseSchema', () => {
  it('does not flip a public test case back to hidden when isHidden is omitted', () => {
    const parsed = updateTestCaseSchema.parse({ input: '5' });
    expect(parsed).toEqual({ input: '5' });
    expect(parsed).not.toHaveProperty('isHidden');
    expect(parsed).not.toHaveProperty('points');
    expect(parsed).not.toHaveProperty('orderIndex');
    expect(parsed).not.toHaveProperty('evaluatorType');
  });

  it('keeps isHidden false when sent', () => {
    expect(updateTestCaseSchema.parse({ isHidden: false }).isHidden).toBe(false);
  });
});

describe('createTestCaseSchema', () => {
  it('defaults to hidden but honours an explicit public flag', () => {
    expect(createTestCaseSchema.parse({ input: '1', expectedOutput: '1' }).isHidden).toBe(true);
    expect(createTestCaseSchema.parse({ input: '1', expectedOutput: '1', isHidden: false }).isHidden).toBe(false);
  });

  it('keeps public flags per case in a bulk create', () => {
    const parsed = bulkTestCasesSchema.parse({
      testCases: [
        { input: '1', expectedOutput: '1', isHidden: false },
        { input: '2', expectedOutput: '2', isHidden: true },
      ],
    });
    expect(parsed.testCases.map((tc) => tc.isHidden)).toEqual([false, true]);
  });
});
