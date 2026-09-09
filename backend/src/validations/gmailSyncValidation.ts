import { z } from 'zod';

export const listEmailsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  isRelevant: z.enum(['true', 'false']).optional(),
  parsed: z.enum(['true', 'false']).optional(),
});

export const listEventsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  synced: z.enum(['true', 'false']).optional(),
  upcoming: z.enum(['true', 'false']).default('true'),
});

export const oauthCallbackSchema = z.object({
  code: z.string().min(1, 'Authorization code is required'),
  // Carries the platform userId across Google's redirect (which strips the
  // Authorization header), or the literal 'public_login' for a signed-out user.
  state: z.string().optional(),
  scope: z.string().optional(),
  authuser: z.string().optional(),
  hd: z.string().optional(),
  prompt: z.string().optional(),
});
