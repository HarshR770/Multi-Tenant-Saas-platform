import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Role, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import {
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/jwt.js';
import { validateBody } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import {
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
} from '../middleware/rateLimit.js';
import { assertSeatLimitAvailable, getOrganizationEffectivePlan } from '../services/entitlementService.js';
import { recordAuditLog } from '../services/auditService.js';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  organizationName: z.string().trim().min(2).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

const acceptInviteSchema = z.object({
  token: z.string().min(10),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(8).max(128),
});

function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'org'}-${suffix}`;
}

async function issueTokenPair(userId: string, email: string, organizationId: string, role: Role) {
  const rawTokenId = generateOpaqueToken(16);
  const refreshToken = signRefreshToken({ sub: userId, tokenId: rawTokenId });
  const accessToken = signAccessToken({ sub: userId, email, organizationId, role });

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  return { accessToken, refreshToken };
}

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password, organizationName } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists');
    }

    const freePlan = await prisma.plan.findUnique({ where: { code: 'FREE' } });
    if (!freePlan) {
      throw new AppError(500, 'PLANS_NOT_SEEDED', 'Subscription plans are not seeded');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name, email, passwordHash },
      });

      const organization = await tx.organization.create({
        data: {
          name: organizationName,
          slug: slugifyOrgName(organizationName),
          planId: freePlan.id,
        },
      });

      const membership = await tx.membership.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: Role.OWNER,
        },
      });

      await tx.subscription.create({
        data: {
          organizationId: organization.id,
          planId: freePlan.id,
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      return { user, organization, membership };
    });

    await recordAuditLog({
      organizationId: result.organization.id,
      actorId: result.user.id,
      actorEmail: result.user.email,
      action: 'ORGANIZATION_CREATED',
      targetType: 'Organization',
      targetId: result.organization.id,
      metadata: { organizationName: result.organization.name, plan: 'FREE' },
    });

    const tokens = await issueTokenPair(
      result.user.id,
      result.user.email,
      result.organization.id,
      result.membership.role
    );

    res.status(201).json({
      ...tokens,
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        role: result.membership.role,
      },
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', checkLoginRateLimit, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({
      where: { email },
      include: { membership: { include: { organization: true } } },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      await recordFailedLoginAttempt(email);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (!user.membership) {
      throw new AppError(403, 'NO_ORGANIZATION', 'User does not belong to any organization');
    }

    await clearFailedLoginAttempts(email);

    const tokens = await issueTokenPair(
      user.id,
      user.email,
      user.membership.organizationId,
      user.membership.role
    );

    res.json({
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.membership.role,
      },
      organization: {
        id: user.membership.organization.id,
        name: user.membership.organization.name,
        slug: user.membership.organization.slug,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', validateBody(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
    }

    const tokenHash = hashToken(refreshToken);
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.revokedAt || stored.expiresAt.getTime() < Date.now()) {
      throw new AppError(401, 'REFRESH_TOKEN_REVOKED', 'Refresh token has been revoked or expired');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { membership: true },
    });
    if (!user || !user.membership) {
      throw new AppError(401, 'MEMBERSHIP_NOT_FOUND', 'User membership not found');
    }

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const tokens = await issueTokenPair(
      user.id,
      user.email,
      user.membership.organizationId,
      user.membership.role
    );

    res.json(tokens);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', validateBody(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', validateBody(forgotPasswordSchema), async (req, res, next) => {
  try {
    const { email } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });

    let devResetToken: string | undefined;
    if (user) {
      const rawToken = generateOpaqueToken(24);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetTokenHash: hashToken(rawToken),
          resetTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      if (process.env.NODE_ENV !== 'production') {
        devResetToken = rawToken;
      }
    }

    res.json({
      message: 'If an account exists for that email, a password reset link has been generated.',
      ...(devResetToken ? { resetToken: devResetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    const tokenHash = hashToken(token);

    const user = await prisma.user.findFirst({
      where: {
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { gt: new Date() },
      },
    });

    if (!user) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await clearFailedLoginAttempts(user.email);

    res.json({ message: 'Password has been reset successfully. Please log in.' });
  } catch (err) {
    next(err);
  }
});

router.post('/accept-invite', validateBody(acceptInviteSchema), async (req, res, next) => {
  try {
    const { token, name, password } = req.body;

    const invite = await prisma.invitation.findUnique({
      where: { token },
      include: { organization: true },
    });

    if (!invite || invite.acceptedAt || invite.expiresAt.getTime() < Date.now()) {
      throw new AppError(400, 'INVALID_INVITATION', 'Invitation is invalid or has expired');
    }

    const existingUser = await prisma.user.findUnique({ where: { email: invite.email } });
    if (existingUser) {
      throw new AppError(
        409,
        'USER_ALREADY_EXISTS',
        'A user with this email already belongs to an organization (single-organization membership rule)'
      );
    }

    // Re-verify seat limit before accepting (excluding this invitation's own reserved slot)
    await assertSeatLimitAvailable(invite.organizationId, invite.id);

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          email: invite.email,
          passwordHash,
        },
      });

      await tx.membership.create({
        data: {
          userId: created.id,
          organizationId: invite.organizationId,
          role: invite.role,
        },
      });

      await tx.invitation.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      return created;
    });

    await recordAuditLog({
      organizationId: invite.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      action: 'INVITATION_ACCEPTED',
      targetType: 'Membership',
      targetId: user.id,
      metadata: { role: invite.role },
    });

    const tokens = await issueTokenPair(user.id, user.email, invite.organizationId, invite.role);

    res.status(201).json({
      ...tokens,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: invite.role,
      },
      organization: {
        id: invite.organization.id,
        name: invite.organization.name,
        slug: invite.organization.slug,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const [org, effective] = await Promise.all([
      prisma.organization.findUnique({ where: { id: auth.organizationId } }),
      getOrganizationEffectivePlan(auth.organizationId),
    ]);

    res.json({
      user: {
        id: auth.userId,
        name: auth.name,
        email: auth.email,
        role: auth.role,
      },
      organization: org
        ? { id: org.id, name: org.name, slug: org.slug, status: org.status }
        : null,
      plan: {
        code: effective.plan.code,
        name: effective.plan.name,
        seatLimit: effective.plan.seatLimit,
        projectLimit: effective.plan.projectLimit,
        apiRequestLimit: effective.plan.apiRequestLimit,
        entitlements: effective.plan.entitlements,
      },
      subscriptionStatus: effective.subscription?.status ?? SubscriptionStatus.ACTIVE,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
