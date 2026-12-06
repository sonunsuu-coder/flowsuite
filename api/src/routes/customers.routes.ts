import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { requireManager } from '../middleware/auth.js';
import { conflict, notFound } from '../lib/errors.js';
import {
  createCustomerSchema,
  customerListSchema,
  updateCustomerSchema,
} from '../schemas/customer.schema.js';
import { buildPagination } from '../schemas/common.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';

export const customersRouter = Router();

customersRouter.use(requireManager);

const customerInclude = {
  projects: {
    include: {
      project: { select: { id: true, name: true, status: true } },
    },
  },
} satisfies Prisma.CustomerInclude;

type CustomerWithProjects = Prisma.CustomerGetPayload<{ include: typeof customerInclude }>;

function serializeCustomer(customer: CustomerWithProjects) {
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    company: customer.company,
    phone: customer.phone,
    notes: customer.notes,
    status: customer.status,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
    projects: customer.projects.map((link) => link.project),
  };
}

async function validateProjects(orgId: string, projectIds: string[]): Promise<string[]> {
  const unique = [...new Set(projectIds)];
  if (!unique.length) return unique;
  const projects = await prisma.project.findMany({
    where: { id: { in: unique }, orgId },
    select: { id: true },
  });
  if (projects.length !== unique.length) {
    throw notFound(
      'One or more selected projects do not belong to your organization.',
      'INVALID_PROJECTS',
    );
  }
  return unique;
}

customersRouter.get(
  '/',
  validateQuery(customerListSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { page, pageSize, search, status } = req.query as unknown as {
      page: number;
      pageSize: number;
      search?: string;
      status: 'ACTIVE' | 'ARCHIVED' | 'ALL';
    };

    const where: Prisma.CustomerWhereInput = {
      orgId: auth.organization.id,
      ...(status !== 'ALL' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { company: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, customers] = await prisma.$transaction([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        include: customerInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      data: customers.map(serializeCustomer),
      pagination: buildPagination(page, pageSize, total),
    });
  }),
);

customersRouter.post(
  '/',
  validateBody(createCustomerSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { name, email, company, phone, notes, projectIds } = req.body;
    const validProjects = await validateProjects(auth.organization.id, projectIds);

    const customer = await prisma.customer.create({
      data: {
        orgId: auth.organization.id,
        name,
        email: email ?? null,
        company: company ?? null,
        phone: phone ?? null,
        notes: notes ?? null,
        projects: { create: validProjects.map((projectId) => ({ projectId })) },
      },
      include: customerInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.CUSTOMER_CREATED,
      targetType: 'customer',
      targetId: customer.id,
      metadata: { name: customer.name },
    });

    res.status(201).json({ customer: serializeCustomer(customer) });
  }),
);

customersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
      include: customerInclude,
    });
    if (!customer) throw notFound('Customer not found.', 'CUSTOMER_NOT_FOUND');
    res.json({ customer: serializeCustomer(customer) });
  }),
);

customersRouter.patch(
  '/:id',
  validateBody(updateCustomerSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!customer) throw notFound('Customer not found.', 'CUSTOMER_NOT_FOUND');

    const projectIds =
      req.body.projectIds !== undefined
        ? await validateProjects(auth.organization.id, req.body.projectIds)
        : undefined;

    const data: Prisma.CustomerUpdateInput = {};
    if (req.body.name !== undefined) data.name = req.body.name;
    if (req.body.email !== undefined) data.email = req.body.email;
    if (req.body.company !== undefined) data.company = req.body.company;
    if (req.body.phone !== undefined) data.phone = req.body.phone;
    if (req.body.notes !== undefined) data.notes = req.body.notes;

    const updated = await prisma.$transaction(async (tx) => {
      if (projectIds !== undefined) {
        await tx.customerProject.deleteMany({ where: { customerId: customer.id } });
        if (projectIds.length) {
          await tx.customerProject.createMany({
            data: projectIds.map((projectId) => ({ customerId: customer.id, projectId })),
          });
        }
      }

      return tx.customer.update({
        where: { id: customer.id },
        data,
        include: customerInclude,
      });
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.CUSTOMER_UPDATED,
      targetType: 'customer',
      targetId: customer.id,
      metadata: { fields: Object.keys(req.body), name: updated.name },
    });

    res.json({ customer: serializeCustomer(updated) });
  }),
);

customersRouter.post(
  '/:id/archive',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!customer) throw notFound('Customer not found.', 'CUSTOMER_NOT_FOUND');
    if (customer.status === 'ARCHIVED') {
      throw conflict('This customer is already archived.', 'CUSTOMER_ALREADY_ARCHIVED');
    }

    const updated = await prisma.customer.update({
      where: { id: customer.id },
      data: { status: 'ARCHIVED' },
      include: customerInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.CUSTOMER_ARCHIVED,
      targetType: 'customer',
      targetId: customer.id,
      metadata: { name: customer.name },
    });

    res.json({ customer: serializeCustomer(updated) });
  }),
);

customersRouter.post(
  '/:id/restore',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!customer) throw notFound('Customer not found.', 'CUSTOMER_NOT_FOUND');
    if (customer.status === 'ACTIVE') {
      throw conflict('This customer is already active.', 'CUSTOMER_ALREADY_ACTIVE');
    }

    const updated = await prisma.customer.update({
      where: { id: customer.id },
      data: { status: 'ACTIVE' },
      include: customerInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.CUSTOMER_RESTORED,
      targetType: 'customer',
      targetId: customer.id,
      metadata: { name: customer.name },
    });

    res.json({ customer: serializeCustomer(updated) });
  }),
);
