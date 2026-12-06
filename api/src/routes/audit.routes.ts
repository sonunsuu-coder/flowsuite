import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateQuery } from '../middleware/validate.js';
import { requireAdmin } from '../middleware/auth.js';
import { paginationSchema, buildPagination } from '../schemas/common.js';

export const auditRouter = Router();

auditRouter.use(requireAdmin);

const auditQuerySchema = paginationSchema.extend({
  action: z.string().trim().max(80).optional(),
  actorId: z.string().trim().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

auditRouter.get(
  '/',
  validateQuery(auditQuerySchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { page, pageSize, action, actorId, from, to } = req.query as unknown as {
      page: number;
      pageSize: number;
      action?: string;
      actorId?: string;
      from?: Date;
      to?: Date;
    };

    const where: Prisma.AuditLogWhereInput = {
      orgId: auth.organization.id,
      ...(action ? { action: { startsWith: action } } : {}),
      ...(actorId ? { actorId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            },
          }
        : {}),
    };

    const [total, logs] = await prisma.$transaction([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      data: logs.map((log) => ({
        id: log.id,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        metadata: log.metadata,
        createdAt: log.createdAt,
        actor: log.actor,
      })),
      pagination: buildPagination(page, pageSize, total),
    });
  }),
);
