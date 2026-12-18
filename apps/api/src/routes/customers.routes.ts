import { Router } from 'express';
import { z } from 'zod';
import { CustomerStatus, Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { buildPaginationMeta, parsePagination } from '../lib/pagination.js';
import { authenticate, requireRole, trackApiUsage } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, trackApiUsage, requireRole(Role.OWNER, Role.ADMIN, Role.MANAGER));

const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  company: z.string().trim().max(120).optional().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});

const updateCustomerSchema = createCustomerSchema.partial().extend({
  status: z.enum([CustomerStatus.ACTIVE, CustomerStatus.ARCHIVED]).optional(),
});

router.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const status =
      req.query.status === CustomerStatus.ACTIVE || req.query.status === CustomerStatus.ARCHIVED
        ? (req.query.status as CustomerStatus)
        : undefined;

    const where = {
      organizationId: auth.organizationId,
      ...(status ? { status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          projects: { select: { id: true, name: true, status: true } },
        },
      }),
      prisma.customer.count({ where }),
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
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, organizationId: auth.organizationId },
      include: { projects: { select: { id: true, name: true, status: true } } },
    });
    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    }
    res.json({ customer });
  } catch (err) {
    next(err);
  }
});

router.post('/', validateBody(createCustomerSchema), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { name, email, phone, company, notes } = req.body;
    const customer = await prisma.customer.create({
      data: {
        organizationId: auth.organizationId,
        name,
        email: email || null,
        phone: phone || null,
        company: company || null,
        notes: notes || null,
        createdById: auth.userId,
      },
      include: { projects: { select: { id: true, name: true, status: true } } },
    });
    res.status(201).json({ customer });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', validateBody(updateCustomerSchema), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const existing = await prisma.customer.findFirst({
      where: { id: req.params.id, organizationId: auth.organizationId },
    });
    if (!existing) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    }

    const customer = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.email !== undefined ? { email: req.body.email || null } : {}),
        ...(req.body.phone !== undefined ? { phone: req.body.phone || null } : {}),
        ...(req.body.company !== undefined ? { company: req.body.company || null } : {}),
        ...(req.body.notes !== undefined ? { notes: req.body.notes || null } : {}),
        ...(req.body.status !== undefined ? { status: req.body.status } : {}),
      },
      include: { projects: { select: { id: true, name: true, status: true } } },
    });

    res.json({ customer });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const existing = await prisma.customer.findFirst({
      where: { id: req.params.id, organizationId: auth.organizationId },
    });
    if (!existing) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    }

    await prisma.customer.delete({ where: { id: existing.id } });
    res.json({ message: 'Customer record deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
