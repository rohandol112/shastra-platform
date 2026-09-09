import { z } from 'zod';

export const createCollegeSchema = z.object({
  name: z.string().trim().min(2).max(255),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Code may only contain lowercase letters, numbers and hyphens')
    .min(2)
    .max(50),
});

export const createStaffSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(128),
  role: z.enum(['TEACHER', 'COLLEGE_ADMIN']),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
});

const studentSchema = z.object({
  uid: z.string().trim().min(1).max(64),
  firstName: z.string().trim().max(100).nullish(),
  lastName: z.string().trim().max(100).nullish(),
  email: z.string().trim().toLowerCase().email().nullish(),
  phone: z.string().trim().max(20).nullish(),
});

// Teacher/college-admin bulk student import. One shared password for the
// whole batch (the MVP flow: teacher sets it, students change it later).
export const bulkStudentsSchema = z.object({
  collegeId: z.string().uuid().optional(), // super admin only; staff use their own college
  password: z.string().min(6).max(128),
  students: z.array(studentSchema).min(1).max(10_000),
});

export const listStudentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  collegeId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
});
