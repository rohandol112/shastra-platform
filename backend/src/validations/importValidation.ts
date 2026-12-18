import { z } from 'zod';

const problemTypeSchema = z.preprocess(
  (value) => (value === 'AI_ASSISTED_CODE' ? 'AI_ASSISTED' : value),
  z.enum(['STANDARD', 'AI_ASSISTED', 'PROMPT_ENGINEERING']),
);

const starterCodeSchema = z.union([
  z.string().max(65_536),
  z.record(z.string().trim().min(1).max(80), z.string().max(65_536)).refine(
    (value) => Object.keys(value).length <= 50,
    'Starter code may contain at most 50 language entries',
  ),
]).nullish();

const assessmentSchema = z.object({
  type: problemTypeSchema.optional(),
  aiSubtype: z.enum(['DEBUGGING', 'FEATURE_DEVELOPMENT']).nullish(),
  aiEnabled: z.boolean().optional(),
  aiTokenBudget: z.number().int().min(100).max(100_000).nullish(),
  aiSystemPrompt: z.string().max(16_384).nullish(),
  aiAllowedFullCode: z.boolean().optional(),
  starterCode: starterCodeSchema,
}).partial();

const evaluatorTypeSchema = z.enum(['EXACT_MATCH', 'NORMALIZED_EXACT_MATCH', 'REGEX', 'JSON', 'NUMERIC']);

const normalizedTestCaseSchema = z.object({
  // Same 100 MB ceiling as createTestCaseSchema — keep the two in sync.
  input: z.string().max(100_000_000),
  expectedOutput: z.string().max(100_000_000),
  isHidden: z.boolean().default(true),
  points: z.number().int().min(0).max(100).default(10),
  explanation: z.string().max(4_096).nullish(),
  orderIndex: z.number().int().min(0).optional(),
  evaluatorType: evaluatorTypeSchema.default('EXACT_MATCH'),
  evaluatorConfig: z.record(z.string(), z.unknown()).nullish(),
});

function validateAssessmentFields(data: {
  type?: string;
  aiSubtype?: string | null;
  aiAllowedFullCode?: boolean;
  assessment?: z.infer<typeof assessmentSchema>;
}, ctx: z.RefinementCtx) {
  const assessment = data.assessment || {};
  const type = data.type ?? assessment.type ?? 'STANDARD';
  const aiSubtype = data.aiSubtype !== undefined ? data.aiSubtype : assessment.aiSubtype;
  const aiAllowedFullCode = data.aiAllowedFullCode ?? assessment.aiAllowedFullCode ?? false;

  if (type === 'AI_ASSISTED' && !aiSubtype) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiSubtype'], message: 'AI-assisted imports need DEBUGGING or FEATURE_DEVELOPMENT mode' });
  }
  if (type === 'PROMPT_ENGINEERING' && aiSubtype) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiSubtype'], message: 'Prompt engineering imports do not use an AI coding subtype' });
  }
  if (type !== 'AI_ASSISTED' && aiAllowedFullCode) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiAllowedFullCode'], message: 'Full-code assistance is only valid for AI-assisted imports' });
  }
}

