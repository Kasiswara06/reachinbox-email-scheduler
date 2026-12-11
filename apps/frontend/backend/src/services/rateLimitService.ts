import type { Redis } from 'ioredis';
import { prisma } from '../config/prisma.js';
import { redisClient } from '../config/redis.js';

export const HOUR_MS = 3_600_000;

export function getHourWindowBounds(timestampMs: number): {
  windowStartMs: number;
  windowEndMs: number;
} {
  const windowStartMs = Math.floor(timestampMs / HOUR_MS) * HOUR_MS;
  return {
    windowStartMs,
    windowEndMs: windowStartMs + HOUR_MS,
  };
}

/**
 * Atomic Lua script that checks BOTH:
 * 1) Per-sender hourly rate limit (KEYS[2])
 * 2) Per-sender distributed minimum delay between sends (KEYS[1])
 * Only if BOTH pass does it increment the hourly counter and advance the next allowed send timestamp.
 */
const ACQUIRE_SEND_SLOT_LUA = `
local delayKey = KEYS[1]
local hourlyKey = KEYS[2]

local nowMs = tonumber(ARGV[1])
local minDelayMs = tonumber(ARGV[2])
local hourlyLimit = tonumber(ARGV[3])
local windowEndMs = tonumber(ARGV[4])
local hourlyTtlMs = tonumber(ARGV[5])

local currentCount = tonumber(redis.call('GET', hourlyKey) or '0')
if currentCount >= hourlyLimit then
  return {0, 'HOURLY_LIMIT', windowEndMs, currentCount}
end

local nextAllowed = tonumber(redis.call('GET', delayKey) or '0')
if nowMs < nextAllowed then
  return {0, 'MIN_DELAY', nextAllowed, currentCount}
end

local newCount = redis.call('INCR', hourlyKey)
if newCount == 1 then
  redis.call('PEXPIRE', hourlyKey, hourlyTtlMs)
end

if minDelayMs > 0 then
  local ttl = math.max(minDelayMs * 10, 60000)
  redis.call('SET', delayKey, tostring(nowMs + minDelayMs), 'PX', ttl)
end

return {1, 'OK', nowMs, newCount}
`;

export type AcquireSlotResult =
  | { allowed: true; usedCount: number; windowStartMs: number; windowEndMs: number }
  | {
      allowed: false;
      reason: 'HOURLY_LIMIT' | 'MIN_DELAY';
      retryAtMs: number;
      usedCount: number;
      windowStartMs: number;
      windowEndMs: number;
    };

export async function acquireSendSlot(
  params: {
    senderId: string;
    minDelayMs: number;
    hourlyLimit: number;
    nowMs?: number;
  },
  redis: Redis = redisClient,
): Promise<AcquireSlotResult> {
  const nowMs = params.nowMs ?? Date.now();
  const { windowStartMs, windowEndMs } = getHourWindowBounds(nowMs);

  const delayKey = `ratelimit:delay:sender:${params.senderId}`;
  const hourlyKey = `ratelimit:hourly:sender:${params.senderId}:${windowStartMs}`;

  const raw = (await redis.eval(
    ACQUIRE_SEND_SLOT_LUA,
    2,
    delayKey,
    hourlyKey,
    String(nowMs),
    String(Math.max(0, params.minDelayMs)),
    String(Math.max(1, params.hourlyLimit)),
    String(windowEndMs),
    String(HOUR_MS * 2),
  )) as [number, string, number, number];

  const [allowedFlag, reason, valueMs, count] = raw;

  if (allowedFlag === 1) {
    return {
      allowed: true,
      usedCount: Number(count),
      windowStartMs,
      windowEndMs,
    };
  }

  return {
    allowed: false,
    reason: reason === 'HOURLY_LIMIT' ? 'HOURLY_LIMIT' : 'MIN_DELAY',
    retryAtMs: Number(valueMs),
    usedCount: Number(count),
    windowStartMs,
    windowEndMs,
  };
}

/**
 * Reserves an ordered slot in the next available hour window(s) when the current
 * window's hourly limit is exhausted, preventing thundering-herd retries at :00:00.
 */
export async function reserveNextWindowTimestamp(
  params: {
    senderId: string;
    nextWindowStartMs: number;
    hourlyLimit: number;
    spacingMs: number;
  },
  redis: Redis = redisClient,
): Promise<number> {
  const seqKey = `ratelimit:reschedule_seq:sender:${params.senderId}:${params.nextWindowStartMs}`;
  const seqNum = await redis.incr(seqKey);
  if (seqNum === 1) {
    await redis.expire(seqKey, 86400);
  }

  const zeroIdx = seqNum - 1;
  const limit = Math.max(1, params.hourlyLimit);
  const hourOffset = Math.floor(zeroIdx / limit);
  const slotWithinHour = zeroIdx % limit;
  const effectiveSpacing = Math.max(params.spacingMs, 200);

  return params.nextWindowStartMs + hourOffset * HOUR_MS + slotWithinHour * effectiveSpacing;
}

export async function recordHourlyWindowUsage(params: {
  userId: string;
  senderId: string;
  windowStartMs: number;
  windowEndMs: number;
  limitValue: number;
  usedCount: number;
}): Promise<void> {
  const windowStart = new Date(params.windowStartMs);
  const windowEnd = new Date(params.windowEndMs);

  await prisma.rateLimitRecord.upsert({
    where: {
      senderId_windowStart: {
        senderId: params.senderId,
        windowStart,
      },
    },
    update: {
      limitValue: params.limitValue,
      usedCount: params.usedCount,
    },
    create: {
      userId: params.userId,
      senderId: params.senderId,
      windowStart,
      windowEnd,
      limitValue: params.limitValue,
      usedCount: params.usedCount,
    },
  });
}
