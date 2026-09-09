import { z } from 'zod';

// The frontend sends { identifier, password } where identifier can be an
// email, username or phone. Explicit fields are also accepted for backwards
// compatibility with older clients.
export const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().optional(),
    username: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    password: z.string().min(1),
  })
  .refine((data) => data.identifier || data.email || data.username || data.phone, {
    message: 'Identifier (email, username or phone) is required',
    path: ['identifier'],
  });

export const registerSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(30)
      .regex(/^[a-z0-9]+$/i, 'Username may only contain letters and numbers')
      .optional(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128)
      .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, 'Password must contain uppercase, lowercase and a number'),
    confirmPassword: z.string().optional(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{1,14}$/, 'Phone must be in E.164 format')
      .optional(),
  })
  .refine((data) => data.confirmPassword === undefined || data.confirmPassword === data.password, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  });

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128)
      .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, 'Password must contain uppercase, lowercase and a number'),
    confirmNewPassword: z.string().optional(),
  })
  .refine((d) => d.confirmNewPassword === undefined || d.confirmNewPassword === d.newPassword, {
    message: "Passwords don't match",
    path: ['confirmNewPassword'],
  });
