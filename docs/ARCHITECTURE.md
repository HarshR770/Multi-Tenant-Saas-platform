# FlowSuite Architecture Note: Multi-Tenancy & Entitlement Design

## 1. System Topology
FlowSuite follows a three-tier architecture:
- **Client (`apps/web`)**: React + TypeScript SPA styled with Tailwind CSS, using TanStack Query for server-state synchronization and Recharts for workspace usage/task visualizations.
- **API (`apps/api`)**: Stateless Node.js + Express + TypeScript REST API documented via OpenAPI 3.0 (`/api/docs`).
- **Data & Jobs**: PostgreSQL (managed via Prisma ORM) as the authoritative multi-tenant system of record, paired with Redis + BullMQ for low-latency monthly API usage counters, per-account login rate limiting, and scheduled monthly counter resets.

## 2. Multi-Tenant Isolation Model
FlowSuite uses a **shared-database, shared-schema, row-level tenant isolation** strategy:
- Every tenant-owned table (`memberships`, `invitations`, `projects`, `project_members`, `tasks`, `customers`, `subscriptions`, `invoices`, `usage_counters`, `audit_logs`) carries a mandatory `organization_id` foreign key indexed for fast tenant-scoped queries.
- **Session-Resolved Tenant Context**: Client payloads never dictate tenant scope. On every protected request, `authenticate` verifies the JWT signature and resolves the live `User` + `Membership` from PostgreSQL (`req.auth.organizationId`, `req.auth.role`).
- **4-Question Authorization Rule (PRD Section 4.1)**:
  1. *Who is the authenticated user?* -> Validated JWT Bearer token (`req.auth.userId`).
  2. *Which organization does the resource belong to?* -> Every `findFirst`, `findMany`, `update`, and `delete` includes `organizationId: req.auth.organizationId` in the `WHERE` clause (cross-tenant ID guesses return `404`).
  3. *Is the user a member of that organization?* -> Verified via live `Membership` lookup (single-organization membership enforced with a unique `userId` constraint).
  4. *Does the user's role permit this action?* -> Enforced server-side via `requireRole(...)` and resource-level checks (e.g., `MEMBER` users can only read assigned projects/tasks and only update `status` on tasks assigned to them).

## 3. Data-Driven Plan & Entitlement Pattern
Subscription tiers (`FREE`, `STARTER`, `PROFESSIONAL`) are stored as configuration rows in the `plans` table rather than hard-coded constants:
- **Limits**: `seatLimit`, `projectLimit` (`null` = unlimited), and `apiRequestLimit` are checked server-side before creating invitations, projects, or processing API traffic.
- **Named Entitlements**: Feature access (e.g. `ADVANCED_ANALYTICS`) is stored as a JSON array on `Plan.entitlements` and evaluated via `hasEntitlement(effectivePlan, 'ADVANCED_ANALYTICS')`, avoiding brittle plan-name string comparisons.
- **Subscription Lifecycle States**: `resolveEffectivePlan(...)` maps `TRIALING`, `ACTIVE`, `PAST_DUE` (within grace period), `CANCELLED` (until `currentPeriodEnd`), and `EXPIRED` (or expired `PAST_DUE` grace period). Restricted organizations automatically fall back to `FREE` plan limits without deleting existing data.

## 4. Billing & Audit Integrity
- Stripe test-mode Checkout Sessions (`POST /api/v1/billing/checkout`) are restricted to `OWNER`.
- Plan upgrades and payment failures take effect only after signature-verified webhook events (`POST /api/v1/billing/webhook` mounted with `express.raw` before JSON body parsing).
- Sensitive mutations (`ORGANIZATION_CREATED`, `MEMBER_INVITED`, `INVITATION_ACCEPTED`, `MEMBER_ROLE_CHANGED`, `MEMBER_REMOVED`, `PLAN_CHANGED`, `SUBSCRIPTION_CANCELLED`, `SUBSCRIPTION_PAYMENT_FAILED`) append immutable rows to `audit_logs`.
