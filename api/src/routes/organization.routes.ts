import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody } from '../middleware/validate.js';
import { requireAdmin, requireOwner } from '../middleware/auth.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { createInviteSchema } from '../schemas/invite.schema.js';
import { assertSeatAvailable, getOrgUsage } from '../services/usage.service.js';
import { planSummary } from '../services/plan.service.js';
import { serializeSubscription } from '../services/session.service.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import { createOpaqueToken } from '../lib/jwt.js';
import { env } from '../config/env.js';
import { clearRefreshCookie } from '../lib/cookies.js';

export const organizationRouter = Router();

const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const updateRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'MEMBER']),
});

const deleteOrganizationSchema = z.object({
  confirmName: z.string(),
});

organizationRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const [usage, memberCount, projectCount, customerCount] = await Promise.all([
      getOrgUsage(auth.organization.id, auth.plan),
      prisma.membership.count({ where: { orgId: auth.organization.id } }),
      prisma.project.count({ where: { orgId: auth.organization.id, status: 'ACTIVE' } }),
      prisma.customer.count({ where: { orgId: auth.organization.id, status: 'ACTIVE' } }),
    ]);

    res.json({
      organization: auth.organization,
      role: auth.role,
      plan: planSummary(auth.plan),
      subscription: serializeSubscription(auth.subscription),
      usage,
      counts: { members: memberCount, projects: projectCount, customers: customerCount },
    });
  }),
);

organizationRouter.patch(
  '/',
  requireAdmin,
  validateBody(updateOrganizationSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const organization = await prisma.organization.update({
      where: { id: auth.organization.id },
      data: { name: req.body.name },
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.ORGANIZATION_UPDATED,
      targetType: 'organization',
      targetId: organization.id,
      metadata: { name: organization.name },
    });

    res.json({ organization });
  }),
);

organizationRouter.delete(
  '/',
  requireOwner,
  validateBody(deleteOrganizationSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    if (req.body.confirmName !== auth.organization.name) {
      throw conflict(
        'Type the organization name exactly to confirm deletion.',
        'CONFIRMATION_MISMATCH',
      );
    }

    await prisma.organization.delete({ where: { id: auth.organization.id } });
    clearRefreshCookie(res);
    res.status(204).send();
  }),
);

organizationRouter.get(
  '/members',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const memberships = await prisma.membership.findMany({
      where: { orgId: auth.organization.id },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });

    const members = memberships.map((membership) => ({
      id: membership.id,
      userId: membership.user.id,
      name: membership.user.name,
      email: membership.user.email,
      role: membership.role,
      joinedAt: membership.createdAt,
    }));

    const canManage = auth.role === 'OWNER' || auth.role === 'ADMIN';
    const pendingInvites = canManage
      ? await prisma.invite.findMany({
          where: {
            orgId: auth.organization.id,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
        })
      : [];

    res.json({ members, pendingInvites });
  }),
);

organizationRouter.post(
  '/invites',
  requireAdmin,
  validateBody(createInviteSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { email, role } = req.body;

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { memberships: true },
    });

    if (existingUser?.memberships.some((m) => m.orgId === auth.organization.id)) {
      throw conflict('This person is already a member of your organization.', 'ALREADY_MEMBER');
    }

    if (existingUser?.memberships.length) {
      throw conflict(
        'This person already belongs to another organization. This project supports one organization per user.',
        'USER_IN_OTHER_ORG',
      );
    }

    const pending = await prisma.invite.findFirst({
      where: {
        orgId: auth.organization.id,
        email,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (pending) {
      throw conflict('An invitation is already pending for this email.', 'INVITE_PENDING');
    }

    await assertSeatAvailable(auth.organization.id, auth.plan);

    const { token, hash } = createOpaqueToken();
    const invite = await prisma.invite.create({
      data: {
        orgId: auth.organization.id,
        email,
        role,
        tokenHash: hash,
        invitedById: auth.user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.MEMBER_INVITED,
      targetType: 'invite',
      targetId: invite.id,
      metadata: { email, role },
    });

    res.status(201).json({
      invite: {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt,
      },
      inviteUrl: `${env.APP_URL}/invite/${token}`,
    });
  }),
);

organizationRouter.delete(
  '/invites/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const invite = await prisma.invite.findFirst({
      where: { id: req.params.id, orgId: auth.organization.id },
    });
    if (!invite) throw notFound('Invitation not found.', 'INVITE_NOT_FOUND');
    if (invite.acceptedAt) {
      throw conflict('This invitation has already been accepted.', 'INVITE_ALREADY_ACCEPTED');
    }

    await prisma.invite.delete({ where: { id: invite.id } });
    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.INVITE_REVOKED,
      targetType: 'invite',
      targetId: invite.id,
      metadata: { email: invite.email },
    });

    res.status(204).send();
  }),
);

organizationRouter.patch(
  '/members/:userId',
  requireOwner,
  validateBody(updateRoleSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const membership = await prisma.membership.findFirst({
      where: { userId: req.params.userId, orgId: auth.organization.id },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!membership) throw notFound('Member not found.', 'MEMBER_NOT_FOUND');
    if (membership.role === 'OWNER') {
      throw forbidden('The organization owner role cannot be changed.', 'CANNOT_CHANGE_OWNER');
    }
    if (membership.userId === auth.user.id) {
      throw forbidden('You cannot change your own role.', 'CANNOT_CHANGE_OWN_ROLE');
    }

    const updated = await prisma.membership.update({
      where: { id: membership.id },
      data: { role: req.body.role },
    });

    await recordAudit({
      orgId: auth.organization.id,
      actorId: auth.user.id,
      action: AUDIT_ACTIONS.MEMBER_ROLE_CHANGED,
      targetType: 'member',
      targetId: membership.userId,
      metadata: {
        email: membership.user.email,
        from: membership.role,
        to: updated.role,
      },
    });

    res.json({
      member: {
        id: updated.id,
        userId: membership.userId,
        name: membership.user.name,
        email: membership.user.email,
        role: updated.role,
        joinedAt: updated.createdAt,
      },
    });
  }),
);

organizationRouter.delete(
  '/members/:userId',
  requireOwner,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    if (req.params.userId === auth.user.id) {
      throw forbidden('You cannot remove yourself from the organization.', 'CANNOT_REMOVE_SELF');
    }

    const membership = await prisma.membership.findFirst({
      where: { userId: req.params.userId, orgId: auth.organization.id },
      include: { user: { select: { email: true } } },
    });
    if (!membership) throw notFound('Member not found.', 'MEMBER_NOT_FOUND');
    if (membership.role === 'OWNER') {
      throw forbidden('The organization owner cannot be removed.', 'CANNOT_REMOVE_OWNER');
    }

    await prisma.$transaction(async (tx) => {
      await tx.projectMember.deleteMany({
        where: { userId: membership.userId, project: { orgId: auth.organization.id } },
      });
      await tx.task.updateMany({
        where: { assigneeId: membership.userId, orgId: auth.organization.id },
        data: { assigneeId: null },
      });
      await tx.membership.delete({ where: { id: membership.id } });
      await recordAudit(
        {
          orgId: auth.organization.id,
          actorId: auth.user.id,
          action: AUDIT_ACTIONS.MEMBER_REMOVED,
          targetType: 'member',
          targetId: membership.userId,
          metadata: { email: membership.user.email, role: membership.role },
        },
        tx,
      );
    });

    res.status(204).send();
  }),
);
