import { Router } from 'express';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { generateOpaqueToken } from '../lib/jwt.js';
import { authenticate, requireRole, trackApiUsage } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  assertSeatLimitAvailable,
  getApiUsageCount,
  getOrganizationEffectivePlan,
} from '../services/entitlementService.js';
import { recordAuditLog } from '../services/auditService.js';

const router = Router();

router.use(authenticate, trackApiUsage);

const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

const inviteMemberSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  role: z.enum([Role.ADMIN, Role.MANAGER, Role.MEMBER]).default(Role.MEMBER),
});

const updateRoleSchema = z.object({
  role: z.enum([Role.OWNER, Role.ADMIN, Role.MANAGER, Role.MEMBER]),
});

router.get('/', async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [org, effective, seatsUsed, activeProjects, apiRequestsUsed] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId } }),
      getOrganizationEffectivePlan(orgId),
      prisma.membership.count({ where: { organizationId: orgId } }),
      prisma.project.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
      getApiUsageCount(orgId),
    ]);

    if (!org) {
      throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
    }

    res.json({
      organization: org,
      plan: effective.plan,
      subscription: effective.subscription,
      isRestrictedToFree: effective.isRestrictedToFree,
      usage: {
        seatsUsed,
        seatLimit: effective.plan.seatLimit,
        projectsUsed: activeProjects,
        projectLimit: effective.plan.projectLimit,
        apiRequestsUsed,
        apiRequestLimit: effective.plan.apiRequestLimit,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/', requireRole(Role.OWNER), validateBody(updateOrgSchema), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const updated = await prisma.organization.update({
      where: { id: auth.organizationId },
      data: { name: req.body.name },
    });

    await recordAuditLog({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'ORGANIZATION_UPDATED',
      targetType: 'Organization',
      targetId: auth.organizationId,
      metadata: { name: req.body.name },
    });

    res.json({ organization: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/', requireRole(Role.OWNER), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const memberships = await prisma.membership.findMany({
      where: { organizationId: auth.organizationId },
      select: { userId: true },
    });
    const userIds = memberships.map((m) => m.userId);

    await prisma.$transaction([
      prisma.organization.delete({ where: { id: auth.organizationId } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
    ]);
    res.json({ message: 'Organization and all tenant data have been deleted' });
  } catch (err) {
    next(err);
  }
});

router.get('/members', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const members = await prisma.membership.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        user: {
          select: { id: true, name: true, email: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const canViewInvites = auth.role === Role.OWNER || auth.role === Role.ADMIN;
    const invitations = canViewInvites
      ? await prisma.invitation.findMany({
          where: {
            organizationId: auth.organizationId,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    res.json({
      members: members.map((m) => ({
        id: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt,
      })),
      invitations,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/invitations',
  requireRole(Role.OWNER, Role.ADMIN),
  validateBody(inviteMemberSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { email, role } = req.body;

      // Enforce seat limit before creating an invitation (FR-42, FR-43)
      await assertSeatLimitAvailable(auth.organizationId);

      const existingUser = await prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        throw new AppError(
          409,
          'USER_ALREADY_BELONGS_TO_ORG',
          'This email is already registered to an organization'
        );
      }

      const pendingInvite = await prisma.invitation.findFirst({
        where: {
          organizationId: auth.organizationId,
          email,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      if (pendingInvite) {
        throw new AppError(409, 'INVITE_ALREADY_PENDING', 'An active invitation already exists for this email');
      }

      const token = generateOpaqueToken(20);
      const invitation = await prisma.invitation.create({
        data: {
          organizationId: auth.organizationId,
          email,
          role,
          token,
          invitedById: auth.userId,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'MEMBER_INVITED',
        targetType: 'Invitation',
        targetId: invitation.id,
        metadata: { invitedEmail: email, role },
      });

      res.status(201).json({
        invitation,
        inviteLink: `/accept-invite?token=${invitation.token}`,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/invitations/:invitationId',
  requireRole(Role.OWNER, Role.ADMIN),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const invite = await prisma.invitation.findFirst({
        where: {
          id: req.params.invitationId,
          organizationId: auth.organizationId,
        },
      });
      if (!invite) {
        throw new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation not found');
      }

      await prisma.invitation.delete({ where: { id: invite.id } });

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'INVITATION_REVOKED',
        targetType: 'Invitation',
        targetId: invite.id,
        metadata: { email: invite.email },
      });

      res.json({ message: 'Invitation revoked' });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/members/:userId/role',
  requireRole(Role.OWNER),
  validateBody(updateRoleSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { userId } = req.params;
      const { role } = req.body;

      const targetMembership = await prisma.membership.findFirst({
        where: { userId, organizationId: auth.organizationId },
        include: { user: { select: { email: true } } },
      });

      if (!targetMembership) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found in this organization');
      }

      if (userId === auth.userId && role !== Role.OWNER) {
        const ownerCount = await prisma.membership.count({
          where: { organizationId: auth.organizationId, role: Role.OWNER },
        });
        if (ownerCount <= 1) {
          throw new AppError(
            400,
            'CANNOT_DEMOTE_LAST_OWNER',
            'Organization must have at least one Owner'
          );
        }
      }

      const previousRole = targetMembership.role;
      const updated = await prisma.membership.update({
        where: { id: targetMembership.id },
        data: { role },
      });

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'MEMBER_ROLE_CHANGED',
        targetType: 'Membership',
        targetId: userId,
        metadata: {
          targetEmail: targetMembership.user.email,
          previousRole,
          newRole: role,
        },
      });

      res.json({ membership: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/members/:userId',
  requireRole(Role.OWNER, Role.ADMIN),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { userId } = req.params;

      if (userId === auth.userId) {
        throw new AppError(400, 'CANNOT_REMOVE_SELF', 'You cannot remove yourself from the organization');
      }

      const targetMembership = await prisma.membership.findFirst({
        where: { userId, organizationId: auth.organizationId },
        include: { user: { select: { email: true } } },
      });

      if (!targetMembership) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found in this organization');
      }

      if (targetMembership.role === Role.OWNER) {
        throw new AppError(403, 'CANNOT_REMOVE_OWNER', 'Organization Owner cannot be removed');
      }

      if (auth.role === Role.ADMIN && targetMembership.role === Role.ADMIN) {
        throw new AppError(403, 'FORBIDDEN', 'Admins cannot remove other Admins');
      }

      await prisma.$transaction([
        prisma.membership.delete({ where: { id: targetMembership.id } }),
        prisma.projectMember.deleteMany({
          where: { organizationId: auth.organizationId, userId },
        }),
        prisma.task.updateMany({
          where: { organizationId: auth.organizationId, assigneeId: userId },
          data: { assigneeId: null },
        }),
      ]);

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'MEMBER_REMOVED',
        targetType: 'User',
        targetId: userId,
        metadata: {
          removedEmail: targetMembership.user.email,
          removedRole: targetMembership.role,
        },
      });

      res.json({ message: 'Member removed from organization' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
