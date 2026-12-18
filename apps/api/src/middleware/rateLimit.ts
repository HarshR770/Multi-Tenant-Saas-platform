import { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { getCounterValue, incrementCounterWithTtl, resetCounter } from '../lib/redis.js';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;

export function loginRateLimitKey(email: string): string {
  return `rl:login:${email.trim().toLowerCase()}`;
}

export async function checkLoginRateLimit(req: Request, _res: Response, next: NextFunction) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    if (!email) return next();

    const count = await getCounterValue(loginRateLimitKey(email));
    if (count >= MAX_FAILED_LOGIN_ATTEMPTS) {
      throw new AppError(
        429,
        'TOO_MANY_LOGIN_ATTEMPTS',
        'Too many failed login attempts for this account. Please wait 15 minutes or reset your password.'
      );
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function recordFailedLoginAttempt(email: string): Promise<number> {
  return incrementCounterWithTtl(loginRateLimitKey(email), WINDOW_SECONDS);
}

export async function clearFailedLoginAttempts(email: string): Promise<void> {
  await resetCounter(loginRateLimitKey(email));
}
