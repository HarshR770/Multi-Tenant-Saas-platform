import { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import {
  deleteCacheKey,
  getCachedJson,
  getCounterValue,
  getCurrentPeriodMonth,
  incrementCounterWithTtl,
  setCachedJson,
} from '../lib/redis.js';

export type EntitlementKey = 'CORE_WORKSPACE' | 'PRIORITY_SUPPORT' | 'ADVANCED_ANALYTICS';

export interface EffectivePlanResult {
  plan: Plan;
  subscription: Subscription | null;
  isRestrictedToFree: boolean;
}

/**
 * Resolves an organization's effective plan taking Subscription Lifecycle States (Section 7.2) into account:
 * - TRIALING / ACTIVE / CANCELLED (while period not ended): active plan
 * - PAST_DUE: active plan during grace period; restricted to FREE once grace period ends
 * - EXPIRED: restricted to FREE
 */
export function resolveEffectivePlan(
  assignedPlan: Plan,
  subscription: Subscription | null,
  freePlan: Plan,
  now = new Date()
): EffectivePlanResult {
  if (!subscription) {
    return { plan: assignedPlan, subscription: null, isRestrictedToFree: false };
  }

  if (subscription.status === SubscriptionStatus.EXPIRED) {
    return { plan: freePlan, subscription, isRestrictedToFree: assignedPlan.code !== 'FREE' };
  }

  if (
    subscription.status === SubscriptionStatus.PAST_DUE &&
    subscription.gracePeriodEndsAt &&
    subscription.gracePeriodEndsAt.getTime() < now.getTime()
  ) {
    return { plan: freePlan, subscription, isRestrictedToFree: assignedPlan.code !== 'FREE' };
  }

  if (
    subscription.status === SubscriptionStatus.CANCELLED &&
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd.getTime() < now.getTime()
  ) {
    return { plan: freePlan, subscription, isRestrictedToFree: assignedPlan.code !== 'FREE' };
  }

  return { plan: assignedPlan, subscription, isRestrictedToFree: false };
}

/**
 * Named entitlement check (PRD Section 7.1): never compare plan names in business logic.
 */
export function hasEntitlement(plan: Pick<Plan, 'entitlements'>, entitlement: EntitlementKey): boolean {
  const list = Array.isArray(plan.entitlements) ? (plan.entitlements as unknown[]) : [];
  return list.includes(entitlement);
}

function orgPlanCacheKey(organizationId: string) {
  return `cache:org:plan:${organizationId}`;
}

export async function invalidateOrganizationPlanCache(organizationId: string): Promise<void> {
  await deleteCacheKey(orgPlanCacheKey(organizationId));
}

export async function getOrganizationEffectivePlan(organizationId: string): Promise<EffectivePlanResult> {
  const cached = await getCachedJson<EffectivePlanResult>(orgPlanCacheKey(organizationId));
  if (cached) {
    return cached;
  }

  const [org, freePlan] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: organizationId },
      include: { plan: true, subscription: true },
    }),
    prisma.plan.findUnique({ where: { code: 'FREE' } }),
  ]);

  if (!org) {
    throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
  }
  if (!freePlan) {
    throw new AppError(500, 'PLANS_NOT_SEEDED', 'Default Free plan is missing. Run database seed.');
  }

  const resolved = resolveEffectivePlan(org.plan, org.subscription, freePlan);
  await setCachedJson(orgPlanCacheKey(organizationId), resolved, 60);
  return resolved;
}

function nextUpgradeSuggestion(currentCode: string): string {
  if (currentCode === 'FREE') {
    return 'Upgrade to Starter (10 seats, 20 projects, 10,000 API requests/mo) or Professional to remove this limit.';
  }
  if (currentCode === 'STARTER') {
    return 'Upgrade to Professional (50 seats, unlimited projects, 100,000 API requests/mo) to remove this limit.';
  }
  return 'Contact support to increase your enterprise quota.';
}

export async function assertSeatLimitAvailable(
  organizationId: string,
  excludeInvitationId?: string
): Promise<void> {
  const [{ plan }, memberCount, pendingInviteCount] = await Promise.all([
    getOrganizationEffectivePlan(organizationId),
    prisma.membership.count({ where: { organizationId } }),
    prisma.invitation.count({
      where: {
        organizationId,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
        ...(excludeInvitationId ? { id: { not: excludeInvitationId } } : {}),
      },
    }),
  ]);

  const totalReservedSeats = memberCount + pendingInviteCount;
  if (totalReservedSeats >= plan.seatLimit) {
    throw new AppError(
      403,
      'PLAN_SEAT_LIMIT_REACHED',
      `Your ${plan.name} plan allows up to ${plan.seatLimit} seats (${memberCount} active, ${pendingInviteCount} pending invites). ${nextUpgradeSuggestion(plan.code)}`,
      {
        limit: plan.seatLimit,
        used: memberCount,
        pendingInvites: pendingInviteCount,
        currentPlan: plan.code,
      }
    );
  }
}

export async function assertProjectLimitAvailable(organizationId: string): Promise<void> {
  const [{ plan }, activeProjects] = await Promise.all([
    getOrganizationEffectivePlan(organizationId),
    prisma.project.count({
      where: { organizationId, status: 'ACTIVE' },
    }),
  ]);

  if (plan.projectLimit !== null && activeProjects >= plan.projectLimit) {
    throw new AppError(
      403,
      'PLAN_PROJECT_LIMIT_REACHED',
      `Your ${plan.name} plan allows up to ${plan.projectLimit} active projects. ${nextUpgradeSuggestion(plan.code)}`,
      {
        limit: plan.projectLimit,
        used: activeProjects,
        currentPlan: plan.code,
      }
    );
  }
}

export async function incrementAndCheckApiUsage(organizationId: string): Promise<{
  used: number;
  limit: number;
}> {
  const periodMonth = getCurrentPeriodMonth();
  const { plan } = await getOrganizationEffectivePlan(organizationId);
  const redisKey = `usage:api:${organizationId}:${periodMonth}`;

  // Increment in Redis (fast path)
  const redisCount = await incrementCounterWithTtl(redisKey, 60 * 60 * 24 * 35);

  // Sync to Postgres UsageCounter table so usage survives restarts and is queryable
  const dbCounter = await prisma.usageCounter.upsert({
    where: { organizationId_periodMonth: { organizationId, periodMonth } },
    update: { apiRequestsCount: { increment: 1 } },
    create: { organizationId, periodMonth, apiRequestsCount: 1 },
  });

  const used = Math.max(redisCount, dbCounter.apiRequestsCount);
  if (used > plan.apiRequestLimit) {
    throw new AppError(
      429,
      'PLAN_API_LIMIT_REACHED',
      `Your ${plan.name} plan allows up to ${plan.apiRequestLimit.toLocaleString()} API requests per month. ${nextUpgradeSuggestion(plan.code)}`,
      {
        limit: plan.apiRequestLimit,
        used,
        currentPlan: plan.code,
        periodMonth,
      }
    );
  }

  return { used, limit: plan.apiRequestLimit };
}

export async function getApiUsageCount(organizationId: string): Promise<number> {
  const periodMonth = getCurrentPeriodMonth();
  const redisKey = `usage:api:${organizationId}:${periodMonth}`;
  const [redisVal, dbCounter] = await Promise.all([
    getCounterValue(redisKey),
    prisma.usageCounter.findUnique({
      where: { organizationId_periodMonth: { organizationId, periodMonth } },
    }),
  ]);
  return Math.max(redisVal, dbCounter?.apiRequestsCount ?? 0);
}
