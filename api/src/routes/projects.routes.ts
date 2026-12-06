import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { requireManager, type AuthContext } from '../middleware/auth.js';
import { conflict, notFound } from '../lib/errors.js';
import {
  createProjectSchema,
  createTaskSchema,
  projectListSchema,
  projectMembersSchema,
  projectTaskListSchema,
  updateProjectSchema,
} from '../schemas/project.schema.js';
import { buildPagination } from '../schemas/common.js';
import {
  projectListInclude,
  publicUserSelect,
  serializeProjectSummary,
  serializeTask,
  taskInclude,
} from '../services/serializers.js';
import { assertProjectAvailable } from '../services/usage.service.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';

export const projectsRouter = Router();

function memberAccessFilter(auth: AuthContext): Prisma.ProjectWhereInput {
  if (auth.role !== 'MEMBER') return {};
  return {
    OR: [
      { members: { some: { userId: auth.user.id } } },
      { tasks: { some: { assigneeId: auth.user.id } } },
    ],
  };
}

async function validateOrgMembers(orgId: string, userIds: string[]): Promise<string[]> {
  const unique = [...new Set(userIds)];
  const memberships = await prisma.membership.findMany({
    where: { orgId, userId: { in: unique } },
    select: { userId: true },
  });
  if (memberships.length !== unique.length) {
    const valid = new Set(memberships.map((membership) => membership.userId));
    const invalid = unique.filter((id) => !valid.has(id));
    throw notFound(
      'One or more selected people are not members of your organization.',
      'INVALID_MEMBERS',
    );
  }
  return unique;
}

projectsRouter.get(
  '/',
  validateQuery(projectListSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { page, pageSize, search, status } = req.query as unknown as {
      page: number;
      pageSize: number;
      search?: string;
      status: 'ACTIVE' | 'ARCHIVED' | 'ALL';
    };

    const where: Prisma.ProjectWhereInput = {
      orgId: auth.organization.id,
      ...(status !== 'ALL' ? { status } : {}),
      ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      ...memberAccessFilter(auth),
    };

    const [total, projects] = await prisma.$transaction([
      prisma.project.count({ where }),
      prisma.project.findMany({
        where,
        include: projectListInclude,
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      data: projects.map(serializeProjectSummary),
      pagination: buildPagination(page, pageSize, total),
    });
  }),
);

projectsRouter.post(
  '/',
  requireManager,
  validateBody(createProjectSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { name, description, dueDate, memberIds } = req.body;

    await assertProjectAvailable(auth.organization.id, auth.plan);
    const uniqueMembers = await validateOrgMembers(auth.organization.id, [
      ...memberIds,
      auth.user.id,
    ]);

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          orgId: auth.organization.id,
          name,
          description: description ?? null,
          dueDate: dueDate ?? null,
          createdById: auth.user.id,
          members: { create: uniqueMembers.map((userId) => ({ userId })) },
        },
        include: projectListInclude,
      });

      await recordAudit(
        {
          orgId: auth.organization.id,
          actorId: auth.user.id,
          action: AUDIT_ACTIONS.PROJECT_CREATED,
          targetType: 'project',
          targetId: created.id,
          metadata: { name: created.name },
        },
        tx,
      );

      return created;
    });

    res.status(201).json({ project: serializeProjectSummary(project) });
  }),
);

projectsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        orgId: auth.organization.id,
        ...memberAccessFilter(auth),
      },
      include: {
        ...projectListInclude,
        tasks: { include: taskInclude, orderBy: { createdAt: 'desc' } },
        customers: { include: { customer: true } },
      },
    });

    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');

    const summary = serializeProjectSummary(project);
    const tasks =
      auth.role === 'MEMBER'
        ? project.tasks.filter((task) => task.assigneeId === auth.user.id)
        : project.tasks;

    res.json({
      project: {
        ...summary,
        tasks: tasks.map(serializeTask),
        customers: project.customers.map((link) => link.customer),
      },
    });
  }),
);

projectsRouter.patch(
  '/:id',
  requireManager,
  validateBody(updateProjectSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');

    const data: Prisma.ProjectUpdateInput = {};
    if (req.body.name !== undefined) data.name = req.body.name;
    if (req.body.description !== undefined) data.description = req.body.description;
    if (req.body.dueDate !== undefined) data.dueDate = req.body.dueDate;

    const updated = await prisma.project.update({
      where: { id: project.id },
      data,
      include: projectListInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.PROJECT_UPDATED,
      targetType: 'project',
      targetId: project.id,
      metadata: { fields: Object.keys(req.body) },
    });

    res.json({ project: serializeProjectSummary(updated) });
  }),
);

