import type { AuthContext } from '../middleware/auth.js';
import { signAccessToken } from '../lib/jwt.js';
import { createOpaqueToken } from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { planSummary } from './plan.service.js';
import { loadAuthContext } from '../middleware/auth.js';

export function serializePlan(plan: AuthContext['plan']) {
  return planSummary(plan);
}

export function serializeSubscription(subscription: AuthContext['subscription']) {
  return {
    status: subscription.status,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    stripeCustomerId: subscription.stripeCustomerId,
  };
}

export function buildSession(auth: AuthContext, accessToken: string) {
  return {
    accessToken,
    user: auth.user,
    organization: auth.organization,
    role: auth.role,
    plan: serializePlan(auth.plan),
    subscription: serializeSubscription(auth.subscription),
  };
}

export function refreshTokenExpiry(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export async function issueRefreshToken(userId: string): Promise<string> {
  const { token, hash } = createOpaqueToken();
  await prisma.refreshToken.create({
    data: { userId, tokenHash: hash, expiresAt: refreshTokenExpiry() },
  });
  return token;
}

export async function createSession(userId: string): Promise<{
  session: ReturnType<typeof buildSession>;
  refreshToken: string;
}> {
  const auth = await loadAuthContext(userId);
  const accessToken = signAccessToken(userId);
  const refreshToken = await issueRefreshToken(userId);
  return { session: buildSession(auth, accessToken), refreshToken };
}
