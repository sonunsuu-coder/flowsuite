import type { Membership, Organization, Plan, Subscription, User } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { asyncHandler } from '../lib/async-handler.js';

export interface AuthContext {
  user: Pick<User, 'id' | 'name' | 'email' | 'createdAt'>;
  organization: Pick<Organization, 'id' | 'name' | 'slug' | 'createdAt'>;
  membershipId: string;
  role: Membership['role'];
  plan: Plan;
  subscription: Subscription;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export async function loadAuthContext(userId: string): Promise<AuthContext> {
  const membership = await prisma.membership.findFirst({
    where: { userId },
    include: {
      user: true,
      org: {
        include: {
          subscription: { include: { plan: true } },
        },
      },
    },
  });

  if (!membership) {
    throw forbidden('Your account is not linked to an organization.', 'NO_ORGANIZATION');
  }

  if (!membership.org.subscription) {
    throw forbidden('Your organization has no active subscription.', 'NO_SUBSCRIPTION');
  }

  return {
    user: {
      id: membership.user.id,
      name: membership.user.name,
      email: membership.user.email,
      createdAt: membership.user.createdAt,
    },
    organization: {
      id: membership.org.id,
      name: membership.org.name,
      slug: membership.org.slug,
      createdAt: membership.org.createdAt,
    },
    membershipId: membership.id,
    role: membership.role,
    plan: membership.org.subscription.plan,
    subscription: membership.org.subscription,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) throw unauthorized('A valid access token is required.');

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw unauthorized('Your access token is invalid or expired.', 'TOKEN_EXPIRED');
    }

    req.auth = await loadAuthContext(payload.sub);
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuthenticate(req: Request): Promise<AuthContext | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  try {
    const payload = verifyAccessToken(token);
    return await loadAuthContext(payload.sub);
  } catch {
    return null;
  }
}

export function requireRoles(...roles: Array<AuthContext['role']>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(unauthorized());
    if (!roles.includes(req.auth.role)) {
      return next(
        forbidden(
          'Your role does not allow this action. Contact an organization owner or admin if you need access.',
          'ROLE_FORBIDDEN',
        ),
      );
    }
    next();
  };
}

export const requireOwner = requireRoles('OWNER');
export const requireAdmin = requireRoles('OWNER', 'ADMIN');
export const requireManager = requireRoles('OWNER', 'ADMIN', 'MANAGER');

export const authenticateHandler = asyncHandler(async (req, _res, next) => {
  await authenticate(req, _res, next);
});