projectsRouter.post(
  '/:id/archive',
  requireManager,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');
    if (project.status === 'ARCHIVED') {
      throw conflict('This project is already archived.', 'PROJECT_ALREADY_ARCHIVED');
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
      include: projectListInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.PROJECT_ARCHIVED,
      targetType: 'project',
      targetId: project.id,
      metadata: { name: project.name },
    });

    res.json({ project: serializeProjectSummary(updated) });
  }),
);

projectsRouter.post(
  '/:id/restore',
  requireManager,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');
    if (project.status === 'ACTIVE') {
      throw conflict('This project is already active.', 'PROJECT_ALREADY_ACTIVE');
    }

    await assertProjectAvailable(auth.organization.id, auth.plan);

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { status: 'ACTIVE', archivedAt: null },
      include: projectListInclude,
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.PROJECT_RESTORED,
      targetType: 'project',
      targetId: project.id,
      metadata: { name: project.name },
    });

    res.json({ project: serializeProjectSummary(updated) });
  }),
);

projectsRouter.post(
  '/:id/members',
  requireManager,
  validateBody(projectMembersSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');

    const userIds = await validateOrgMembers(auth.organization.id, req.body.userIds);

    await prisma.projectMember.createMany({
      data: userIds.map((userId) => ({ projectId: project.id, userId })),
      skipDuplicates: true,
    });

    const members = await prisma.projectMember.findMany({
      where: { projectId: project.id },
      include: { user: { select: publicUserSelect } },
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.PROJECT_MEMBERS_UPDATED,
      targetType: 'project',
      targetId: project.id,
      metadata: { added: userIds },
    });

    res.json({ members: members.map((member) => member.user) });
  }),
);

projectsRouter.delete(
  '/:id/members/:userId',
  requireManager,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');

    await prisma.projectMember.deleteMany({
      where: { projectId: project.id, userId: req.params.userId },
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.PROJECT_MEMBERS_UPDATED,
      targetType: 'project',
      targetId: project.id,
      metadata: { removed: req.params.userId },
    });

    res.status(204).send();
  }),
);

projectsRouter.get(
  '/:id/tasks',
  validateQuery(projectTaskListSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        orgId: auth.organization.id,
        ...memberAccessFilter(auth),
      },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');

    const { page, pageSize, status, assigneeId } = req.query as unknown as {
      page: number;
      pageSize: number;
      status: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'ALL';
      assigneeId?: string;
    };
    const where: Prisma.TaskWhereInput = {
      orgId: auth.organization.id,
      projectId: project.id,
      ...(status !== 'ALL' ? { status } : {}),
      ...(auth.role === 'MEMBER'
        ? { assigneeId: auth.user.id }
        : assigneeId
          ? { assigneeId }
          : {}),
    };

    const [total, tasks] = await prisma.$transaction([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        include: taskInclude,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      data: tasks.map(serializeTask),
      pagination: buildPagination(page, pageSize, total),
    });
  }),
);

projectsRouter.post(
  '/:id/tasks',
  requireManager,
  validateBody(createTaskSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!project) throw notFound('Project not found.', 'PROJECT_NOT_FOUND');
    if (project.status === 'ARCHIVED') {
      throw conflict('Restore this project before adding tasks.', 'PROJECT_ARCHIVED');
    }

    const { title, description, priority, assigneeId, dueDate } = req.body;
    if (assigneeId) {
      await validateOrgMembers(auth.organization.id, [assigneeId]);
    }

    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          orgId: auth.organization.id,
          projectId: project.id,
          title,
          description: description ?? null,
          priority,
          assigneeId: assigneeId ?? null,
          dueDate: dueDate ?? null,
          createdById: auth.user.id,
        },
        include: taskInclude,
      });

      if (assigneeId) {
        await tx.projectMember.upsert({
          where: { projectId_userId: { projectId: project.id, userId: assigneeId } },
          create: { projectId: project.id, userId: assigneeId },
          update: {},
        });
      }

      await recordAudit(
        {
          orgId: auth.organization.id,
          actorId: auth.user.id,
          action: AUDIT_ACTIONS.TASK_CREATED,
          targetType: 'task',
          targetId: created.id,
          metadata: { title: created.title, projectId: project.id },
        },
        tx,
      );

      return created;
    });

    res.status(201).json({ task: serializeTask(task) });
  }),
);
