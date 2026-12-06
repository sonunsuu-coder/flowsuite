import type { Plan } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ENTITLEMENTS, FREE_PLAN_KEY, type Entitlement } from '../lib/plans.js';
import { AppError, notFound } from '../lib/errors.js';

export async function getPlanByKey(key: string): Promise<Plan> {
  const plan = await prisma.plan.findUnique({ where: { key } });
  if (!plan) throw notFound('Plan not found.', 'PLAN_NOT_FOUND');
  return plan;
}

export async function getPublicPlans(): Promise<Plan[]> {
  return prisma.plan.findMany({
    where: { isPublic: true },
    orderBy: { sortOrder: 'asc' },
  });
}

export function hasEntitlement(plan: Plan, entitlement: Entitlement | string): boolean {
  return plan.entitlements.includes(entitlement);
}

export function requireEntitlement(plan: Plan, entitlement: Entitlement | string): void {
  if (!hasEntitlement(plan, entitlement)) {
    throw new AppError(
      403,
      'FEATURE_NOT_AVAILABLE',
      `This feature requires the Professional plan. Upgrade to unlock ${formatEntitlement(entitlement)}.`,
      { entitlement, plan: plan.key },
    );
  }
}

export function formatEntitlement(entitlement: string): string {
  return entitlement
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function planSummary(plan: Plan) {
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    priceCents: plan.priceCents,
    currency: plan.currency,
    seatLimit: plan.seatLimit,
    projectLimit: plan.projectLimit,
    apiRequestLimit: plan.apiRequestLimit,
    entitlements: plan.entitlements,
    sortOrder: plan.sortOrder,
  };
}

export { ENTITLEMENTS, FREE_PLAN_KEY };
