# PrismFlow — Multi-Tenant SaaS Workspace Platform

> Implementation of the **FlowSuite Core Module PRD** built with React, TypeScript, Express, PostgreSQL (Prisma), Redis (BullMQ), and Stripe (test mode + sandbox simulator).

## Features
- **Authentication & Security**: Bcrypt-hashed passwords, JWT access + rotating refresh tokens, password reset flow, and Redis-backed per-account failed login rate limiting.
- **Strict Multi-Tenancy**: Row-level `organization_id` isolation enforced on every database query from authenticated session context.
- **RBAC (4 Roles)**: `OWNER`, `ADMIN`, `MANAGER`, and `MEMBER` permissions enforced server-side and reflected in the UI.
- **Workspace Core**: Organization-scoped Projects, Tasks (with Member-scoped view & status updates), and Customer CRM records.
- **Subscriptions & Entitlements**: Configurable plans (`FREE`, `STARTER`, `PROFESSIONAL`) stored in PostgreSQL, enforced seat/project/API-request limits, named entitlements (`ADVANCED_ANALYTICS`), Stripe test-mode Checkout + Webhook lifecycle handling, and invoice history.
- **Audit Logs & Usage Dashboard**: Real-time usage metrics, Recharts task breakdown, and paginated filterable audit logs for Owners & Admins.
- **API Documentation**: Interactive OpenAPI 3.0 / Swagger UI at `http://localhost:4000/api/docs`.

---

## Quick Start with Docker (Recommended — Single Command)

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
2. (Optional for live Stripe checkout) Update `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in `.env` with your Stripe Test Mode keys.
3. Start PostgreSQL, Redis, Backend API (auto-migrates & seeds plans), and Frontend Web:
   ```bash
   docker compose up --build
   ```
4. Open the app:
   - **Frontend**: http://localhost:5173
   - **Backend API**: http://localhost:4000/api/v1/health
   - **Swagger Docs**: http://localhost:4000/api/docs

---

## Local Development (Without Docker for App Servers)

If you run PostgreSQL and Redis via Docker (or locally) and want hot-reloading for `api` and `web`:

```bash
# 1. Start only Postgres & Redis
docker compose up -d postgres redis

# 2. Install dependencies
npm install

# 3. Copy .env for backend
cp .env.example apps/api/.env

# 4. Push schema & seed plans
npm --workspace=apps/api run db:push
npm --workspace=apps/api run db:seed

# 5. Run API & Web in separate terminals
npm run dev:api
npm run dev:web
```

---

## Stripe Test-Mode Webhooks (Local Verification)

1. Install the [Stripe CLI](https://stripe.com/docs/stripe-cli) and log in:
   ```bash
   stripe login
   ```
2. Forward test webhooks to your local API:
   ```bash
   stripe listen --forward-to localhost:4000/api/v1/billing/webhook
   ```
3. Copy the printed `whsec_...` signing secret into `STRIPE_WEBHOOK_SECRET` in `.env` and restart the API.

---

## Running Automated Tests & Coverage

```bash
npm test
npm run test:coverage
```

Tests verify authentication, token rotation, failed-login rate limiting, cross-tenant isolation (Org A vs Org B), all 4 RBAC roles, Free plan seat/project limits, and Stripe webhook plan upgrades.

---

## Cloud Deployment Path (Render / Railway / Fly.io)
1. Provision managed **PostgreSQL** and **Redis** services on Render or Railway.
2. Deploy `apps/api` using `apps/api/Dockerfile` with environment variables from `.env.example` (set `NODE_ENV=production`, strong JWT secrets, `APP_URL` pointing to your deployed frontend, and Stripe test keys).
3. Deploy `apps/web` as a static site (build command `npm run build`, publish directory `dist`, `VITE_API_URL=https://<your-api-domain>/api/v1`) or via `apps/web/Dockerfile`.
4. Point your Stripe test-mode webhook endpoint in the Stripe Dashboard to `https://<your-api-domain>/api/v1/billing/webhook`.
