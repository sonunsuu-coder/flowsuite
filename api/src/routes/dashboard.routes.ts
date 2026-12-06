import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { requireManager, type AuthContext } from '../middleware/auth.js';
import { getOrgUsage } from '../services/usage.service.js';
import { hasEntitlement, planSummary, requireEntitlement } from '../services/plan.service.js';
import { ENTITLEMENTS } from '../lib/plans.js';
import { serializeSubscription } from '../services/session.service.js';
import {
  projectListInclude,
  serializeProjectSummary,
  serializeTask,
  taskInclude,
} from '../services/serializers.js';

export const dashboardRouter = Router();

function projectAccess(auth: AuthContext): Prisma.ProjectWhereInput {
  if (auth.role !== 'MEMBER') return {};
  return {
    OR: [
      { members: { some: { userId: auth.user.id } } },
      { tasks: { some: { assigneeId: auth.user.id } } },
    ],
  };
}

dashboardRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const orgId = auth.organization.id;
    const isMember = auth.role === 'MEMBER';

    const taskScope: Prisma.TaskWhereInput = {
      orgId,
      ...(isMember ? { assigneeId: auth.user.id } : {}),
    };

    const soon = new Date();
    soon.setDate(soon.getDate() + 7);

    const [
      usage,
      memberCount,
      projectCount,
      customerCount,
      taskTotal,
      taskDone,
      tasksDueSoon,
      statusGroups,
      recentProjects,
      myTasks,
      recentActivity,
    ] = await Promise.all([
      getOrgUsage(orgId, auth.plan),
      prisma.membership.count({ where: { orgId } }),
      prisma.project.count({
        where: { orgId, status: 'ACTIVE', ...projectAccess(auth) },
      }),
      isMember ? Promise.resolve(0) : prisma.customer.count({ where: { orgId, status: 'ACTIVE' } }),
      prisma.task.count({ where: taskScope }),
      prisma.task.count({ where: { ...taskScope, status: 'DONE' } }),
      prisma.task.count({
        where: {
          ...taskScope,
          status: { not: 'DONE' },
          dueDate: { not: null, lte: soon },
        },
      }),
      prisma.task.groupBy({
        by: ['status'],
        where: taskScope,
        _count: { _all: true },
      }),
      prisma.project.findMany({
        where: { orgId, status: 'ACTIVE', ...projectAccess(auth) },
        include: projectListInclude,
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
      prisma.task.findMany({
        where: { ...taskScope, status: { not: 'DONE' } },
        include: taskInclude,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        take: 6,
      }),
      isMember
        ? Promise.resolve([])
        : prisma.auditLog.findMany({
            where: { orgId },
            include: { actor: { select: { id: true, name: true, email: true } } },
            orderBy: { createdAt: 'desc' },
            take: 6,
          }),
    ]);

    const breakdown = ['TODO', 'IN_PROGRESS', 'DONE'].map((status) => ({
      status,
      count: statusGroups.find((group) => group.status === status)?._count._all ?? 0,
    }));

    res.json({
      plan: planSummary(auth.plan),
      subscription: serializeSubscription(auth.subscription),
      usage,
      role: auth.role,
      advancedAnalytics:
        auth.role !== 'MEMBER' && hasEntitlement(auth.plan, ENTITLEMENTS.ADVANCED_ANALYTICS),
      counts: {
        members: memberCount,
        activeProjects: projectCount,
        customers: customerCount,
        tasks: taskTotal,
        tasksDone: taskDone,
        tasksDueSoon,
      },
      taskBreakdown: breakdown,
      recentProjects: recentProjects.map(serializeProjectSummary),
      myTasks: myTasks
        .sort((a, b) => {
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          return a.dueDate.getTime() - b.dueDate.getTime();
        })
        .map(serializeTask),
      recentActivity,
    });
  }),
);

dashboardRouter.get(
  '/analytics',
  requireManager,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    requireEntitlement(auth.plan, ENTITLEMENTS.ADVANCED_ANALYTICS);
    const orgId = auth.organization.id;

    const sixWeeksAgo = new Date();
    sixWeeksAgo.setHours(0, 0, 0, 0);
    sixWeeksAgo.setDate(sixWeeksAgo.getDate() - 41);

    const [statusGroups, priorityGroups, projects, completedTasks] = await Promise.all([
      prisma.task.groupBy({ by: ['status'], where: { orgId }, _count: { _all: true } }),
      prisma.task.groupBy({ by: ['priority'], where: { orgId }, _count: { _all: true } }),
      prisma.project.findMany({
        where: { orgId, status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          tasks: { select: { status: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
      prisma.task.findMany({
        where: { orgId, status: 'DONE', completedAt: { gte: sixWeeksAgo } },
        select: { completedAt: true },
      }),
    ]);

    const weeks = Array.from({ length: 6 }, (_, index) => {
      const start = new Date(sixWeeksAgo);
      start.setDate(start.getDate() + index * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return {
        label: start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        start,
        end,
        completed: 0,
      };
    });

    for (const task of completedTasks) {
      if (!task.completedAt) continue;
      const week = weeks.find(
        (bucket) => task.completedAt! >= bucket.start && task.completedAt! < bucket.end,
      );
      if (week) week.completed += 1;
    }

    res.json({
      tasksByStatus: ['TODO', 'IN_PROGRESS', 'DONE'].map((status) => ({
        status,
        count: statusGroups.find((group) => group.status === status)?._count._all ?? 0,
      })),
      tasksByPriority: ['LOW', 'MEDIUM', 'HIGH'].map((priority) => ({
        priority,
        count: priorityGroups.find((group) => group.priority === priority)?._count._all ?? 0,
      })),
      projectProgress: projects.map((project) => ({
        name: project.name,
        done: project.tasks.filter((task) => task.status === 'DONE').length,
        open: project.tasks.filter((task) => task.status !== 'DONE').length,
      })),
      throughput: weeks.map((week) => ({ label: week.label, completed: week.completed })),
    });
  }),
);
