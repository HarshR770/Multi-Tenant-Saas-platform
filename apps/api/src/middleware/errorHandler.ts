import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError, formatErrorResponse } from '../lib/errors.js';

export function notFoundHandler(req: Request, res: Response) {
  res
    .status(404)
    .json(formatErrorResponse(404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${req.path} not found`));
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res
      .status(err.status)
      .json(formatErrorResponse(err.status, err.code, err.message, err.details));
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res
        .status(409)
        .json(formatErrorResponse(409, 'CONFLICT', 'A record with these unique details already exists'));
    }
    if (err.code === 'P2025') {
      return res
        .status(404)
        .json(formatErrorResponse(404, 'RESOURCE_NOT_FOUND', 'Requested record was not found'));
    }
    return res
      .status(400)
      .json(formatErrorResponse(400, 'DATABASE_ERROR', 'Database operation could not be completed'));
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('Unhandled API Error:', err);
  }

  return res
    .status(500)
    .json(formatErrorResponse(500, 'INTERNAL_SERVER_ERROR', 'An unexpected internal error occurred'));
}
