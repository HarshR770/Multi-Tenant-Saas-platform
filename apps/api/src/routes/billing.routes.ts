import { Router } from 'express';
import { z } from 'zod';
import { Role, SubscriptionStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  createPlanCheckoutSession,
  getStripeClient,
  isStripeConfigured,
  processStripeWebhookEvent,
} from '../services/billingService.js';
import { recordAuditLog } from '../services/auditService.js';
import {
  getOrganizationEffectivePlan,
  invalidateOrganizationPlanCache,
} from '../services/entitlementService.js';

const router = Router();

const checkoutSchema = z.object({
  planCode: z.enum(['STARTER', 'PROFESSIONAL']),
});

/**
 * Stripe Webhook Endpoint (must receive raw request body).
 */
export async function stripeWebhookHandler(
  req: import('express').Request,
  res: import('express').Response,
  next: import('express').NextFunction
) {
  try {
    const signature = req.headers['stripe-signature'];
    if (!signature || typeof signature !== 'string') {
      throw new AppError(400, 'MISSING_STRIPE_SIGNATURE', 'Missing Stripe signature header');
    }

    const stripe = getStripeClient();
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, env.stripeWebhookSecret);
    } catch {
      throw new AppError(400, 'INVALID_STRIPE_SIGNATURE', 'Webhook signature verification failed');
    }

    await processStripeWebhookEvent(event);
    res.json({ received: true });
  } catch (err) {
    next(err);
  }
}

router.get('/plans', authenticate, async (_req, res, next) => {
  try {
    const plans = await prisma.plan.findMany({
      orderBy: { priceInrMonthly: 'asc' },
    });
    res.json({
      plans,
      stripeConfigured: isStripeConfigured(),
      stripeMockMode: env.stripeMockMode,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/subscription', authenticate, async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const effective = await getOrganizationEffectivePlan(orgId);
    res.json({
      plan: effective.plan,
      subscription: effective.subscription,
      isRestrictedToFree: effective.isRestrictedToFree,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/checkout',
  authenticate,
  requireRole(Role.OWNER),
  validateBody(checkoutSchema),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const result = await createPlanCheckoutSession(
        auth.organizationId,
        req.body.planCode,
        auth.userId,
        auth.email
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post('/cancel', authenticate, requireRole(Role.OWNER), async (req, res, next) => {
  try {
    const auth = req.auth!;
    const sub = await prisma.subscription.findUnique({
      where: { organizationId: auth.organizationId },
      include: { plan: true },
    });

    if (!sub || sub.plan.code === 'FREE') {
      throw new AppError(400, 'NO_PAID_SUBSCRIPTION', 'Organization is currently on the Free plan');
    }

    if (sub.stripeSubscriptionId && isStripeConfigured()) {
      const stripe = getStripeClient();
      await stripe.subscriptions.update(sub.stripeSubscriptionId, {
        cancel_at_period_end: true,
      });
    }

    const updated = await prisma.subscription.update({
      where: { organizationId: auth.organizationId },
      data: {
        status: SubscriptionStatus.CANCELLED,
        cancelAtPeriodEnd: true,
      },
    });

    await invalidateOrganizationPlanCache(auth.organizationId);

    await recordAuditLog({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorEmail: auth.email,
      action: 'SUBSCRIPTION_CANCELLED',
      targetType: 'Subscription',
      targetId: sub.id,
      metadata: { plan: sub.plan.code },
    });

    res.json({ subscription: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/invoices', authenticate, requireRole(Role.OWNER), async (req, res, next) => {
  try {
    const invoices = await prisma.invoice.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ items: invoices });
  } catch (err) {
    next(err);
  }
});

const mockCompleteSchema = z.object({
  planCode: z.enum(['STARTER', 'PROFESSIONAL']),
  sessionId: z.string().min(4),
  outcome: z.enum(['success', 'payment_failed']).default('success'),
});

router.post(
  '/mock-complete',
  authenticate,
  requireRole(Role.OWNER),
  validateBody(mockCompleteSchema),
  async (req, res, next) => {
    try {
      if (isStripeConfigured() || !env.stripeMockMode) {
        throw new AppError(400, 'MOCK_MODE_DISABLED', 'Mock checkout is only enabled when STRIPE_MOCK_MODE=true without live keys');
      }

      const auth = req.auth!;
      const { planCode, sessionId, outcome } = req.body;
      const mockCustomerId = `cus_sandbox_${auth.organizationId.slice(0, 10)}`;

      if (outcome === 'success') {
        await prisma.organization.update({
          where: { id: auth.organizationId },
          data: { stripeCustomerId: mockCustomerId },
        });
        await processStripeWebhookEvent({
          id: `evt_mock_${Date.now()}`,
          type: 'checkout.session.completed',
          data: {
            object: {
              id: sessionId,
              customer: mockCustomerId,
              subscription: `sub_sandbox_${Date.now()}`,
              metadata: {
                organizationId: auth.organizationId,
                targetPlanCode: planCode,
                actorId: auth.userId,
                actorEmail: auth.email,
              },
            },
          },
        } as unknown as import('stripe').default.Event);
      } else {
        await prisma.organization.update({
          where: { id: auth.organizationId },
          data: { stripeCustomerId: mockCustomerId },
        });
        await processStripeWebhookEvent({
          id: `evt_mock_fail_${Date.now()}`,
          type: 'invoice.payment_failed',
          data: {
            object: {
              id: `in_mock_fail_${Date.now()}`,
              customer: mockCustomerId,
            },
          },
        } as unknown as import('stripe').default.Event);
      }

      res.json({ processed: true, outcome });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
