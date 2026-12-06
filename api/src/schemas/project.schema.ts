import { z } from 'zod';
import { optionalDateSchema, paginationSchema } from './common.js';

export const projectListSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name must be at least 2 characters.').max(100),
  description: z.string().trim().max(2000).nullish(),
  dueDate: optionalDateSchema,
  memberIds: z.array(z.string().min(1)).max(50).default([]),
});

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(2000).nullish(),
    dueDate: optionalDateSchema,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const projectMembersSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(50),
});

export const projectTaskListSchema = paginationSchema.extend({
  status: z.enum(['TODO', 'IN_PROGRESS', 'DONE', 'ALL']).default('ALL'),
  assigneeId: z.string().min(1).optional(),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(2, 'Task title must be at least 2 characters.').max(160),
  description: z.string().trim().max(4000).nullish(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  assigneeId: z.string().min(1).nullish(),
  dueDate: optionalDateSchema,
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(4000).nullish(),
    status: z.enum(['TODO', 'IN_PROGRESS', 'DONE']).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
    assigneeId: z.string().min(1).nullish(),
    dueDate: optionalDateSchema,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });
