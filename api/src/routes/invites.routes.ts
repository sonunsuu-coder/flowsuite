import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody } from '../middleware/validate.js';
import { acceptInviteSchema, inviteParamsSchema } from '../schemas/invite.schema.js';
import { badRequest, conflict, notFound, unauthorized } from '../lib/errors.js';
import { hashToken } from '../lib/jwt.js';
import { hashPassword } from '../lib/password.js';
import { optionalAuthenticate } from '../middleware/auth.js';
import { setRefreshCookie } from '../lib/cookies.js';
import { createSession } from '../services/session.service.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import { assertMemberSeatAvailable } from '../services/usage.service.js';

export const invitesRouter = Router();

function inviteInclude() {
  return {
    org: { include: { subscription: { include: { plan: true } } } },
    invitedBy: { select: { name: true } },
  } as const;
}

invitesRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const parsed = inviteParamsSchema.safeParse(req.params);
    if (!parsed.success) throw notFound('This invitation link is invalid.', 'INVITE_INVALID');

    const invite = await prisma.invite.findUnique({
      where: { tokenHash: hashToken(parsed.data.token) },
      include: inviteInclude(),
    });

    if (!invite) throw notFound('This invitation link is invalid.', 'INVITE_INVALID');
    if (invite.acceptedAt) {
      throw conflict('This invitation has already been accepted.', 'INVITE_ALREADY_ACCEPTED');
    }
    if (invite.expiresAt <= new Date()) {
      throw badRequest('This invitation has expired. Ask an admin to send a new one.', 'INVITE_EXPIRED');
    }

    const existingUser = await prisma.user.findUnique({ where: { email: invite.email } });

    res.json({
      email: invite.email,
      role: invite.role,
      organizationName: invite.org.name,
      invitedBy: invite.invitedBy.name,
      hasAccount: Boolean(existingUser),
      expiresAt: invite.expiresAt,
    });
  }),
);

invitesRouter.post(
  '/:token/accept',
  validateBody(acceptInviteSchema),
  asyncHandler(async (req, res) => {
    const parsed = inviteParamsSchema.safeParse(req.params);
    if (!parsed.success) throw notFound('This invitation link is invalid.', 'INVITE_INVALID');

    const invite = await prisma.invite.findUnique({
      where: { tokenHash: hashToken(parsed.data.token) },
      include: inviteInclude(),
    });

    if (!invite) throw notFound('This invitation link is invalid.', 'INVITE_INVALID');
    if (invite.acceptedAt) {
      throw conflict('This invitation has already been accepted.', 'INVITE_ALREADY_ACCEPTED');
    }
    if (invite.expiresAt <= new Date()) {
      throw badRequest('This invitation has expired. Ask an admin to send a new one.', 'INVITE_EXPIRED');
    }

    const plan = invite.org.subscription?.plan;
    if (!plan) throw conflict('The organization does not have an active plan.', 'NO_SUBSCRIPTION');

    const existingUser = await prisma.user.findUnique({ where: { email: invite.email } });
    let userId: string;

    if (existingUser) {
      const auth = await optionalAuthenticate(req);
      if (!auth || auth.user.id !== existingUser.id) {
        throw unauthorized(
          'An account already exists for this email. Sign in to accept the invitation.',
          'ACCOUNT_REQUIRES_LOGIN',
        );
      }

      const currentMembership = await prisma.membership.findFirst({
        where: { userId: existingUser.id },
      });
      if (currentMembership) {
        throw conflict(
          'You already belong to an organization. This project supports one organization per user.',
          'ALREADY_IN_ORG',
        );
      }

      await assertMemberSeatAvailable(invite.orgId, plan);

      await prisma.$transaction(async (tx) => {
        await tx.membership.create({
          data: { userId: existingUser.id, orgId: invite.orgId, role: invite.role },
        });
        await tx.invite.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date() },
        });
        await recordAudit(
          {
            orgId: invite.orgId,
            actorId: existingUser.id,
            action: AUDIT_ACTIONS.INVITE_ACCEPTED,
            targetType: 'member',
            targetId: existingUser.id,
            metadata: { email: invite.email, role: invite.role },
          },
          tx,
        );
      });

      userId = existingUser.id;
    } else {
      if (!req.body.name || !req.body.password) {
        throw badRequest(
          'Enter your name and choose a password to create your account.',
          'ACCOUNT_DETAILS_REQUIRED',
        );
      }

      await assertMemberSeatAvailable(invite.orgId, plan);
      const passwordHash = await hashPassword(req.body.password);

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name: req.body.name as string,
            email: invite.email,
            passwordHash,
          },
        });

        await tx.membership.create({
          data: { userId: user.id, orgId: invite.orgId, role: invite.role },
        });

        await tx.invite.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date() },
        });

        await recordAudit(
          {
            orgId: invite.orgId,
            actorId: user.id,
            action: AUDIT_ACTIONS.INVITE_ACCEPTED,
            targetType: 'member',
            targetId: user.id,
            metadata: { email: invite.email, role: invite.role },
          },
          tx,
        );

        return user;
      });

      userId = created.id;
    }

    const { session, refreshToken } = await createSession(userId);
    setRefreshCookie(res, refreshToken);
    res.status(201).json(session);
  }),
);
