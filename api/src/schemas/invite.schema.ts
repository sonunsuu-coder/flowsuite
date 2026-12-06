import { z } from 'zod';
import { emailSchema, nameSchema, passwordSchema } from './common.js';

export const acceptInviteSchema = z.object({
  name: nameSchema.optional(),
  password: passwordSchema.optional(),
});

export const inviteParamsSchema = z.object({
  token: z.string().min(10),
});

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type InviteParams = z.infer<typeof inviteParamsSchema>;

export const createInviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['ADMIN', 'MANAGER', 'MEMBER']).default('MEMBER'),
});
