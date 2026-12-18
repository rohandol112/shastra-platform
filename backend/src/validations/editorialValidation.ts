import { z } from 'zod';

export const listEditorialsQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  problemId: z.string().uuid().optional(),
  isPublished: z.coerce.boolean().optional(),
  search: z.string().optional(),
});

export const createEditorialSchema = z.object({
  problemId: z.string().uuid(),
  content: z.string().min(1),
  isPublished: z.boolean().default(false),
  videoUrl: z.string().url().optional().or(z.literal('')),
});
