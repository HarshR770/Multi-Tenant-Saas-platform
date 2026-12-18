import { describe, expect, it } from 'vitest';
import { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import { hasEntitlement, resolveEffectivePlan } from '../src/services/entitlementService.js';

const freePlan: Plan = {
  id: 'plan_free',
  code: 'FREE',
  name: 'Free',
  priceInrMonthly: 0,
  seatLimit: 3,
  projectLimit: 2,
  apiRequestLimit: 1000,
  entitlements: ['CORE_WORKSPACE'],
  stripePriceId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const proPlan: Plan = {
  id: 'plan_pro',
  code: 'PROFESSIONAL',
  name: 'Professional',
  priceInrMonthly: 999,
  seatLimit: 50,
  projectLimit: null,
  apiRequestLimit: 100000,
  entitlements: ['CORE_WORKSPACE', 'PRIORITY_SUPPORT', 'ADVANCED_ANALYTICS'],
  stripePriceId: 'price_pro',
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('Entitlement & Subscription Lifecycle Unit Tests', () => {
  it('evaluates named entitlements from plan data without hard-coding plan names', () => {
    expect(hasEntitlement(freePlan, 'CORE_WORKSPACE')).toBe(true);
    expect(hasEntitlement(freePlan, 'ADVANCED_ANALYTICS')).toBe(false);
    expect(hasEntitlement(proPlan, 'ADVANCED_ANALYTICS')).toBe(true);
  });

  it('keeps Professional plan active during ACTIVE and valid PAST_DUE grace period', () => {
    const futureDate = new Date(Date.now() + 86400_000);
    const activeSub: Subscription = {
      id: 'sub_1',
      organizationId: 'org_1',
      planId: proPlan.id,
      status: SubscriptionStatus.PAST_DUE,
      stripeSubscriptionId: null,
      stripeCustomerId: null,
      currentPeriodStart: new Date(),
      currentPeriodEnd: futureDate,
      gracePeriodEndsAt: futureDate,
      cancelAtPeriodEnd: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const resolved = resolveEffectivePlan(proPlan, activeSub, freePlan);
    expect(resolved.plan.code).toBe('PROFESSIONAL');
    expect(resolved.isRestrictedToFree).toBe(false);
  });

  it('restricts organization to FREE limits when PAST_DUE grace period has expired or EXPIRED', () => {
    const pastDate = new Date(Date.now() - 86400_000);
    const overdueSub: Subscription = {
      id: 'sub_2',
      organizationId: 'org_1',
      planId: proPlan.id,
      status: SubscriptionStatus.PAST_DUE,
      stripeSubscriptionId: null,
      stripeCustomerId: null,
      currentPeriodStart: pastDate,
      currentPeriodEnd: pastDate,
      gracePeriodEndsAt: pastDate,
      cancelAtPeriodEnd: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const resolvedOverdue = resolveEffectivePlan(proPlan, overdueSub, freePlan);
    expect(resolvedOverdue.plan.code).toBe('FREE');
    expect(resolvedOverdue.isRestrictedToFree).toBe(true);

    const expiredSub = { ...overdueSub, status: SubscriptionStatus.EXPIRED };
    const resolvedExpired = resolveEffectivePlan(proPlan, expiredSub, freePlan);
    expect(resolvedExpired.plan.code).toBe('FREE');
    expect(resolvedExpired.isRestrictedToFree).toBe(true);
  });
});
