export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER';
export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface UserInfo {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface OrganizationInfo {
  id: string;
  name: string;
  slug: string;
  status?: string;
}

export interface PlanInfo {
  id?: string;
  code: 'FREE' | 'STARTER' | 'PROFESSIONAL' | string;
  name: string;
  priceInrMonthly?: number;
  seatLimit: number;
  projectLimit: number | null;
  apiRequestLimit: number;
  entitlements: string[];
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    status: number;
    details?: unknown;
  };
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
