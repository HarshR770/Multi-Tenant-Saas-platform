import { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { verifyAccessToken } from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { incrementAndCheckApiUsage } from '../services/entitlementService.js';

/**
 * Verifies the Bearer JWT, resolves the authenticated user and their single
 * organization membership from PostgreSQL (PRD Section 4.1 & 5.6).
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required');
    }

    const token = authHeader.slice(7).trim();
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { membership: true },
    });

    if (!user || !user.membership) {
      throw new AppError(401, 'MEMBERSHIP_NOT_FOUND', 'User membership is no longer active');
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      name: user.name,
      organizationId: user.membership.organizationId,
      role: user.membership.role,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Enforces server-side RBAC for the authenticated user's role.
 */
export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          `Role '${req.auth.role}' is not permitted to perform this action`
        )
      );
    }
    return next();
  };
}

/**
 * Tracks monthly API calls against the organization's plan limit.
 * Billing & auth routes bypass this check so an over-limit org can still upgrade.
 */
export async function trackApiUsage(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth) {
      return next();
    }
    const { used, limit } = await incrementAndCheckApiUsage(req.auth.organizationId);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - used)));
    return next();
  } catch (err) {
    return next(err);
  }
}
