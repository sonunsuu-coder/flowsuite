import type { NextFunction, Request, Response } from 'express';
import { cacheDel, cacheGet, cacheIncr } from '../lib/cache.js';
import { tooManyRequests } from '../lib/errors.js';

const WINDOW_SECONDS = 15 * 60;
const MAX_FAILED_ATTEMPTS = 8;

export async function loginLockCheck(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    if (!email) return next();

    const locked = await cacheGet(`login:locked:${email}`);
    if (locked) {
      return next(
        tooManyRequests(
          'Too many failed sign-in attempts for this account. Try again in a few minutes.',
          'ACCOUNT_LOCKED',
        ),
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function recordFailedLogin(email: string): Promise<void> {
  const key = `login:fail:${email.toLowerCase().trim()}`;
  const { value } = await cacheIncr(key, WINDOW_SECONDS);
  if (value >= MAX_FAILED_ATTEMPTS) {
    await cacheIncr(`login:locked:${email.toLowerCase().trim()}`, WINDOW_SECONDS);
  }
}

export async function clearFailedLogins(email: string): Promise<void> {
  await cacheDel(`login:fail:${email.toLowerCase().trim()}`);
  await cacheDel(`login:locked:${email.toLowerCase().trim()}`);
}

export function authIpRateLimit(limit = 100) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = `ratelimit:auth:${req.ip ?? 'unknown'}`;
      const { value } = await cacheIncr(key, WINDOW_SECONDS);
      if (value > limit) {
        return next(
          tooManyRequests('Too many requests. Please wait a moment and try again.', 'RATE_LIMITED'),
        );
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
