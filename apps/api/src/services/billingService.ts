import Stripe from 'stripe';
import { SubscriptionStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { recordAuditLog } from './auditService.js';
import { invalidateOrganizationPlanCache } from './entitlementService.js';

let stripeInstance: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return Boolean(env.stripeSecretKey && !env.stripeSecretKey.includes('placeholder'));
}

export function getStripeClient(): Stripe {
  if (!isStripeConfigured()) {
    throw new AppError(
      400,
      'STRIPE_NOT_CONFIGURED',
      'Stripe test-mode secret key is not configured. Set STRIPE_SECRET_KEY=sk_test_... in your .env file.'
    );
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(env.stripeSecretKey);
  }
  return stripeInstance;
}

export async function createPlanCheckoutSession(organizationId: string, planCode: string, actorId: string, actorEmail: string) {
  const [org, targetPlan] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, include: { plan: true } }),
    prisma.plan.findUnique({ where: { code: planCode } }),
  ]);

  if (!org) {
    throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
  }
  if (!targetPlan) {
    throw new AppError(404, 'PLAN_NOT_FOUND', `Plan '${planCode}' does not exist`);
  }
  if (targetPlan.code === 'FREE') {
    throw new AppError(400, 'CANNOT_CHECKOUT_FREE_PLAN', 'Use the cancel endpoint to downgrade to the Free plan');
  }

  if (!isStripeConfigured() && env.stripeMockMode) {
    const sessionId = `cs_sandbox_${Date.now()}`;
    return {
      checkoutUrl: `${env.appUrl}/billing/mock-checkout?plan=${targetPlan.code}&sessionId=${sessionId}`,
      sessionId,
      mode: 'mock',
    };
  }

  const stripe = getStripeClient();

  let stripeCustomerId = org.stripeCustomerId;
  if (!stripeCustomerId) {
    const customer = await stripe.customers.create({
      email: actorEmail,
      name: org.name,
      metadata: { organizationId: org.id },
    });
    stripeCustomerId = customer.id;
    await prisma.organization.update({
      where: { id: org.id },
      data: { stripeCustomerId },
    });
  }

  const useConfiguredPriceId =
    targetPlan.stripePriceId &&
    targetPlan.stripePriceId.startsWith('price_') &&
    !targetPlan.stripePriceId.includes('placeholder');

  const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = useConfiguredPriceId
    ? { price: targetPlan.stripePriceId!, quantity: 1 }
    : {
        price_data: {
          currency: 'inr',
          product_data: {
            name: `Zentra ${targetPlan.name} Plan`,
            description: `${targetPlan.seatLimit} seats, ${
              targetPlan.projectLimit ?? 'Unlimited'
            } projects, ${targetPlan.apiRequestLimit.toLocaleString()} API requests/mo`,
          },
          unit_amount: targetPlan.priceInrMonthly * 100,
          recurring: { interval: 'month' },
        },
        quantity: 1,
      };

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: stripeCustomerId,
    line_items: [lineItem],
    success_url: `${env.appUrl}/billing?checkout=success&plan=${targetPlan.code}`,
    cancel_url: `${env.appUrl}/billing?checkout=cancelled`,
    metadata: {
      organizationId: org.id,
      targetPlanCode: targetPlan.code,
      actorId,
      actorEmail,
    },
    subscription_data: {
      metadata: {
        organizationId: org.id,
        targetPlanCode: targetPlan.code,
      },
    },
  });

  return { checkoutUrl: session.url, sessionId: session.id };
}

/**
 * Processes verified Stripe webhook events idempotently and updates
 * organization plan, subscription lifecycle state, invoice history, and audit log.
 */
