import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validateBody } from '../middleware/validate.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../schemas/auth.schema.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { conflict, notFound, unauthorized } from '../lib/errors.js';
import { createOpaqueToken, hashToken, signAccessToken } from '../lib/jwt.js';
import { env } from '../config/env.js';
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from '../lib/cookies.js';
import {
  createSession,
  refreshTokenExpiry,
  serializePlan,
  serializeSubscription,
} from '../services/session.service.js';
import { loadAuthContext, authenticate } from '../middleware/auth.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import { FREE_PLAN_KEY } from '../lib/plans.js';
import { uniqueOrgSlug } from '../lib/slug.js';
import {
  authIpRateLimit,
  clearFailedLogins,
  loginLockCheck,
  recordFailedLogin,
} from '../middleware/rate-limit.js';

export const authRouter = Router();

authRouter.use(authIpRateLimit());

authRouter.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, orgName, email, password } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw conflict('An account with this email already exists.', 'EMAIL_IN_USE');
    }

    const freePlan = await prisma.plan.findUnique({ where: { key: FREE_PLAN_KEY } });
    if (!freePlan) {
      throw notFound('The default plan is not configured. Run the database seed.', 'PLAN_NOT_CONFIGURED');
    }

    const passwordHash = await hashPassword(password);

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: { name, email, passwordHash },
      });

      const organization = await tx.organization.create({
        data: { name: orgName, slug: uniqueOrgSlug(orgName) },
      });

      await tx.membership.create({
        data: { userId: createdUser.id, orgId: organization.id, role: 'OWNER' },
      });

      await tx.subscription.create({
        data: {
          orgId: organization.id,
          planId: freePlan.id,
          status: 'ACTIVE',
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      await recordAudit(
        {
          orgId: organization.id,
          actorId: createdUser.id,
          action: AUDIT_ACTIONS.ORGANIZATION_CREATED,
          targetType: 'organization',
          targetId: organization.id,
          metadata: { name: organization.name, plan: freePlan.key },
        },
        tx,
      );

      return createdUser;
    });

    const { session, refreshToken } = await createSession(user.id);
    setRefreshCookie(res, refreshToken);
    res.status(201).json(session);
  }),
);

authRouter.post(
  '/login',
  loginLockCheck,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      await recordFailedLogin(email);
      throw unauthorized('Email or password is incorrect.', 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      await recordFailedLogin(email);
      throw unauthorized('Email or password is incorrect.', 'INVALID_CREDENTIALS');
    }

    await clearFailedLogins(email);

    const { session, refreshToken } = await createSession(user.id);
    setRefreshCookie(res, refreshToken);
    res.json(session);
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) {
      throw unauthorized('No refresh token was provided.', 'REFRESH_TOKEN_MISSING');
    }

    const tokenHash = hashToken(token);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored) {
      clearRefreshCookie(res);
      throw unauthorized('Your session is invalid. Please sign in again.', 'REFRESH_TOKEN_INVALID');
    }

    if (stored.revokedAt) {
      // Token reuse: revoke every active session for this account.
      await prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      clearRefreshCookie(res);
      throw unauthorized('Your session has been revoked. Please sign in again.', 'REFRESH_TOKEN_REUSED');
    }

    if (stored.expiresAt <= new Date()) {
      clearRefreshCookie(res);
      throw unauthorized('Your session has expired. Please sign in again.', 'REFRESH_TOKEN_EXPIRED');
    }

    const auth = await loadAuthContext(stored.userId);
    const accessToken = signAccessToken(stored.userId);
    const next = createOpaqueToken();

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: { userId: stored.userId, tokenHash: next.hash, expiresAt: refreshTokenExpiry() },
      }),
    ]);

    setRefreshCookie(res, next.token);
    res.json({
      accessToken,
      user: auth.user,
      organization: auth.organization,
      role: auth.role,
      plan: serializePlan(auth.plan),
      subscription: serializeSubscription(auth.subscription),
    });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (token) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearRefreshCookie(res);
    res.status(204).send();
  }),
);

authRouter.post(
  '/forgot-password',
  validateBody(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    const { email } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });

    let devToken: string | undefined;
    let resetUrl: string | undefined;

    if (user) {
      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });

      const { token, hash } = createOpaqueToken();
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });

      if (env.exposeDevTokens) {
        devToken = token;
        resetUrl = `${env.APP_URL}/reset-password?token=${token}`;
        // eslint-disable-next-line no-console
        console.log(`[flowsuite] Password reset link for ${email}: ${resetUrl}`);
      }
    }

    res.json({
      message: 'If an account exists for that email, a password reset link has been created.',
      ...(devToken ? { devToken, resetUrl } : {}),
    });
  }),
);

authRouter.post(
  '/reset-password',
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const { token, password } = req.body;
    const stored = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { memberships: true } } },
    });

    if (!stored || stored.usedAt || stored.expiresAt <= new Date()) {
      throw unauthorized(
        'This password reset link is invalid or has expired. Request a new one.',
        'RESET_TOKEN_INVALID',
      );
    }

    const passwordHash = await hashPassword(password);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: stored.userId },
        data: { passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: stored.id },
        data: { usedAt: new Date() },
      });
      await tx.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const membership = stored.user.memberships[0];
      if (membership) {
        await recordAudit(
          {
            orgId: membership.orgId,
            actorId: stored.userId,
            action: AUDIT_ACTIONS.PASSWORD_RESET,
            targetType: 'user',
            targetId: stored.userId,
          },
          tx,
        );
      }
    });

    clearRefreshCookie(res);
    res.json({ message: 'Your password has been reset. You can sign in with your new password.' });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    res.json({
      user: auth.user,
      organization: auth.organization,
      role: auth.role,
      plan: serializePlan(auth.plan),
      subscription: serializeSubscription(auth.subscription),
    });
  }),
);
