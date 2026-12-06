import { z } from 'zod';
import { paginationSchema } from './common.js';

export const customerListSchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
});

const customerFields = {
  name: z.string().trim().min(2, 'Customer name must be at least 2 characters.').max(120),
  email: z.string().trim().email('Enter a valid email address.').max(254).nullish(),
  company: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(40).nullish(),
  notes: z.string().trim().max(2000).nullish(),
  projectIds: z.array(z.string().min(1)).max(50).default([]),
};

export const createCustomerSchema = z.object(customerFields);

export const updateCustomerSchema = z
  .object({
    name: customerFields.name.optional(),
    email: customerFields.email,
    company: customerFields.company,
    phone: customerFields.phone,
    notes: customerFields.notes,
    projectIds: z.array(z.string().min(1)).max(50).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });
