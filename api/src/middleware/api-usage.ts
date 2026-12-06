import type { NextFunction, Request, Response } from 'express';
import { incrementApiUsage } from '../services/usage.service.js';

export async function apiUsageMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.auth) return next();

    const used = await incrementApiUsage(req.auth.organization.id, req.auth.plan);
    res.setHeader('X-Api-Requests-Used', String(used));
    res.setHeader('X-Api-Requests-Limit', String(req.auth.plan.apiRequestLimit));
    next();
  } catch (error) {
    next(error);
  }
}
