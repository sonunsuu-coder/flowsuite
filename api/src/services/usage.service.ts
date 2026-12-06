import type { Prisma, Plan, Subscription } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError, planLimit } from '../lib/errors.js';
import { FREE_PLAN_KEY } from '../lib/plans.js';
import { cacheGet, cacheIncr } from '../lib/cache.js';

export interface UsageMetric {
  used: number;
  limit: number | null;
  percent: number | null;
}

export interface OrgUsage {
  seats: UsageMetric;
  projects: UsageMetric;
  apiRequests: UsageMetric;
}

export function periodKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function secondsUntilNextMonth(now = new Date()): number {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000));
}

function metric(used: number, limit: number | null): UsageMetric {
  return {
    used,
    limit,
    percent: limit === null ? null : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100)),
  };
}

export async function getApiRequestsUsed(orgId: string): Promise<number> {
  const cached = await cacheGet(`usage:api:${orgId}:${periodKey()}`);
  if (cached !== null) return cached;

  const counter = await prisma.usageCounter.findUnique({
    where: { orgId_period: { orgId, period: periodKey() } },
  });
  return counter?.apiRequests ?? 0;
}

export async function getOrgUsage(orgId: string, plan: Plan): Promise<OrgUsage> {
  const [members, invites, projects, apiRequests] = await Promise.all([
    prisma.membership.count({ where: { orgId } }),
    prisma.invite.count({
      where: { orgId, acceptedAt: null, expiresAt: { gt: new Date() } },
    }),
    prisma.project.count({ where: { orgId, status: 'ACTIVE' } }),
    getApiRequestsUsed(orgId),
  ]);

  return {
    seats: metric(members, plan.seatLimit),
    projects: metric(projects, plan.projectLimit),
    apiRequests: metric(apiRequests, plan.apiRequestLimit),
  };
}

export function assertCanInviteSeat(plan: Plan, members: number, pendingInvites: number): void {
  if (plan.seatLimit !== null && members + pendingInvites >= plan.seatLimit) {
    throw planLimit(
      `Your ${plan.name} plan includes ${plan.seatLimit} seats. Upgrade your plan to invite more people.`,
      { resource: 'seats', limit: plan.seatLimit, used: members + pendingInvites },
    );
  }
}

export async function assertSeatAvailable(orgId: string, plan: Plan): Promise<void> {
  const [members, invites] = await Promise.all([
    prisma.membership.count({ where: { orgId } }),
    prisma.invite.count({
      where: { orgId, acceptedAt: null, expiresAt: { gt: new Date() } },
    }),
  ]);
  assertCanInviteSeat(plan, members, invites);
}

export async function assertMemberSeatAvailable(orgId: string, plan: Plan): Promise<void> {
  if (plan.seatLimit === null) return;
  const members = await prisma.membership.count({ where: { orgId } });
  if (members + 1 > plan.seatLimit) {
    throw planLimit(
      `Your ${plan.name} plan includes ${plan.seatLimit} seats. Upgrade your plan to add another member.`,
      { resource: 'seats', limit: plan.seatLimit, used: members },
    );
  }
}

export async function assertProjectAvailable(orgId: string, plan: Plan): Promise<void> {
  if (plan.projectLimit === null) return;
  const projects = await prisma.project.count({ where: { orgId, status: 'ACTIVE' } });
  if (projects >= plan.projectLimit) {
    throw planLimit(
      `Your ${plan.name} plan allows ${plan.projectLimit} active projects. Upgrade your plan or archive a project to create another.`,
      { resource: 'projects', limit: plan.projectLimit, used: projects },
    );
  }
}

export async function assertPlanFitsUsage(orgId: string, plan: Plan): Promise<void> {
  const [members, projects] = await Promise.all([
    prisma.membership.count({ where: { orgId } }),
    prisma.project.count({ where: { orgId, status: 'ACTIVE' } }),
  ]);

  if (plan.seatLimit !== null && members > plan.seatLimit) {
    throw new AppError(
      409,
      'PLAN_DOWNGRADE_BLOCKED',
      `You have ${members} members but the ${plan.name} plan only allows ${plan.seatLimit}. Remove members before downgrading.`,
      { resource: 'seats', used: members, limit: plan.seatLimit },
    );
  }

  if (plan.projectLimit !== null && projects > plan.projectLimit) {
    throw new AppError(
      409,
      'PLAN_DOWNGRADE_BLOCKED',
      `You have ${projects} active projects but the ${plan.name} plan only allows ${plan.projectLimit}. Archive projects before downgrading.`,
      { resource: 'projects', used: projects, limit: plan.projectLimit },
    );
  }
}

export async function incrementApiUsage(orgId: string, plan: Plan): Promise<number> {
  const key = `usage:api:${orgId}:${periodKey()}`;
  const result = await cacheIncr(key, secondsUntilNextMonth());

  if (result.backend === 'memory') {
    const counter = await prisma.usageCounter.upsert({
      where: { orgId_period: { orgId, period: periodKey() } },
      create: { orgId, period: periodKey(), apiRequests: 1 },
      update: { apiRequests: { increment: 1 } },
    });
    if (counter.apiRequests > plan.apiRequestLimit) {
      throw new AppError(
        429,
        'API_LIMIT_EXCEEDED',
        `Your ${plan.name} plan includes ${plan.apiRequestLimit.toLocaleString()} API requests per month. Upgrade your plan to continue.`,
        { resource: 'apiRequests', limit: plan.apiRequestLimit, used: counter.apiRequests },
      );
    }
    return counter.apiRequests;
  }

  if (result.value > plan.apiRequestLimit) {
    throw new AppError(
      429,
      'API_LIMIT_EXCEEDED',
      `Your ${plan.name} plan includes ${plan.apiRequestLimit.toLocaleString()} API requests per month. Upgrade your plan to continue.`,
      { resource: 'apiRequests', limit: plan.apiRequestLimit, used: result.value },
    );
  }

  return result.value;
}

export async function resetApiUsage(orgId: string): Promise<void> {
  await prisma.usageCounter.deleteMany({ where: { orgId, period: periodKey() } });
}

export function planLimitDetails(plan: Plan) {
  return {
    seatLimit: plan.seatLimit,
    projectLimit: plan.projectLimit,
    apiRequestLimit: plan.apiRequestLimit,
  };
}

export type SubscriptionWithPlan = Subscription & { plan: Plan };
export type PlanRecord = Prisma.PlanGetPayload<Record<string, never>>;
