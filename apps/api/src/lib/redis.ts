import { Redis } from 'ioredis';
import { env } from '../config/env.js';

let redisClient: Redis | null = null;
let redisAvailable = false;

// In-memory fallback used during unit tests or if Redis is temporarily unreachable
const memoryCounters = new Map<string, { value: number; expiresAt: number | null }>();
const memoryJsonCache = new Map<string, { json: string; expiresAt: number | null }>();

export function getRedisClient(): Redis | null {
  if (process.env.NODE_ENV === 'test' || process.env.DISABLE_REDIS === 'true') {
    return null;
  }

  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 200, 1000);
      },
    });

    redisClient.on('ready', () => {
      redisAvailable = true;
    });
    redisClient.on('error', () => {
      redisAvailable = false;
    });

    redisClient.connect().catch(() => {
      redisAvailable = false;
    });
  }

  return redisClient;
}

export function getCurrentPeriodMonth(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export async function incrementCounterWithTtl(key: string, ttlSeconds?: number): Promise<number> {
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      const next = await client.incr(key);
      if (next === 1 && ttlSeconds) {
        await client.expire(key, ttlSeconds);
      }
      return next;
    } catch {
      // Fall back to in-memory counter if Redis connection drops
    }
  }

  const now = Date.now();
  const existing = memoryCounters.get(key);
  if (existing && (existing.expiresAt === null || existing.expiresAt > now)) {
    existing.value += 1;
    return existing.value;
  }
  const value = 1;
  memoryCounters.set(key, {
    value,
    expiresAt: ttlSeconds ? now + ttlSeconds * 1000 : null,
  });
  return value;
}

export async function getCounterValue(key: string): Promise<number> {
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      const val = await client.get(key);
      return val ? Number(val) : 0;
    } catch {
      // Fall back to memory
    }
  }

  const now = Date.now();
  const existing = memoryCounters.get(key);
  if (!existing || (existing.expiresAt !== null && existing.expiresAt <= now)) {
    return 0;
  }
  return existing.value;
}

export async function resetCounter(key: string): Promise<void> {
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      await client.del(key);
    } catch {
      // Ignore
    }
  }
  memoryCounters.delete(key);
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      const raw = await client.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      // Fall back to memory
    }
  }
  const now = Date.now();
  const entry = memoryJsonCache.get(key);
  if (!entry || (entry.expiresAt !== null && entry.expiresAt <= now)) {
    memoryJsonCache.delete(key);
    return null;
  }
  return JSON.parse(entry.json) as T;
}

export async function setCachedJson(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  const json = JSON.stringify(value);
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      await client.set(key, json, 'EX', ttlSeconds);
      return;
    } catch {
      // Fall back to memory
    }
  }
  memoryJsonCache.set(key, {
    json,
    expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
}

export async function deleteCacheKey(key: string): Promise<void> {
  const client = getRedisClient();
  if (client && redisAvailable) {
    try {
      await client.del(key);
    } catch {
      // Ignore
    }
  }
  memoryJsonCache.delete(key);
}

export function clearMemoryCounters(): void {
  memoryCounters.clear();
  memoryJsonCache.clear();
}
