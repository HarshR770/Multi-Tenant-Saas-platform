import net from 'node:net';
import { Queue, Worker } from 'bullmq';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { getCurrentPeriodMonth } from '../lib/redis.js';

const QUEUE_NAME = 'flowsuite-usage-reset';

function parseRedisConnection() {
  const parsed = new URL(env.redisUrl);
  const isTls = parsed.protocol === 'rediss:';
  return {
    host: parsed.hostname || 'localhost',
    port: Number(parsed.port || (isTls ? 6380 : 6379)),
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(isTls ? { tls: {} } : {}),
  };
}

function isTcpPortReachable(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

export async function startUsageResetScheduler() {
  if (process.env.NODE_ENV === 'test' || process.env.DISABLE_REDIS === 'true') {
    return null;
  }

  const connection = parseRedisConnection();
  const reachable = await isTcpPortReachable(connection.host, connection.port);
  if (!reachable) {
    console.warn(
      `Redis not reachable at ${connection.host}:${connection.port} — BullMQ scheduler skipped (using in-memory usage/rate-limit fallback).`
    );
    return null;
  }

  const queue = new Queue(QUEUE_NAME, { connection });
  queue.on('error', (err) => {
    console.warn('BullMQ queue warning:', err.message);
  });

  // Schedule monthly usage counter initialization & expired subscription check on the 1st of each month at 00:05 UTC
  queue
    .upsertJobScheduler(
      'monthly-usage-reset',
      { pattern: '5 0 1 * *' },
      { name: 'reset-monthly-usage', data: {} }
    )
    .catch((err) => {
      console.warn('BullMQ scheduler registration skipped:', err.message);
    });

  const worker = new Worker(
    QUEUE_NAME,
    async () => {
      const periodMonth = getCurrentPeriodMonth();
      const orgs = await prisma.organization.findMany({ select: { id: true } });
      for (const org of orgs) {
        await prisma.usageCounter.upsert({
          where: { organizationId_periodMonth: { organizationId: org.id, periodMonth } },
          update: {},
          create: { organizationId: org.id, periodMonth, apiRequestsCount: 0 },
        });
      }
      // Transition subscriptions whose past-due grace period has expired
      await prisma.subscription.updateMany({
        where: {
          status: 'PAST_DUE',
          gracePeriodEndsAt: { lt: new Date() },
        },
        data: { status: 'EXPIRED' },
      });
    },
    { connection }
  );

  worker.on('error', (err) => {
    console.warn('BullMQ worker warning:', err.message);
  });

  return { queue, worker };
}
