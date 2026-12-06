import { z } from 'zod';
import { emailSchema, nameSchema, passwordSchema } from './common.js';

export const registerSchema = z.object({
  name: nameSchema,
  orgName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters.')
    .max(80, 'Organization name must be at most 80 characters.'),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.'),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, 'Reset token is invalid.'),
  password: passwordSchema,
});
