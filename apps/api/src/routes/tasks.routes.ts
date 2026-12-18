import { Router } from 'express';
import { z } from 'zod';
import { Role, TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { buildPaginationMeta, parsePagination } from '../lib/pagination.js';
import { authenticate, requireRole, trackApiUsage } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, trackApiUsage);

const createTaskSchema = z.object({
  projectId: z.string().cuid(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  status: z.enum([TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE]).default(TaskStatus.TODO),
  priority: z.enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH]).default(TaskPriority.MEDIUM),
  assigneeId: z.string().cuid().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: z.enum([TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE]).optional(),
  priority: z.enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH]).optional(),
  assigneeId: z.string().cuid().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
});

router.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const assigneeIdQuery =
      typeof req.query.assigneeId === 'string' ? req.query.assigneeId : undefined;
    const status =
      req.query.status === TaskStatus.TODO ||
      req.query.status === TaskStatus.IN_PROGRESS ||
      req.query.status === TaskStatus.DONE
        ? (req.query.status as TaskStatus)
        : undefined;

    const where = {
      organizationId: auth.organizationId,
      ...(projectId ? { projectId } : {}),
      ...(status ? { status } : {}),
      // FR-23: Members see only tasks assigned to them
      ...(auth.role === Role.MEMBER
        ? { assigneeId: auth.userId }
        : assigneeIdQuery
        ? { assigneeId: assigneeIdQuery }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.task.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          project: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.task.count({ where }),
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
    const task = await prisma.task.findFirst({
      where: {
        id: req.params.id,
        organizationId: auth.organizationId,
      },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, email: true } },
      },
    });

    if (!task) {
      throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
    }

    if (auth.role === Role.MEMBER && task.assigneeId !== auth.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Members can only view tasks assigned to them');
    }

    res.json({ task });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  validateBody(createTaskSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { projectId, title, description, status, priority, assigneeId, dueDate } = req.body;

      const project = await prisma.project.findFirst({
        where: { id: projectId, organizationId: auth.organizationId },
      });
      if (!project) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found in your organization');
      }

      if (assigneeId) {
        const assigneeMembership = await prisma.membership.findFirst({
          where: { organizationId: auth.organizationId, userId: assigneeId },
        });
        if (!assigneeMembership) {
          throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee does not belong to your organization');
        }
      }

      const task = await prisma.$transaction(async (tx) => {
        const created = await tx.task.create({
          data: {
            organizationId: auth.organizationId,
            projectId: project.id,
            title,
            description: description ?? null,
            status,
            priority,
            assigneeId: assigneeId ?? null,
            dueDate: dueDate ? new Date(dueDate) : null,
            createdById: auth.userId,
          },
          include: {
            project: { select: { id: true, name: true } },
            assignee: { select: { id: true, name: true, email: true } },
          },
        });

        if (assigneeId) {
          await tx.projectMember.upsert({
            where: { projectId_userId: { projectId: project.id, userId: assigneeId } },
            update: {},
            create: {
              organizationId: auth.organizationId,
              projectId: project.id,
              userId: assigneeId,
            },
          });
        }

        return created;
      });

      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  }
);

router.patch('/:id', validateBody(updateTaskSchema), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const existing = await prisma.task.findFirst({
      where: { id: req.params.id, organizationId: auth.organizationId },
    });

    if (!existing) {
      throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
    }

    // FR-24: Members can only update status on tasks assigned to them
    if (auth.role === Role.MEMBER) {
      if (existing.assigneeId !== auth.userId) {
        throw new AppError(403, 'FORBIDDEN', 'Members can only update tasks assigned to them');
      }
      const keys = Object.keys(req.body);
      const nonStatusUpdate = keys.some((k) => k !== 'status');
      if (nonStatusUpdate) {
        throw new AppError(403, 'FORBIDDEN', 'Members can only update task status');
      }
    }

    if (req.body.assigneeId) {
      const assigneeMembership = await prisma.membership.findFirst({
        where: { organizationId: auth.organizationId, userId: req.body.assigneeId },
      });
      if (!assigneeMembership) {
        throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee does not belong to your organization');
      }
    }

    const data: Record<string, unknown> = { ...req.body };
    if (req.body.dueDate !== undefined) {
      data.dueDate = req.body.dueDate ? new Date(req.body.dueDate) : null;
    }

    const task = await prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({
        where: { id: existing.id },
        data,
        include: {
          project: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true, email: true } },
        },
      });

      if (req.body.assigneeId) {
        await tx.projectMember.upsert({
          where: {
            projectId_userId: { projectId: existing.projectId, userId: req.body.assigneeId },
          },
          update: {},
          create: {
            organizationId: auth.organizationId,
            projectId: existing.projectId,
            userId: req.body.assigneeId,
          },
        });
      }

      return updated;
    });

    res.json({ task });
  } catch (err) {
    next(err);
  }
});

router.delete(
  '/:id',
  requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const existing = await prisma.task.findFirst({
        where: { id: req.params.id, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
      }

      await prisma.task.delete({ where: { id: existing.id } });
      res.json({ message: 'Task deleted' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
