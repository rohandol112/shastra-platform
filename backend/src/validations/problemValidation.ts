import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from './submissionValidation';

export const listProblemsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  tags: z.string().optional(), // Comma separated tags
  search: z.string().max(100).optional(),
  isPublic: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sortBy: z.enum(['createdAt', 'title', 'difficulty']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

const exampleSchema = z.object({
  input: z.string(),
  output: z.string(),
  explanation: z.string().nullish(),
});

const problemFieldsSchema = z.object({
  title: z.string().trim().min(1).max(255),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers and hyphens')
    .max(255)
    .optional(),
  statement: z.string().trim().min(1, 'Statement is required').max(65_536),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  tags: z.array(z.string().trim().max(50)).max(10),
  inputFormat: z.string().max(16_384).nullish(),
  outputFormat: z.string().max(16_384).nullish(),
  constraints: z.string().max(16_384).nullish(),
  examples: z.array(exampleSchema).max(10),
  hints: z.string().max(16_384).nullish(),
  solutionApproach: z.string().max(65_536).nullish(),
  timeLimit: z.number().int().min(100).max(15_000), // milliseconds
  memoryLimit: z.number().int().min(16_384).max(1_048_576), // KB
  // Candidate-facing assessment timer; separate from the Judge0 execution limit.
  questionTimeLimitMinutes: z.number().int().min(1).max(60 * 24 * 14).nullish(),
  sourceLimit: z.number().int().min(1_024).max(1_000_000), // bytes
  isPublic: z.boolean(),
  // AI_ASSISTED is canonical on problems. Accept the early prototype's
  // AI_ASSISTED_CODE spelling at the API boundary and normalize it here.
  type: z.preprocess(
    (value) => (value === 'AI_ASSISTED_CODE' ? 'AI_ASSISTED' : value),
    z.enum(['STANDARD', 'AI_ASSISTED', 'PROMPT_ENGINEERING']),
  ),
  aiSubtype: z.enum(['DEBUGGING', 'FEATURE_DEVELOPMENT']).nullish(),
  aiEnabled: z.boolean(),
  aiTokenBudget: z.number().int().min(100).max(100_000).nullish(),
  aiSystemPrompt: z.string().max(16_384).nullish(),
  aiAllowedFullCode: z.boolean(),
  starterCode: z.union([z.string(), z.record(z.string(), z.string())]).nullish(),
});

function validateAssessmentFields(data: { type?: string; aiSubtype?: string | null; aiAllowedFullCode?: boolean }, ctx: z.RefinementCtx) {
  if (data.type === 'AI_ASSISTED' && !data.aiSubtype) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiSubtype'], message: 'AI-assisted problems need DEBUGGING or FEATURE_DEVELOPMENT mode' });
  }
  if (data.type === 'PROMPT_ENGINEERING' && data.aiSubtype) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiSubtype'], message: 'Prompt engineering problems do not use an AI coding subtype' });
  }
  if (data.type !== 'AI_ASSISTED' && data.aiAllowedFullCode) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiAllowedFullCode'], message: 'Full-code assistance is only valid for AI-assisted problems' });
  }
}

export const createProblemSchema = problemFieldsSchema
  .extend({
    tags: problemFieldsSchema.shape.tags.default([]),
    examples: problemFieldsSchema.shape.examples.default([]),
    timeLimit: problemFieldsSchema.shape.timeLimit.default(1000),
    memoryLimit: problemFieldsSchema.shape.memoryLimit.default(262_144),
    sourceLimit: problemFieldsSchema.shape.sourceLimit.default(50_000),
    isPublic: problemFieldsSchema.shape.isPublic.default(false),
    type: problemFieldsSchema.shape.type.default('STANDARD'),
    aiEnabled: problemFieldsSchema.shape.aiEnabled.default(false),
    aiAllowedFullCode: problemFieldsSchema.shape.aiAllowedFullCode.default(false),
  })
  .superRefine(validateAssessmentFields);