const normalizedProblemBaseSchema = z.object({
  // `format` is accepted on each item as well as on the package wrapper so a
  // copied single-problem template remains self-describing.
  format: z.literal('shastra.problem.v1').optional(),
  title: z.string().trim().min(1).max(255),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/)
    .max(255)
    .optional(),
  statement: z.string().trim().min(1).max(131_072),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM'),
  tags: z.array(z.string().trim().max(50)).max(10).default([]),
  inputFormat: z.string().max(16_384).nullish(),
  outputFormat: z.string().max(16_384).nullish(),
  constraints: z.string().max(16_384).nullish(),
  solutionApproach: z.string().max(65_536).nullish(),
  examples: z
    .array(z.object({ input: z.string(), output: z.string(), explanation: z.string().nullish() }))
    .max(10)
    .default([]),
  hints: z.string().max(16_384).nullish(),
  timeLimit: z.number().int().min(100).max(15_000).default(1000), // ms
  memoryLimit: z.number().int().min(16_384).max(1_048_576).default(262_144), // KB
  questionTimeLimitMinutes: z.number().int().min(1).max(20_160).nullish(),
  sourceLimit: z.number().int().min(1_024).max(1_000_000).default(50_000),
  source: z.enum(['leetcode', 'codeforces', 'custom']).default('custom'),
  sourceUrl: z.string().url().nullish(),
  // Flat fields keep imports backwards compatible. New packages may put them
  // under `assessment` so all assessment types share one stable shape.
  type: problemTypeSchema.optional(),
  aiSubtype: z.enum(['DEBUGGING', 'FEATURE_DEVELOPMENT']).nullish(),
  aiEnabled: z.boolean().optional(),
  aiTokenBudget: z.number().int().min(100).max(100_000).nullish(),
  aiSystemPrompt: z.string().max(16_384).nullish(),
  aiAllowedFullCode: z.boolean().optional(),
  starterCode: starterCodeSchema,
  assessment: assessmentSchema.optional(),
  testCases: z.array(normalizedTestCaseSchema).max(200).default([]),
});

// Normalized problem format every import source is converted into.
// The external bridge API (LeetCode/Codeforces scraper — plugged in via
// PROBLEM_IMPORT_API_URL) must return problems in exactly this shape.
export const normalizedProblemSchema = normalizedProblemBaseSchema
  .superRefine(validateAssessmentFields)
  .transform(({ format: _format, assessment, ...flat }) => ({
    ...flat,
    type: flat.type ?? assessment?.type ?? 'STANDARD',
    aiSubtype: flat.aiSubtype !== undefined ? flat.aiSubtype : assessment?.aiSubtype,
    aiEnabled: flat.aiEnabled !== undefined ? flat.aiEnabled : assessment?.aiEnabled,
    aiTokenBudget: flat.aiTokenBudget !== undefined ? flat.aiTokenBudget : assessment?.aiTokenBudget,
    aiSystemPrompt: flat.aiSystemPrompt !== undefined ? flat.aiSystemPrompt : assessment?.aiSystemPrompt,
    aiAllowedFullCode: flat.aiAllowedFullCode !== undefined ? flat.aiAllowedFullCode : assessment?.aiAllowedFullCode,
    starterCode: flat.starterCode !== undefined ? flat.starterCode : assessment?.starterCode,
  }));

type NormalizedProblemOutput = z.infer<typeof normalizedProblemSchema>;
// External bridge adapters historically returned only the core problem
// fields. Keep the assessment additions optional at their TypeScript boundary
// while the schema still supplies STANDARD defaults for new imports.
export type NormalizedProblem = Omit<
  NormalizedProblemOutput,
  'type' | 'aiSubtype' | 'aiEnabled' | 'aiTokenBudget' | 'aiSystemPrompt' | 'aiAllowedFullCode' | 'starterCode' | 'sourceLimit'
> & Partial<Pick<
  NormalizedProblemOutput,
  'type' | 'aiSubtype' | 'aiEnabled' | 'aiTokenBudget' | 'aiSystemPrompt' | 'aiAllowedFullCode' | 'starterCode' | 'sourceLimit'
>>;

export const importProblemsSchema = z.object({
  format: z.literal('shastra.problem.v1').optional(),
  problems: z.array(normalizedProblemSchema).min(1).max(100),
  // Imports land as drafts by default so staff can review before publishing.
  publish: z.boolean().default(false),
});

export const importFetchSchema = z.object({
  source: z.enum(['leetcode', 'codeforces']),
  // Slugs (leetcode: "two-sum") or ids (codeforces: "1850A")
  refs: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
  publish: z.boolean().default(false),
});
