import type { AuditLog, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export const AUDIT_ACTIONS = {
  ORGANIZATION_CREATED: 'organization.created',
  MEMBER_INVITED: 'member.invited',
  INVITE_REVOKED: 'invite.revoked',
  INVITE_ACCEPTED: 'invite.accepted',
  MEMBER_ROLE_CHANGED: 'member.role_changed',
  MEMBER_REMOVED: 'member.removed',
  PROJECT_CREATED: 'project.created',
  PROJECT_UPDATED: 'project.updated',
  PROJECT_ARCHIVED: 'project.archived',
  PROJECT_RESTORED: 'project.restored',
  PROJECT_MEMBERS_UPDATED: 'project.members_updated',
  TASK_CREATED: 'task.created',
  TASK_UPDATED: 'task.updated',
  TASK_DELETED: 'task.deleted',
  CUSTOMER_CREATED: 'customer.created',
  CUSTOMER_UPDATED: 'customer.updated',
  CUSTOMER_ARCHIVED: 'customer.archived',
  CUSTOMER_RESTORED: 'customer.restored',
  PLAN_CHANGED: 'billing.plan_changed',
  SUBSCRIPTION_UPDATED: 'billing.subscription_updated',
  ORGANIZATION_UPDATED: 'organization.updated',
  PASSWORD_RESET: 'auth.password_reset',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

interface AuditInput {
  orgId: string;
  actorId?: string | null;
  action: AuditAction;
  targetType: string;
  targetId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export async function recordAudit(input: AuditInput, tx: Prisma.TransactionClient = prisma): Promise<AuditLog> {
  return tx.auditLog.create({
    data: {
      orgId: input.orgId,
      actorId: input.actorId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: input.metadata,
    },
  });
}
