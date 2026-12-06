import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { AppError } from '../lib/errors.js';

function validationError(error: unknown, source: string): AppError {
  return new AppError(422, 'VALIDATION_ERROR', `The ${source} data is invalid.`, error);
}

export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(validationError(result.error.flatten(), 'request'));
    req.body = result.data;
    next();
  };
}

export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return next(validationError(result.error.flatten(), 'query'));
    // Express 4 allows replacing the query object.
    Object.assign(req.query, result.data);
    next();
  };
}
