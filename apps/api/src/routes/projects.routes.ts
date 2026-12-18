import { Router } from 'express';
import { z } from 'zod';
import { ProjectStatus, Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { buildPaginationMeta, parsePagination } from '../lib/pagination.js';
import { authenticate, requireRole, trackApiUsage } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { assertProjectLimitAvailable } from '../services/entitlementService.js';
import { recordAuditLog } from '../services/auditService.js';

const router = Router();
router.use(authenticate, trackApiUsage);

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  customerId: z.string().cuid().nullable().optional(),
  memberIds: z.array(z.string().cuid()).optional(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: z.enum([ProjectStatus.ACTIVE, ProjectStatus.ARCHIVED]).optional(),
  customerId: z.string().cuid().nullable().optional(),
});

const assignMemberSchema = z.object({
  userId: z.string().cuid(),
});

router.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const statusFilter =
      req.query.status === ProjectStatus.ACTIVE || req.query.status === ProjectStatus.ARCHIVED
        ? (req.query.status as ProjectStatus)
        : undefined;

    // FR-23: Members can view only projects they are assigned to
    const where = {
      organizationId: auth.organizationId,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(auth.role === Role.MEMBER
        ? {
            OR: [
              { members: { some: { userId: auth.userId } } },
              { tasks: { some: { assigneeId: auth.userId } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.project.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, name: true, company: true } },
          members: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
          _count: { select: { tasks: true } },
        },
      }),
      prisma.project.count({ where }),
    ]);

    res.json({
      items,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const project = await prisma.project.findFirst({
      where: {
        id: req.params.id,
        organizationId: auth.organizationId,
      },
      include: {
        customer: { select: { id: true, name: true, company: true } },
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        tasks: {
          where: auth.role === Role.MEMBER ? { assigneeId: auth.userId } : undefined,
          include: {
            assignee: { select: { id: true, name: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    if (auth.role === Role.MEMBER) {
      const isMember = project.members.some((m) => m.userId === auth.userId);
      const hasTask = project.tasks.length > 0;
      if (!isMember && !hasTask) {
        throw new AppError(403, 'FORBIDDEN', 'You are not assigned to this project');
      }
    }

    res.json({ project });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  validateBody(createProjectSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { name, description, customerId, memberIds } = req.body;

      // FR-21 & FR-42: Enforce active project limit
      await assertProjectLimitAvailable(auth.organizationId);

      if (customerId) {
        const customer = await prisma.customer.findFirst({
          where: { id: customerId, organizationId: auth.organizationId },
        });
        if (!customer) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Linked customer not found in your organization');
        }
      }

      if (memberIds && memberIds.length > 0) {
        const validMembers = await prisma.membership.count({
          where: { organizationId: auth.organizationId, userId: { in: memberIds } },
        });
        if (validMembers !== memberIds.length) {
          throw new AppError(400, 'INVALID_PROJECT_MEMBERS', 'All project members must belong to your organization');
        }
      }

      const project = await prisma.project.create({
        data: {
          organizationId: auth.organizationId,
          name,
          description: description ?? null,
          customerId: customerId ?? null,
          createdById: auth.userId,
          ...(memberIds && memberIds.length > 0
            ? {
                members: {
                  create: memberIds.map((userId: string) => ({
                    organizationId: auth.organizationId,
                    userId,
                  })),
                },
              }
            : {}),
        },
        include: {
          customer: { select: { id: true, name: true, company: true } },
          members: { include: { user: { select: { id: true, name: true, email: true } } } },
        },
      });

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'PROJECT_CREATED',
        targetType: 'Project',
        targetId: project.id,
        metadata: { name: project.name },
      });

      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  validateBody(updateProjectSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const existing = await prisma.project.findFirst({
        where: { id: req.params.id, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
      }

      if (req.body.customerId) {
        const customer = await prisma.customer.findFirst({
          where: { id: req.body.customerId, organizationId: auth.organizationId },
        });
        if (!customer) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Linked customer not found in your organization');
        }
      }

      // If un-archiving a project, enforce active project limit
      if (existing.status === ProjectStatus.ARCHIVED && req.body.status === ProjectStatus.ACTIVE) {
        await assertProjectLimitAvailable(auth.organizationId);
      }

      const project = await prisma.project.update({
        where: { id: existing.id },
        data: req.body,
        include: {
          customer: { select: { id: true, name: true, company: true } },
          members: { include: { user: { select: { id: true, name: true, email: true } } } },
        },
      });

      res.json({ project });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  requireRole(Role.OWNER, Role.ADMIN),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const existing = await prisma.project.findFirst({
        where: { id: req.params.id, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
      }

      await prisma.project.delete({ where: { id: existing.id } });

      await recordAuditLog({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorEmail: auth.email,
        action: 'PROJECT_DELETED',
        targetType: 'Project',
        targetId: existing.id,
        metadata: { name: existing.name },
      });

      res.json({ message: 'Project deleted' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/members',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  validateBody(assignMemberSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const project = await prisma.project.findFirst({
        where: { id: req.params.id, organizationId: auth.organizationId },
      });
      if (!project) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
      }

      const membership = await prisma.membership.findFirst({
        where: { organizationId: auth.organizationId, userId: req.body.userId },
      });
      if (!membership) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'User does not belong to your organization');
      }

      const member = await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: project.id, userId: req.body.userId } },
        update: {},
        create: {
          organizationId: auth.organizationId,
          projectId: project.id,
          userId: req.body.userId,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      res.status(201).json({ member });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id/members/:userId',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      await prisma.projectMember.deleteMany({
        where: {
          organizationId: auth.organizationId,
          projectId: req.params.id,
          userId: req.params.userId,
        },
      });
      res.json({ message: 'Member unassigned from project' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
