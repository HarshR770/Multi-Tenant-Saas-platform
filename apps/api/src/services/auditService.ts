import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export interface RecordAuditInput {
  organizationId: string;
  actorId?: string | null;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Persists an immutable audit trail entry scoped to an organization.
 */
export async function recordAuditLog(input: RecordAuditInput) {
  return prisma.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}
