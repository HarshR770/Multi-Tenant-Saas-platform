import { Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination } from '../lib/pagination.js';
import { authenticate, requireRole, trackApiUsage } from '../middleware/auth.js';
import {
  getApiUsageCount,
  getOrganizationEffectivePlan,
  hasEntitlement,
} from '../services/entitlementService.js';

const router = Router();

router.get('/audit-logs', authenticate, trackApiUsage, requireRole(Role.OWNER, Role.ADMIN), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const action = typeof req.query.action === 'string' && req.query.action ? req.query.action : undefined;
    const actorEmail =
      typeof req.query.actorEmail === 'string' && req.query.actorEmail ? req.query.actorEmail : undefined;

    const where = {
      organizationId: auth.organizationId,
      ...(action ? { action } : {}),
      ...(actorEmail ? { actorEmail: { contains: actorEmail, mode: 'insensitive' as const } } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({
      items,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics/overview', authenticate, trackApiUsage, requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [effective, seatsUsed, activeProjects, customersCount, tasksByStatus, apiRequestsUsed] =
      await Promise.all([
        getOrganizationEffectivePlan(orgId),
        prisma.membership.count({ where: { organizationId: orgId } }),
        prisma.project.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
        prisma.customer.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
        prisma.task.groupBy({
          by: ['status'],
          where: { organizationId: orgId },
          _count: { status: true },
        }),
        getApiUsageCount(orgId),
      ]);

    const taskCounts = {
      TODO: 0,
      IN_PROGRESS: 0,
      DONE: 0,
    };
    for (const row of tasksByStatus) {
      taskCounts[row.status] = row._count.status;
    }

    const advancedEnabled = hasEntitlement(effective.plan, 'ADVANCED_ANALYTICS');
    let advancedMetrics = null;
    if (advancedEnabled) {
      const tasksByPriority = await prisma.task.groupBy({
        by: ['priority'],
        where: { organizationId: orgId },
        _count: { priority: true },
      });
      advancedMetrics = {
        tasksByPriority: tasksByPriority.map((r) => ({
          priority: r.priority,
          count: r._count.priority,
        })),
      };
    }

    res.json({
      plan: {
        code: effective.plan.code,
        name: effective.plan.name,
        entitlements: effective.plan.entitlements,
      },
      usage: {
        seatsUsed,
        seatLimit: effective.plan.seatLimit,
        projectsUsed: activeProjects,
        projectLimit: effective.plan.projectLimit,
        apiRequestsUsed,
        apiRequestLimit: effective.plan.apiRequestLimit,
        customersCount,
      },
      tasksByStatus: taskCounts,
      advancedAnalyticsEnabled: advancedEnabled,
      advancedMetrics,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
