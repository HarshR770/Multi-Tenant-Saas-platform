import { SubscriptionStatus } from '@prisma/client';

let seq = 1;
const cuid = (prefix: string) =>
  `c${prefix.replace(/[^a-z0-9]/g, '').slice(0, 3).padEnd(3, 'x')}${String(seq++).padStart(21, '0')}`;

export function createInMemoryDb() {
  const plans = [
    {
      id: cuid('plan'),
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
    },
    {
      id: cuid('plan'),
      code: 'STARTER',
      name: 'Starter',
      priceInrMonthly: 499,
      seatLimit: 10,
      projectLimit: 20,
      apiRequestLimit: 10000,
      entitlements: ['CORE_WORKSPACE', 'PRIORITY_SUPPORT'],
      stripePriceId: 'price_starter_placeholder',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: cuid('plan'),
      code: 'PROFESSIONAL',
      name: 'Professional',
      priceInrMonthly: 999,
      seatLimit: 50,
      projectLimit: null,
      apiRequestLimit: 100000,
      entitlements: ['CORE_WORKSPACE', 'PRIORITY_SUPPORT', 'ADVANCED_ANALYTICS'],
      stripePriceId: 'price_professional_placeholder',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const db = {
    plans: [...plans],
    organizations: [] as any[],
    users: [] as any[],
    memberships: [] as any[],
    refreshTokens: [] as any[],
    invitations: [] as any[],
    subscriptions: [] as any[],
    invoices: [] as any[],
    customers: [] as any[],
    projects: [] as any[],
    projectMembers: [] as any[],
    tasks: [] as any[],
    usageCounters: [] as any[],
    auditLogs: [] as any[],
  };

  const matchWhere = (row: any, where: any): boolean => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchWhere(row, sub))) return false;
        continue;
      }
      if (k === 'members' && v && typeof v === 'object' && 'some' in v) {
        const sub = (v as any).some;
        const ok = db.projectMembers.some(
          (pm) => pm.projectId === row.id && matchWhere(pm, sub)
        );
        if (!ok) return false;
        continue;
      }
      if (k === 'tasks' && v && typeof v === 'object' && 'some' in v) {
        const sub = (v as any).some;
        const ok = db.tasks.some((t) => t.projectId === row.id && matchWhere(t, sub));
        if (!ok) return false;
        continue;
      }
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('gt' in v && !(row[k] instanceof Date && row[k].getTime() > (v as any).gt.getTime())) {
          return false;
        }
        if ('lt' in v && !(row[k] instanceof Date && row[k].getTime() < (v as any).lt.getTime())) {
          return false;
        }
        if ('in' in v && !(v as any).in.includes(row[k])) {
          return false;
        }
        if ('not' in v && row[k] === (v as any).not) {
          return false;
        }
        if ('contains' in v) {
          const hay = String(row[k] ?? '').toLowerCase();
          const needle = String((v as any).contains).toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        continue;
      }
      if (row[k] !== v) return false;
    }
    return true;
  };

  const hydrateProject = (p: any, include?: any) => {
    if (!p) return null;
    const out = { ...p };
    if (include?.customer) {
      out.customer = db.customers.find((c) => c.id === p.customerId) ?? null;
    }
    if (include?.members) {
      out.members = db.projectMembers
        .filter((pm) => pm.projectId === p.id)
        .map((pm) => ({
          ...pm,
          user: db.users.find((u) => u.id === pm.userId) ?? null,
        }));
    }
    if (include?.tasks) {
      const taskWhere = include.tasks.where;
      out.tasks = db.tasks
        .filter((t) => t.projectId === p.id && matchWhere(t, taskWhere))
        .map((t) => ({
          ...t,
          assignee: db.users.find((u) => u.id === t.assigneeId) ?? null,
        }));
    }
    if (include?._count) {
      out._count = { tasks: db.tasks.filter((t) => t.projectId === p.id).length };
    }
    return out;
  };

  const prismaMock: any = {
    $queryRaw: async () => [{ '?column?': 1 }],
    $transaction: async (arg: any) => {
      if (typeof arg === 'function') {
        return arg(prismaMock);
      }
      return Promise.all(arg);
    },
    plan: {
      findUnique: async ({ where }: any) =>
        db.plans.find((p) => (where.id ? p.id === where.id : p.code === where.code)) ?? null,
      findMany: async () => [...db.plans].sort((a, b) => a.priceInrMonthly - b.priceInrMonthly),
    },
    organization: {
      create: async ({ data }: any) => {
        const org = {
          id: cuid('org'),
          status: 'ACTIVE',
          stripeCustomerId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.organizations.push(org);
        return org;
      },
      findUnique: async ({ where, include }: any) => {
        const org = db.organizations.find((o) => o.id === where.id) ?? null;
        if (!org) return null;
        const out: any = { ...org };
        if (include?.plan) out.plan = db.plans.find((p) => p.id === org.planId) ?? null;
        if (include?.subscription)
          out.subscription = db.subscriptions.find((s) => s.organizationId === org.id) ?? null;
        return out;
      },
      findFirst: async ({ where, include }: any) => {
        const org = db.organizations.find((o) => matchWhere(o, where)) ?? null;
        if (!org) return null;
        const out: any = { ...org };
        if (include?.plan) out.plan = db.plans.find((p) => p.id === org.planId) ?? null;
        return out;
      },
      update: async ({ where, data }: any) => {
        const org = db.organizations.find((o) => o.id === where.id);
        Object.assign(org, data, { updatedAt: new Date() });
        return org;
      },
      delete: async ({ where }: any) => {
        const idx = db.organizations.findIndex((o) => o.id === where.id);
        const [removed] = db.organizations.splice(idx, 1);
        return removed;
      },
    },
    user: {
      create: async ({ data }: any) => {
        const user = {
          id: cuid('usr'),
          resetTokenHash: null,
          resetTokenExpiresAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.users.push(user);
        return user;
      },
      findUnique: async ({ where, include }: any) => {
        const user =
          db.users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) ?? null;
        if (!user) return null;
        const out: any = { ...user };
        if (include?.membership) {
          const m = db.memberships.find((mb) => mb.userId === user.id) ?? null;
          if (m && include.membership?.include?.organization) {
            out.membership = {
              ...m,
              organization: db.organizations.find((o) => o.id === m.organizationId) ?? null,
            };
          } else {
            out.membership = m;
          }
        }
        return out;
      },
      findFirst: async ({ where }: any) => db.users.find((u) => matchWhere(u, where)) ?? null,
      update: async ({ where, data }: any) => {
        const user = db.users.find((u) => u.id === where.id);
        Object.assign(user, data, { updatedAt: new Date() });
        return user;
      },
      deleteMany: async ({ where }: any) => {
        const before = db.users.length;
        db.users = db.users.filter((u) => !matchWhere(u, where));
        return { count: before - db.users.length };
      },
    },
    membership: {
      create: async ({ data }: any) => {
        const m = { id: cuid('mem'), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.memberships.push(m);
        return m;
      },
      count: async ({ where }: any) => db.memberships.filter((m) => matchWhere(m, where)).length,
      findMany: async ({ where, include }: any) =>
        db.memberships
          .filter((m) => matchWhere(m, where))
          .map((m) => ({
            ...m,
            ...(include?.user ? { user: db.users.find((u) => u.id === m.userId) } : {}),
          })),
      findFirst: async ({ where, include }: any) => {
        const m = db.memberships.find((mb) => matchWhere(mb, where)) ?? null;
        if (!m) return null;
        return {
          ...m,
          ...(include?.user ? { user: db.users.find((u) => u.id === m.userId) } : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const m = db.memberships.find((mb) => mb.id === where.id);
        Object.assign(m, data, { updatedAt: new Date() });
        return m;
      },
      delete: async ({ where }: any) => {
        const idx = db.memberships.findIndex((m) => m.id === where.id);
        const [removed] = db.memberships.splice(idx, 1);
        return removed;
      },
    },
    refreshToken: {
      create: async ({ data }: any) => {
        const rt = { id: cuid('rt'), revokedAt: null, createdAt: new Date(), ...data };
        db.refreshTokens.push(rt);
        return rt;
      },
      findUnique: async ({ where }: any) =>
        db.refreshTokens.find((rt) => rt.tokenHash === where.tokenHash) ?? null,
      update: async ({ where, data }: any) => {
        const rt = db.refreshTokens.find((r) => r.id === where.id);
        Object.assign(rt, data);
        return rt;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const rt of db.refreshTokens) {
          if (matchWhere(rt, where)) {
            Object.assign(rt, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    invitation: {
      create: async ({ data }: any) => {
        const inv = { id: cuid('inv'), acceptedAt: null, createdAt: new Date(), ...data };
        db.invitations.push(inv);
        return inv;
      },
      count: async ({ where }: any) => db.invitations.filter((i) => matchWhere(i, where)).length,
      findMany: async ({ where }: any) => db.invitations.filter((i) => matchWhere(i, where)),
      findFirst: async ({ where }: any) => db.invitations.find((i) => matchWhere(i, where)) ?? null,
      findUnique: async ({ where, include }: any) => {
        const inv = db.invitations.find((i) => i.token === where.token) ?? null;
        if (!inv) return null;
        return {
          ...inv,
          ...(include?.organization
            ? { organization: db.organizations.find((o) => o.id === inv.organizationId) }
            : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const inv = db.invitations.find((i) => i.id === where.id);
        Object.assign(inv, data);
        return inv;
      },
      delete: async ({ where }: any) => {
        const idx = db.invitations.findIndex((i) => i.id === where.id);
        const [removed] = db.invitations.splice(idx, 1);
        return removed;
      },
    },
    subscription: {
      create: async ({ data }: any) => {
        const s = {
          id: cuid('sub'),
          status: SubscriptionStatus.ACTIVE,
          stripeSubscriptionId: null,
          stripeCustomerId: null,
          gracePeriodEndsAt: null,
          cancelAtPeriodEnd: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        db.subscriptions.push(s);
        return s;
      },
      findUnique: async ({ where, include }: any) => {
        const s = db.subscriptions.find((sub) => sub.organizationId === where.organizationId) ?? null;
        if (!s) return null;
        return {
          ...s,
          ...(include?.plan ? { plan: db.plans.find((p) => p.id === s.planId) } : {}),
        };
      },
      upsert: async ({ where, update, create }: any) => {
        const existing = db.subscriptions.find((s) => s.organizationId === where.organizationId);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        return prismaMock.subscription.create({ data: create });
      },
      update: async ({ where, data }: any) => {
        const s = db.subscriptions.find((sub) => sub.organizationId === where.organizationId);
        Object.assign(s, data, { updatedAt: new Date() });
        return s;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of db.subscriptions) {
          if (matchWhere(s, where)) {
            Object.assign(s, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    invoice: {
      findMany: async ({ where }: any) => db.invoices.filter((i) => matchWhere(i, where)),
      upsert: async ({ where, update, create }: any) => {
        const existing = db.invoices.find((i) => i.stripeInvoiceId === where.stripeInvoiceId);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const inv = { id: cuid('invc'), createdAt: new Date(), ...create };
        db.invoices.push(inv);
        return inv;
      },
    },
    customer: {
      create: async ({ data, include }: any) => {
        const c = { id: cuid('cus'), status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date(), ...data };
        db.customers.push(c);
        return {
          ...c,
          ...(include?.projects ? { projects: [] } : {}),
        };
      },
      findMany: async ({ where, skip = 0, take = 20 }: any) =>
        db.customers
          .filter((c) => matchWhere(c, where))
          .slice(skip, skip + take)
          .map((c) => ({
            ...c,
            projects: db.projects.filter((p) => p.customerId === c.id),
          })),
      count: async ({ where }: any) => db.customers.filter((c) => matchWhere(c, where)).length,
      findFirst: async ({ where }: any) => db.customers.find((c) => matchWhere(c, where)) ?? null,
      update: async ({ where, data }: any) => {
        const c = db.customers.find((x) => x.id === where.id);
        Object.assign(c, data, { updatedAt: new Date() });
        return { ...c, projects: db.projects.filter((p) => p.customerId === c.id) };
      },
      delete: async ({ where }: any) => {
        const idx = db.customers.findIndex((c) => c.id === where.id);
        const [removed] = db.customers.splice(idx, 1);
        return removed;
      },
    },
    project: {
      create: async ({ data, include }: any) => {
        const { members, ...rest } = data;
        const p = { id: cuid('prj'), status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date(), ...rest };
        db.projects.push(p);
        if (members?.create) {
          for (const m of members.create) {
            db.projectMembers.push({ id: cuid('pm'), projectId: p.id, createdAt: new Date(), ...m });
          }
        }
        return hydrateProject(p, include);
      },
      findMany: async ({ where, skip = 0, take = 20, include }: any) =>
        db.projects
          .filter((p) => matchWhere(p, where))
          .slice(skip, skip + take)
          .map((p) => hydrateProject(p, include)),
      count: async ({ where }: any) => db.projects.filter((p) => matchWhere(p, where)).length,
      findFirst: async ({ where, include }: any) => {
        const p = db.projects.find((x) => matchWhere(x, where)) ?? null;
        return hydrateProject(p, include);
      },
      update: async ({ where, data, include }: any) => {
        const p = db.projects.find((x) => x.id === where.id);
        Object.assign(p, data, { updatedAt: new Date() });
        return hydrateProject(p, include);
      },
      delete: async ({ where }: any) => {
        const idx = db.projects.findIndex((p) => p.id === where.id);
        const [removed] = db.projects.splice(idx, 1);
        return removed;
      },
    },
    projectMember: {
      upsert: async ({ where, create, include }: any) => {
        const existing = db.projectMembers.find(
          (pm) => pm.projectId === where.projectId_userId.projectId && pm.userId === where.projectId_userId.userId
        );
        if (existing) {
          return {
            ...existing,
            ...(include?.user ? { user: db.users.find((u) => u.id === existing.userId) } : {}),
          };
        }
        const pm = { id: cuid('pm'), createdAt: new Date(), ...create };
        db.projectMembers.push(pm);
        return {
          ...pm,
          ...(include?.user ? { user: db.users.find((u) => u.id === pm.userId) } : {}),
        };
      },
      deleteMany: async ({ where }: any) => {
        const before = db.projectMembers.length;
        db.projectMembers = db.projectMembers.filter((pm) => !matchWhere(pm, where));
        return { count: before - db.projectMembers.length };
      },
    },
    task: {
      create: async ({ data, include }: any) => {
        const t = { id: cuid('tsk'), createdAt: new Date(), updatedAt: new Date(), ...data };
        db.tasks.push(t);
        return {
          ...t,
          ...(include?.project ? { project: db.projects.find((p) => p.id === t.projectId) } : {}),
          ...(include?.assignee ? { assignee: db.users.find((u) => u.id === t.assigneeId) ?? null } : {}),
        };
      },
      findMany: async ({ where, skip = 0, take = 20, include }: any) =>
        db.tasks
          .filter((t) => matchWhere(t, where))
          .slice(skip, skip + take)
          .map((t) => ({
            ...t,
            ...(include?.project ? { project: db.projects.find((p) => p.id === t.projectId) } : {}),
            ...(include?.assignee ? { assignee: db.users.find((u) => u.id === t.assigneeId) ?? null } : {}),
          })),
      count: async ({ where }: any) => db.tasks.filter((t) => matchWhere(t, where)).length,
      findFirst: async ({ where, include }: any) => {
        const t = db.tasks.find((x) => matchWhere(x, where)) ?? null;
        if (!t) return null;
        return {
          ...t,
          ...(include?.project ? { project: db.projects.find((p) => p.id === t.projectId) } : {}),
          ...(include?.assignee ? { assignee: db.users.find((u) => u.id === t.assigneeId) ?? null } : {}),
        };
      },
      update: async ({ where, data, include }: any) => {
        const t = db.tasks.find((x) => x.id === where.id);
        Object.assign(t, data, { updatedAt: new Date() });
        return {
          ...t,
          ...(include?.project ? { project: db.projects.find((p) => p.id === t.projectId) } : {}),
          ...(include?.assignee ? { assignee: db.users.find((u) => u.id === t.assigneeId) ?? null } : {}),
        };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const t of db.tasks) {
          if (matchWhere(t, where)) {
            Object.assign(t, data);
            count += 1;
          }
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        const idx = db.tasks.findIndex((t) => t.id === where.id);
        const [removed] = db.tasks.splice(idx, 1);
        return removed;
      },
      groupBy: async ({ by, where }: any) => {
        const field = by[0];
        const counts = new Map<string, number>();
        for (const t of db.tasks.filter((x) => matchWhere(x, where))) {
          const val = t[field];
          counts.set(val, (counts.get(val) ?? 0) + 1);
        }
        return Array.from(counts.entries()).map(([val, count]) => ({
          [field]: val,
          _count: { [field]: count },
        }));
      },
    },
    usageCounter: {
      findUnique: async ({ where }: any) =>
        db.usageCounters.find(
          (u) =>
            u.organizationId === where.organizationId_periodMonth.organizationId &&
            u.periodMonth === where.organizationId_periodMonth.periodMonth
        ) ?? null,
      upsert: async ({ where, create }: any) => {
        const existing = db.usageCounters.find(
          (u) =>
            u.organizationId === where.organizationId_periodMonth.organizationId &&
            u.periodMonth === where.organizationId_periodMonth.periodMonth
        );
        if (existing) {
          existing.apiRequestsCount += 1;
          existing.updatedAt = new Date();
          return existing;
        }
        const uc = { id: cuid('uc'), updatedAt: new Date(), ...create };
        db.usageCounters.push(uc);
        return uc;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const log = { id: cuid('aud'), createdAt: new Date(), ...data };
        db.auditLogs.push(log);
        return log;
      },
      findMany: async ({ where, skip = 0, take = 20 }: any) =>
        db.auditLogs
          .filter((l) => matchWhere(l, where))
          .slice()
          .reverse()
          .slice(skip, skip + take),
      count: async ({ where }: any) => db.auditLogs.filter((l) => matchWhere(l, where)).length,
    },
  };

  return { db, prismaMock };
}

export const sharedMemory = createInMemoryDb();

export function resetSharedMemory() {
  const fresh = createInMemoryDb();
  Object.assign(sharedMemory.db, fresh.db);
}
