import { AppError } from '../services/errors.ts';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const requestTimeout = (ms: number): RequestHandler => (_req: Request, res: Response, next: NextFunction) => {
  const t = setTimeout(() => {
    if (!res.headersSent) next(new AppError(503, 'TIMEOUT', 'Permintaan melebihi batas waktu.'));
  }, ms);
  res.on('finish', () => clearTimeout(t));
  res.on('close', () => clearTimeout(t));
  next();
};
