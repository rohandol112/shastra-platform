import { z } from 'zod';

// Must stay in sync with JUDGE0_LANGUAGES in judge0Service.
export const SUPPORTED_LANGUAGES = [
  'c',
  'cpp',
  'java',
  'python',
  'javascript',
  'typescript',
  'go',
  'rust',
  'csharp',
  'kotlin',
  'swift',
  'ruby',
  'php',
] as const;

export const listSubmissionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  problemId: z.string().optional(),
  contestId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  status: z.string().max(40).optional(),
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  sortBy: z.enum(['createdAt', 'time', 'memory', 'score', 'status']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createSubmissionSchema = z.object({
  problemId: z.string(),
  contestId: z.string().uuid().nullish(),
  attemptId: z.string().uuid().nullish(),
  language: z.enum(SUPPORTED_LANGUAGES),
  code: z.string().min(1, 'Code cannot be empty').max(65_536),
});

export const runCodeSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES),
  code: z.string().min(1, 'Code cannot be empty').max(65_536),
  stdin: z.string().max(65_536).default(''),
});

// Run against a problem's VISIBLE (non-hidden) sample cases — never hidden.
export const runSamplesSchema = z.object({
  problemId: z.string().min(1), // uuid or slug
  language: z.enum(SUPPORTED_LANGUAGES),
  code: z.string().min(1, 'Code cannot be empty').max(65_536),
});