export const updateProblemSchema = problemFieldsSchema.partial().superRefine(validateAssessmentFields).refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
);

// 100 MB per field — covers very large stress-test inputs (big arrays/graphs).
const TEST_CASE_MAX_CHARS = 100_000_000;

const testCaseFieldsSchema = z.object({
  input: z.string().max(TEST_CASE_MAX_CHARS),
  expectedOutput: z.string().max(TEST_CASE_MAX_CHARS),
  isHidden: z.boolean(),
  points: z.number().int().min(0).max(100),
  explanation: z.string().max(4_096).nullish(),
  orderIndex: z.number().int().min(0),
  evaluatorType: z.enum(['EXACT_MATCH', 'NORMALIZED_EXACT_MATCH', 'REGEX', 'JSON', 'NUMERIC']),
  evaluatorConfig: z.record(z.string(), z.unknown()).nullish(),
});

export const createTestCaseSchema = testCaseFieldsSchema.extend({
  isHidden: testCaseFieldsSchema.shape.isHidden.default(true),
  points: testCaseFieldsSchema.shape.points.default(10),
  orderIndex: testCaseFieldsSchema.shape.orderIndex.default(0),
  evaluatorType: testCaseFieldsSchema.shape.evaluatorType.default('EXACT_MATCH'),
});

export const updateTestCaseSchema = testCaseFieldsSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
);

export const bulkTestCasesSchema = z.object({
  testCases: z.array(createTestCaseSchema).min(1).max(200),
});

// Stress-test generator: a "generator" program prints one random valid input
// per run (seeded via stdin so each iteration differs), a reference
// "solution" program computes the correct output for any input. We run both
// through Judge0 `count` times and store the resulting pairs as test cases.
export const generateTestCasesSchema = z.object({
  generatorCode: z.string().min(1, 'Generator code is required').max(65_536),
  generatorLanguage: z.enum(SUPPORTED_LANGUAGES),
  solutionCode: z.string().min(1, 'Reference solution code is required').max(65_536),
  solutionLanguage: z.enum(SUPPORTED_LANGUAGES),
  count: z.number().int().min(1).max(50).default(10),
  isHidden: z.boolean().default(true),
  points: z.number().int().min(0).max(100).default(10),
});

// Solution-only generation: staff paste ONLY a reference solution and describe
// the input SHAPE declaratively (no generator program). We synthesize random
// inputs from the spec, run the solution to get expected outputs, and store the
// pairs as test cases. See utils/inputSpec.ts.
// An operand is a literal number, a big-integer-as-string (for values above
// 2^53, e.g. "1000000000000000000"), or the name of an earlier int field.
const specOperand = z.union([z.number(), z.string().trim().min(1).max(40)]);

const specFieldSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('int'),
    name: z.string().trim().max(40).optional(),
    min: specOperand,
    max: specOperand,
  }),
  z.object({
    kind: z.literal('ints'),
    count: specOperand,
    min: specOperand,
    max: specOperand,
    layout: z.enum(['lines', 'spaced']).default('lines'),
  }),
  z.object({
    kind: z.literal('string'),
    minLen: specOperand,
    maxLen: specOperand,
    alphabet: z.string().min(1).max(200),
  }),
]);

export const inputSpecSchema = z.object({
  fields: z.array(specFieldSchema).min(1, 'Add at least one input field').max(30),
});

export const generateFromSolutionSchema = z.object({
  solutionCode: z.string().min(1, 'Reference solution code is required').max(65_536),
  solutionLanguage: z.enum(SUPPORTED_LANGUAGES),
  spec: inputSpecSchema,
  count: z.number().int().min(1).max(50).default(10),
  isHidden: z.boolean().default(true),
  points: z.number().int().min(0).max(100).default(10),
});

export const previewInputSpecSchema = z.object({
  spec: inputSpecSchema,
});