export async function processStripeWebhookEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId = session.metadata?.organizationId;
      const targetPlanCode = session.metadata?.targetPlanCode;
      if (!organizationId || !targetPlanCode) return;

      const [org, plan] = await Promise.all([
        prisma.organization.findUnique({ where: { id: organizationId }, include: { plan: true } }),
        prisma.plan.findUnique({ where: { code: targetPlanCode } }),
      ]);
      if (!org || !plan) return;

      const previousPlanCode = org.plan.code;
      const stripeSubId =
        typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription?.id ?? null;
      const stripeCustId =
        typeof session.customer === 'string'
          ? session.customer
          : session.customer?.id ?? org.stripeCustomerId;

      await prisma.$transaction(async (tx) => {
        await tx.organization.update({
          where: { id: org.id },
          data: {
            planId: plan.id,
            ...(stripeCustId ? { stripeCustomerId: stripeCustId } : {}),
          },
        });

        await tx.subscription.upsert({
          where: { organizationId: org.id },
          update: {
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            stripeSubscriptionId: stripeSubId,
            stripeCustomerId: stripeCustId,
            gracePeriodEndsAt: null,
            cancelAtPeriodEnd: false,
            currentPeriodStart: new Date(),
            currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
          create: {
            organizationId: org.id,
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            stripeSubscriptionId: stripeSubId,
            stripeCustomerId: stripeCustId,
            currentPeriodStart: new Date(),
            currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });

        await tx.invoice.upsert({
          where: { stripeInvoiceId: `cs_${session.id}` },
          update: { status: 'paid' },
          create: {
            organizationId: org.id,
            stripeInvoiceId: `cs_${session.id}`,
            amountPaid: plan.priceInrMonthly * 100,
            currency: 'inr',
            status: 'paid',
            planCode: plan.code,
          },
        });
      });

      await invalidateOrganizationPlanCache(org.id);

      await recordAuditLog({
        organizationId: org.id,
        actorId: session.metadata?.actorId ?? null,
        actorEmail: session.metadata?.actorEmail ?? 'stripe-webhook@flowsuite.local',
        action: 'PLAN_CHANGED',
        targetType: 'Subscription',
        targetId: stripeSubId ?? org.id,
        metadata: {
          previousPlan: previousPlanCode,
          newPlan: plan.code,
          stripeSessionId: session.id,
        },
      });
      break;
    }

    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice;
      const stripeCustomerId =
        typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
      if (!stripeCustomerId) return;

      const org = await prisma.organization.findFirst({
        where: { stripeCustomerId },
        include: { plan: true },
      });
      if (!org) return;

      await prisma.$transaction(async (tx) => {
        await tx.subscription.updateMany({
          where: { organizationId: org.id },
          data: {
            status: SubscriptionStatus.ACTIVE,
            gracePeriodEndsAt: null,
          },
        });

        await tx.invoice.upsert({
          where: { stripeInvoiceId: invoice.id },
          update: {
            status: invoice.status ?? 'paid',
            amountPaid: invoice.amount_paid,
            invoiceUrl: invoice.hosted_invoice_url ?? null,
          },
          create: {
            organizationId: org.id,
            stripeInvoiceId: invoice.id,
            amountPaid: invoice.amount_paid,
            currency: invoice.currency ?? 'inr',
            status: invoice.status ?? 'paid',
            planCode: org.plan.code,
            invoiceUrl: invoice.hosted_invoice_url ?? null,
          },
        });
      });
      break;
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      const stripeCustomerId =
        typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
      if (!stripeCustomerId) return;

      const org = await prisma.organization.findFirst({ where: { stripeCustomerId } });
      if (!org) return;

      // FR-44: Move to PAST_DUE with a 7-day grace period before feature restriction
      const gracePeriodEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await prisma.subscription.updateMany({
        where: { organizationId: org.id },
        data: {
          status: SubscriptionStatus.PAST_DUE,
          gracePeriodEndsAt,
        },
      });

      await invalidateOrganizationPlanCache(org.id);

      await recordAuditLog({
        organizationId: org.id,
        actorEmail: 'stripe-webhook@flowsuite.local',
        action: 'SUBSCRIPTION_PAYMENT_FAILED',
        targetType: 'Subscription',
        targetId: org.id,
        metadata: { gracePeriodEndsAt: gracePeriodEndsAt.toISOString() },
      });
      break;
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const stripeCustomerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
      if (!stripeCustomerId) return;

      const [org, freePlan] = await Promise.all([
        prisma.organization.findFirst({ where: { stripeCustomerId } }),
        prisma.plan.findUnique({ where: { code: 'FREE' } }),
      ]);
      if (!org || !freePlan) return;

      await prisma.$transaction([
        prisma.organization.update({
          where: { id: org.id },
          data: { planId: freePlan.id },
        }),
        prisma.subscription.updateMany({
          where: { organizationId: org.id },
          data: {
            planId: freePlan.id,
            status: SubscriptionStatus.EXPIRED,
            cancelAtPeriodEnd: false,
          },
        }),
      ]);

      await invalidateOrganizationPlanCache(org.id);

      await recordAuditLog({
        organizationId: org.id,
        actorEmail: 'stripe-webhook@flowsuite.local',
        action: 'SUBSCRIPTION_EXPIRED',
        targetType: 'Subscription',
        targetId: sub.id,
        metadata: { downgradedTo: 'FREE' },
      });
      break;
    }

    default:
      break;
  }
}
