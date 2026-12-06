import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody } from '../middleware/validate.js';
import { requireManager } from '../middleware/auth.js';
import { forbidden, notFound } from '../lib/errors.js';
import { updateTaskSchema } from '../schemas/project.schema.js';
import { serializeTask, taskInclude } from '../services/serializers.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';

export const tasksRouter = Router();

tasksRouter.patch(
  '/:id',
  validateBody(updateTaskSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const task = await prisma.task.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!task) throw notFound('Task not found.', 'TASK_NOT_FOUND');

    const fields = Object.keys(req.body);

    if (auth.role === 'MEMBER') {
      if (task.assigneeId !== auth.user.id) {
        throw forbidden('You can only update tasks assigned to you.', 'TASK_NOT_ASSIGNED');
      }
      if (fields.some((field) => field !== 'status')) {
        throw forbidden('You can only change the status of your own tasks.', 'TASK_FIELD_FORBIDDEN');
      }
    }

    const data: Prisma.TaskUpdateInput = {};
    if (req.body.title !== undefined) data.title = req.body.title;
    if (req.body.description !== undefined) data.description = req.body.description;
    if (req.body.priority !== undefined) data.priority = req.body.priority;
    if (req.body.dueDate !== undefined) data.dueDate = req.body.dueDate;

    if (req.body.status !== undefined) {
      data.status = req.body.status;
      data.completedAt = req.body.status === 'DONE' ? new Date() : null;
    }

    if (req.body.assigneeId !== undefined) {
      if (req.body.assigneeId === null) {
        data.assignee = { disconnect: true };
      } else {
        const membership = await prisma.membership.findFirst({
          where: { orgId: auth.organization.id, userId: req.body.assigneeId },
        });
        if (!membership) {
          throw notFound('The selected assignee is not a member of your organization.', 'INVALID_ASSIGNEE');
        }
        data.assignee = { connect: { id: req.body.assigneeId } };
        await prisma.projectMember.upsert({
          where: { projectId_userId: { projectId: task.projectId, userId: req.body.assigneeId } },
          create: { projectId: task.projectId, userId: req.body.assigneeId },
          update: {},
        });
      }
    }

    const updated = await prisma.task.update({
      where: { id: task.id },
      data,
      include: taskInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.TASK_UPDATED,
      targetType: 'task',
      targetId: task.id,
      metadata: { fields, projectId: task.projectId, title: updated.title },
    });

    res.json({ task: serializeTask(updated) });
  }),
);

tasksRouter.delete(
  '/:id',
  requireManager,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const task = await prisma.task.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!task) throw notFound('Task not found.', 'TASK_NOT_FOUND');

    await prisma.task.delete({ where: { id: task.id } });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.TASK_DELETED,
      targetType: 'task',
      targetId: task.id,
      metadata: { title: task.title, projectId: task.projectId },
    });

    res.status(204).send();
  }),
);
