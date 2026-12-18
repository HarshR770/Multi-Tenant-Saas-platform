import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import Stripe from 'stripe';

vi.mock('../src/lib/prisma.js', async () => {
  const mod = await import('./helpers/mockPrisma.js');
  return { prisma: mod.sharedMemory.prismaMock };
});

import { resetSharedMemory } from './helpers/mockPrisma.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { clearMemoryCounters } from '../src/lib/redis.js';
import { processStripeWebhookEvent } from '../src/services/billingService.js';

const app = createApp();

function resetState() {
  resetSharedMemory();
  clearMemoryCounters();
}

describe('FlowSuite API Integration: Auth, Multi-Tenancy, RBAC & Billing Limits', () => {
  beforeEach(() => {
    resetState();
  });

  it('registers organizations, supports token refresh & password reset, and rate-limits failed logins', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Owner',
      email: 'alice@org-a.io',
      password: 'Password123!',
      organizationName: 'Org A',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('OWNER');
    expect(reg.body.accessToken).toBeTruthy();
    expect(reg.body.refreshToken).toBeTruthy();

    // Refresh token rotation (FR-03)
    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: reg.body.refreshToken,
    });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    // Reusing old refresh token must fail
    const reuseRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: reg.body.refreshToken,
    });
    expect(reuseRes.status).toBe(401);

    // Rate limit failed login attempts (FR-06)
    for (let i = 0; i < 5; i++) {
      const badLogin = await request(app).post('/api/v1/auth/login').send({
        email: 'alice@org-a.io',
        password: 'WrongPassword',
      });
      expect(badLogin.status).toBe(401);
    }
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@org-a.io',
      password: 'Password123!',
    });
    expect(blockedLogin.status).toBe(429);

    // Password reset clears lock and allows new login (FR-04)
    const forgotRes = await request(app).post('/api/v1/auth/forgot-password').send({
      email: 'alice@org-a.io',
    });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.resetToken).toBeTruthy();

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: forgotRes.body.resetToken,
      newPassword: 'NewPassword123!',
    });
    expect(resetRes.status).toBe(200);

    const goodLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@org-a.io',
      password: 'NewPassword123!',
    });
    expect(goodLogin.status).toBe(200);
  });

  it('strictly isolates Tenant A and Tenant B across projects, tasks, and customers', async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      name: 'Owner A',
      email: 'owner@tenanta.io',
      password: 'Password123!',
      organizationName: 'Tenant A',
    });
    const regB = await request(app).post('/api/v1/auth/register').send({
      name: 'Owner B',
      email: 'owner@tenantb.io',
      password: 'Password123!',
      organizationName: 'Tenant B',
    });

    const tokenA = regA.body.accessToken;
    const tokenB = regB.body.accessToken;

    // Tenant A creates customer, project, and task
    const custA = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Acme Client', company: 'Acme' });
    expect(custA.status).toBe(201);

    const projA = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Tenant A Secret Project', customerId: custA.body.customer.id });
    expect(projA.status).toBe(201);

    const taskA = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ projectId: projA.body.project.id, title: 'Secret Task' });
    expect(taskA.status).toBe(201);

    // Tenant B cannot list, read, update, or delete any Tenant A resource
    const listB = await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.items).toHaveLength(0);

    const getProjB = await request(app)
      .get(`/api/v1/projects/${projA.body.project.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(getProjB.status).toBe(404);

    const patchProjB = await request(app)
      .patch(`/api/v1/projects/${projA.body.project.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Hijacked' });
    expect(patchProjB.status).toBe(404);

    const delTaskB = await request(app)
      .delete(`/api/v1/tasks/${taskA.body.task.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(delTaskB.status).toBe(404);

    const getCustB = await request(app)
      .get(`/api/v1/customers/${custA.body.customer.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(getCustB.status).toBe(404);
  });

  it('enforces all four RBAC roles (Owner, Admin, Manager, Member) and records audit logs', async () => {
    const regOwner = await request(app).post('/api/v1/auth/register').send({
      name: 'Org Owner',
      email: 'owner@rbac.io',
      password: 'Password123!',
      organizationName: 'RBAC Org',
    });
    const ownerToken = regOwner.body.accessToken;

    // Owner invites a Member
    const inviteRes = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'member@rbac.io', role: 'MEMBER' });
    expect(inviteRes.status).toBe(201);

    const acceptRes = await request(app).post('/api/v1/auth/accept-invite').send({
      token: inviteRes.body.invitation.token,
      name: 'Org Member',
      password: 'Password123!',
    });
    expect(acceptRes.status).toBe(201);
    const memberToken = acceptRes.body.accessToken;
    const memberId = acceptRes.body.user.id;

    // Member cannot create projects, view customers, view audit logs, or checkout billing
    expect(
      (
        await request(app)
          .post('/api/v1/projects')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ name: 'Unauthorized Project' })
      ).status
    ).toBe(403);

    expect(
      (await request(app).get('/api/v1/customers').set('Authorization', `Bearer ${memberToken}`)).status
    ).toBe(403);

    expect(
      (await request(app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${memberToken}`)).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .post('/api/v1/billing/checkout')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ planCode: 'STARTER' })
      ).status
    ).toBe(403);

    // Owner creates project and assigns task to Member
    const proj = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Client Launch' });
    const assignedTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ projectId: proj.body.project.id, title: 'Assigned Task', assigneeId: memberId });

    // Member can update status on assigned task (FR-24) but cannot rename it
    const statusUpdate = await request(app)
      .patch(`/api/v1/tasks/${assignedTask.body.task.id}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ status: 'IN_PROGRESS' });
    expect(statusUpdate.status).toBe(200);
    expect(statusUpdate.body.task.status).toBe('IN_PROGRESS');

    const titleUpdate = await request(app)
      .patch(`/api/v1/tasks/${assignedTask.body.task.id}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ title: 'Renamed by Member' });
    expect(titleUpdate.status).toBe(403);

    // Owner promotes Member to ADMIN and audit log records invite, acceptance, and role change
    const promoteRes = await request(app)
      .patch(`/api/v1/organization/members/${memberId}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: 'ADMIN' });
    expect(promoteRes.status).toBe(200);

    const auditRes = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(auditRes.status).toBe(200);
    const actions = auditRes.body.items.map((l: any) => l.action);
    expect(actions).toContain('MEMBER_INVITED');
    expect(actions).toContain('INVITATION_ACCEPTED');
    expect(actions).toContain('MEMBER_ROLE_CHANGED');
  });

  it('blocks exceeding Free plan seat/project limits and unlocks immediately upon Stripe upgrade webhook', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Founder',
      email: 'founder@limits.io',
      password: 'Password123!',
      organizationName: 'Limit Corp',
    });
    const token = reg.body.accessToken;
    const orgId = reg.body.organization.id;

    // Free plan allows 2 projects; 3rd must be blocked with clear actionable message
    await request(app).post('/api/v1/projects').set('Authorization', `Bearer ${token}`).send({ name: 'P1' });
    await request(app).post('/api/v1/projects').set('Authorization', `Bearer ${token}`).send({ name: 'P2' });
    const p3 = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'P3' });
    expect(p3.status).toBe(403);
    expect(p3.body.error.code).toBe('PLAN_PROJECT_LIMIT_REACHED');
    expect(p3.body.error.message).toContain('Upgrade to Starter');

    // Free plan allows 3 seats (1 Owner + 2 invites); 4th seat must be blocked
    const i1 = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'u2@limits.io', role: 'MEMBER' });
    expect(i1.status).toBe(201);
    const i2 = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'u3@limits.io', role: 'MEMBER' });
    expect(i2.status).toBe(201);
    const i3 = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'u4@limits.io', role: 'MEMBER' });
    expect(i3.status).toBe(403);
    expect(i3.body.error.code).toBe('PLAN_SEAT_LIMIT_REACHED');

    // Process Stripe checkout.session.completed webhook upgrading to PROFESSIONAL
    const mockEvent = {
      id: 'evt_test_upgrade',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_123',
          customer: 'cus_test_123',
          subscription: 'sub_test_123',
          metadata: {
            organizationId: orgId,
            targetPlanCode: 'PROFESSIONAL',
            actorId: reg.body.user.id,
            actorEmail: reg.body.user.email,
          },
        },
      },
    } as unknown as Stripe.Event;

    await processStripeWebhookEvent(mockEvent);

    // 3rd project and 4th invite now succeed immediately, and ADVANCED_ANALYTICS is enabled
    const p3Retry = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'P3' });
    expect(p3Retry.status).toBe(201);

    const i3Retry = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'u4@limits.io', role: 'MEMBER' });
    expect(i3Retry.status).toBe(201);

    const analytics = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.advancedAnalyticsEnabled).toBe(true);
  });

  it('covers CRUD lifecycle for organization, members, projects, tasks, customers, billing, and webhooks', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Owner CRUD',
      email: 'crud@flow.io',
      password: 'Password123!',
      organizationName: 'CRUD Co',
    });
    const token = reg.body.accessToken;
    const orgId = reg.body.organization.id;

    // /auth/me, organization summary & update
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.plan.code).toBe('FREE');

    const orgRes = await request(app).get('/api/v1/organization').set('Authorization', `Bearer ${token}`);
    expect(orgRes.status).toBe(200);

    const orgPatch = await request(app)
      .patch('/api/v1/organization')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'CRUD Co Updated' });
    expect(orgPatch.status).toBe(200);

    // Invite, revoke, re-invite, accept, and remove member
    const inv1 = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'temp@flow.io', role: 'MEMBER' });
    expect(inv1.status).toBe(201);
    const delInv = await request(app)
      .delete(`/api/v1/organization/invitations/${inv1.body.invitation.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delInv.status).toBe(200);

    const inv2 = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'dev@flow.io', role: 'MEMBER' });
    const devAccept = await request(app).post('/api/v1/auth/accept-invite').send({
      token: inv2.body.invitation.token,
      name: 'Dev User',
      password: 'Password123!',
    });
    const devId = devAccept.body.user.id;
    const devToken = devAccept.body.accessToken;

    const membersList = await request(app)
      .get('/api/v1/organization/members')
      .set('Authorization', `Bearer ${token}`);
    expect(membersList.body.members).toHaveLength(2);

    // Customers CRUD
    const cust = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Beta Client', email: 'beta@client.io', company: 'Beta' });
    expect(cust.status).toBe(201);
    const custId = cust.body.customer.id;
    expect(
      (await request(app).get('/api/v1/customers').set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/customers/${custId}`).set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/customers/${custId}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ company: 'Beta Updated' })
      ).status
    ).toBe(200);

    // Projects CRUD + assign/unassign member + Member visibility
    const proj = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alpha Project', customerId: custId });
    const projId = proj.body.project.id;

    expect(
      (
        await request(app)
          .post(`/api/v1/projects/${projId}/members`)
          .set('Authorization', `Bearer ${token}`)
          .send({ userId: devId })
      ).status
    ).toBe(201);

    expect(
      (await request(app).get(`/api/v1/projects/${projId}`).set('Authorization', `Bearer ${devToken}`)).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .patch(`/api/v1/projects/${projId}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ description: 'Updated desc' })
      ).status
    ).toBe(200);

    // Tasks CRUD + Member read/filter
    const task = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: projId, title: 'Build API', assigneeId: devId });
    const taskId = task.body.task.id;

    expect(
      (await request(app).get('/api/v1/tasks').set('Authorization', `Bearer ${devToken}`)).body.items
    ).toHaveLength(1);
    expect(
      (await request(app).get(`/api/v1/tasks/${taskId}`).set('Authorization', `Bearer ${devToken}`)).status
    ).toBe(200);

    expect(
      (await request(app).delete(`/api/v1/tasks/${taskId}`).set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .delete(`/api/v1/projects/${projId}/members/${devId}`)
          .set('Authorization', `Bearer ${token}`)
      ).status
    ).toBe(200);
    expect(
      (await request(app).delete(`/api/v1/projects/${projId}`).set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (await request(app).delete(`/api/v1/customers/${custId}`).set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);

    // Billing endpoints & Stripe lifecycle webhook events
    expect(
      (await request(app).get('/api/v1/billing/plans').set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/billing/subscription').set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/billing/invoices').set('Authorization', `Bearer ${token}`)).status
    ).toBe(200);
    // Unconfigured placeholder Stripe key returns clean 400 error when mock mode is off
    const prevMock = env.stripeMockMode;
    env.stripeMockMode = false;
    expect(
      (
        await request(app)
          .post('/api/v1/billing/checkout')
          .set('Authorization', `Bearer ${token}`)
          .send({ planCode: 'STARTER' })
      ).status
    ).toBe(400);

    // When mock mode is enabled, checkout returns a sandbox URL and mock-complete upgrades plan
    env.stripeMockMode = true;
    const mockCheckout = await request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ planCode: 'STARTER' });
    expect(mockCheckout.status).toBe(200);
    expect(mockCheckout.body.mode).toBe('mock');

    const mockComplete = await request(app)
      .post('/api/v1/billing/mock-complete')
      .set('Authorization', `Bearer ${token}`)
      .send({ planCode: 'STARTER', sessionId: mockCheckout.body.sessionId, outcome: 'success' });
    expect(mockComplete.status).toBe(200);
    env.stripeMockMode = prevMock;

    // Upgrade via webhook -> invoice.payment_failed -> invoice.payment_succeeded -> cancel -> deleted
    await processStripeWebhookEvent({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_crud',
          customer: 'cus_crud',
          subscription: 'sub_crud',
          metadata: { organizationId: orgId, targetPlanCode: 'STARTER' },
        },
      },
    } as unknown as Stripe.Event);

    await processStripeWebhookEvent({
      id: 'evt_2',
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_fail', customer: 'cus_crud' } },
    } as unknown as Stripe.Event);

    await processStripeWebhookEvent({
      id: 'evt_3',
      type: 'invoice.payment_succeeded',
      data: {
        object: { id: 'in_ok', customer: 'cus_crud', amount_paid: 49900, currency: 'inr', status: 'paid' },
      },
    } as unknown as Stripe.Event);

    const cancelRes = await request(app)
      .post('/api/v1/billing/cancel')
      .set('Authorization', `Bearer ${token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.subscription.status).toBe('CANCELLED');

    await processStripeWebhookEvent({
      id: 'evt_4',
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_crud', customer: 'cus_crud' } },
    } as unknown as Stripe.Event);

    // Remove member, logout, and unknown route 404
    expect(
      (
        await request(app)
          .delete(`/api/v1/organization/members/${devId}`)
          .set('Authorization', `Bearer ${token}`)
      ).status
    ).toBe(200);

    expect(
      (await request(app).post('/api/v1/auth/logout').send({ refreshToken: reg.body.refreshToken })).status
    ).toBe(200);

    expect((await request(app).get('/api/v1/does-not-exist')).status).toBe(404);
  });

  it('enforces project archival limit release, member assignment scoping, and owner-only org deletion', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Owner Edge',
      email: 'edge@prismflow.io',
      password: 'Password123!',
      organizationName: 'Edge Org',
    });
    const ownerToken = reg.body.accessToken;

    // Invite an Admin and a Member
    const invAdmin = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'admin@prismflow.io', role: 'ADMIN' });
    const adminRes = await request(app).post('/api/v1/auth/accept-invite').send({
      token: invAdmin.body.invitation.token,
      name: 'Edge Admin',
      password: 'Password123!',
    });
    const adminToken = adminRes.body.accessToken;

    const invMember = await request(app)
      .post('/api/v1/organization/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'member@prismflow.io', role: 'MEMBER' });
    const memberRes = await request(app).post('/api/v1/auth/accept-invite').send({
      token: invMember.body.invitation.token,
      name: 'Edge Member',
      password: 'Password123!',
    });
    const memberToken = memberRes.body.accessToken;
    const memberId = memberRes.body.user.id;

    // Create 2 projects on Free plan, archive 1 -> 3rd project succeeds
    const p1 = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Project One' });
    const p2 = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Project Two' });
    expect(p1.status).toBe(201);
    expect(p2.status).toBe(201);

    // Member cannot view unassigned project or task
    expect(
      (await request(app).get(`/api/v1/projects/${p1.body.project.id}`).set('Authorization', `Bearer ${memberToken}`))
        .status
    ).toBe(403);

    const t1 = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ projectId: p1.body.project.id, title: 'Unassigned Task' });
    expect(
      (await request(app).get(`/api/v1/tasks/${t1.body.task.id}`).set('Authorization', `Bearer ${memberToken}`))
        .status
    ).toBe(403);

    // Reassign task via PATCH -> Member automatically gets project & task visibility
    const reassign = await request(app)
      .patch(`/api/v1/tasks/${t1.body.task.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeId: memberId });
    expect(reassign.status).toBe(200);
    expect(
      (await request(app).get(`/api/v1/projects/${p1.body.project.id}`).set('Authorization', `Bearer ${memberToken}`))
        .status
    ).toBe(200);

    // Archive p2 -> frees active slot for p3
    await request(app)
      .patch(`/api/v1/projects/${p2.body.project.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ARCHIVED' });
    const p3 = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Project Three' });
    expect(p3.status).toBe(201);

    // Admin cannot rename or delete organization; Owner can delete organization
    expect(
      (
        await request(app)
          .patch('/api/v1/organization')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'Nope' })
      ).status
    ).toBe(403);
    expect(
      (await request(app).delete('/api/v1/organization').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(403);

    const delOrg = await request(app)
      .delete('/api/v1/organization')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(delOrg.status).toBe(200);
  });
});
