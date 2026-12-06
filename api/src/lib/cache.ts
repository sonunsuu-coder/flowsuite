import { Redis } from 'ioredis';
import { env } from '../config/env.js';

/**
 * Small counter abstraction used for rate limiting and API-usage metering.
 * Redis is used when configured (production / docker compose); otherwise an
 * in-process map keeps local development and tests dependency-free.
 */

interface MemoryEntry {
  value: number;
  expiresAt: number;
}

const memory = new Map<string, MemoryEntry>();

let redis: Redis | null = null;
let redisUnavailable = false;

async function getRedis(): Promise<Redis | null> {
  if (!env.REDIS_URL || redisUnavailable) return null;

  let client = redis;
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    redis = client;
    client.on('error', () => {
      redisUnavailable = true;
    });
  }

  try {
    if (client.status === 'wait') await client.connect();
    if (client.status !== 'ready') return null;
    return client;
  } catch {
    redisUnavailable = true;
    return null;
  }
}

function memoryIncr(key: string, ttlSeconds: number): number {
  const now = Date.now();
  const existing = memory.get(key);
  if (!existing || existing.expiresAt <= now) {
    memory.set(key, { value: 1, expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }
  existing.value += 1;
  return existing.value;
}

function memoryGet(key: string): number | null {
  const existing = memory.get(key);
  if (!existing || existing.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return existing.value;
}

export interface CacheIncrResult {
  value: number;
  backend: 'redis' | 'memory';
}

export async function cacheIncr(key: string, ttlSeconds: number): Promise<CacheIncrResult> {
  const client = await getRedis();
  if (client) {
    try {
      const value = await client.incr(key);
      if (value === 1) await client.expire(key, ttlSeconds);
      return { value, backend: 'redis' };
    } catch {
      redisUnavailable = true;
    }
  }
  return { value: memoryIncr(key, ttlSeconds), backend: 'memory' };
}

export async function cacheGet(key: string): Promise<number | null> {
  const client = await getRedis();
  if (client) {
    try {
      const value = await client.get(key);
      return value === null ? null : Number(value);
    } catch {
      redisUnavailable = true;
    }
  }
  return memoryGet(key);
}

export async function cacheDel(key: string): Promise<void> {
  const client = await getRedis();
  if (client) {
    try {
      await client.del(key);
    } catch {
      redisUnavailable = true;
    }
  }
  memory.delete(key);
}

export function resetMemoryCacheForTests(): void {
  memory.clear();
}
