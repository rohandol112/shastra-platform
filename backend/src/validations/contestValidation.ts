import { z } from 'zod';

export const CONTEST_TYPES = ['PUBLIC', 'PRIVATE', 'COLLEGE'] as const;
export const CONTEST_STATUSES = ['DRAFT', 'SCHEDULED', 'RUNNING', 'ENDED', 'CANCELLED'] as const;

export const listContestsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(CONTEST_STATUSES).optional(),
  type: z.enum(CONTEST_TYPES).optional(),
  search: z.string().max(100).optional(),
  sortBy: z.enum(['createdAt', 'startTime', 'endTime', 'title']).default('startTime'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createContestSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers and hyphens')
      .max(255)
      .optional(),
    description: z.string().trim().max(16_384).default(''),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    // Minutes. Derived from start/end when the client omits it.
    duration: z.number().int().min(5).max(60 * 24 * 14).optional(),
    type: z.enum(CONTEST_TYPES).default('PUBLIC'),
    rules: z.string().max(16_384).nullish(),
    prizes: z.string().max(16_384).nullish(),
    maxParticipants: z.number().int().min(1).max(1_000_000).nullish(),
    registrationDeadline: z.coerce.date().nullish(),
    isPublic: z.boolean().default(true),
  })
  .refine((d) => d.endTime > d.startTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  })
  .refine((d) => !d.registrationDeadline || d.registrationDeadline <= d.startTime, {
    message: 'Registration deadline must be before the contest starts',
    path: ['registrationDeadline'],
  });

export const updateContestSchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/)
      .max(255)
      .optional(),
    description: z.string().trim().max(16_384).optional(),
    startTime: z.coerce.date().optional(),
    endTime: z.coerce.date().optional(),
    duration: z.number().int().min(5).optional(),
    type: z.enum(CONTEST_TYPES).optional(),
    rules: z.string().max(16_384).nullish(),
    prizes: z.string().max(16_384).nullish(),
    maxParticipants: z.number().int().min(1).nullish(),
    registrationDeadline: z.coerce.date().nullish(),
    isPublic: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'At least one field must be provided' });

export const updateContestStatusSchema = z.object({
  status: z.enum(CONTEST_STATUSES),
});

export const addProblemToContestSchema = z.object({
  problemId: z.string().uuid(),
  points: z.number().int().min(0).max(1000).default(100),
  bonusPoints: z.number().int().min(0).max(500).default(0),
  orderIndex: z.number().int().min(0).default(0),
  questionTimeLimitMinutes: z.number().int().min(1).max(60 * 24 * 14).nullish(),
});
