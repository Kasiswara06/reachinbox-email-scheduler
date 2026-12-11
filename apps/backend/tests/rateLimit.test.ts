import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/redis.js', () => ({
  createRedisConnection: vi.fn(() => ({
    on: vi.fn(),
    quit: vi.fn().mockResolvedValue('OK'),
  })),
  redisClient: {
    eval: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
    set: vi.fn(),
    ping: vi.fn().mockResolvedValue('PONG'),
  },
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    rateLimitRecord: { upsert: vi.fn() },
  },
}));

import {
  acquireSendSlot,
  getHourWindowBounds,
  HOUR_MS,
  reserveNextWindowTimestamp,
} from '../src/services/rateLimitService.js';

/**
 * Simulates atomic single-threaded Redis Lua execution for acquireSendSlot
 * so we can test concurrent worker race conditions deterministically.
 */
function createAtomicFakeRedis() {
  const store = new Map<string, string>();
  return {
    async eval(
      _script: string,
      _numKeys: number,
      delayKey: string,
      hourlyKey: string,
      nowStr: string,
      minDelayStr: string,
      hourlyLimitStr: string,
      windowEndStr: string,
    ) {
      const nowMs = Number(nowStr);
      const minDelayMs = Number(minDelayStr);
      const hourlyLimit = Number(hourlyLimitStr);
      const windowEndMs = Number(windowEndStr);

      const currentCount = Number(store.get(hourlyKey) ?? '0');
      if (currentCount >= hourlyLimit) {
        return [0, 'HOURLY_LIMIT', windowEndMs, currentCount];
      }

      const nextAllowed = Number(store.get(delayKey) ?? '0');
      if (nowMs < nextAllowed) {
        return [0, 'MIN_DELAY', nextAllowed, currentCount];
      }

      const newCount = currentCount + 1;
      store.set(hourlyKey, String(newCount));
      if (minDelayMs > 0) {
        store.set(delayKey, String(nowMs + minDelayMs));
      }
      return [1, 'OK', nowMs, newCount];
    },
    async incr(key: string) {
      const next = Number(store.get(key) ?? '0') + 1;
      store.set(key, String(next));
      return next;
    },
    async expire() {
      return 1;
    },
  };
}

describe('rateLimitService', () => {
  it('computes UTC hour-aligned window bounds', () => {
    const ts = Date.UTC(2026, 11, 10, 14, 37, 22);
    const { windowStartMs, windowEndMs } = getHourWindowBounds(ts);
    expect(windowStartMs).toBe(Date.UTC(2026, 11, 10, 14, 0, 0));
    expect(windowEndMs).toBe(Date.UTC(2026, 11, 10, 15, 0, 0));
  });

  it('prevents concurrent workers from exceeding hourly limit or violating min delay', async () => {
    const fakeRedis = createAtomicFakeRedis();
    const baseTime = Date.UTC(2026, 11, 10, 14, 0, 0);

    // 5 workers try to send at the exact same millisecond with minDelay=2000ms
    const simultaneous = await Promise.all(
      Array.from({ length: 5 }).map(() =>
        acquireSendSlot(
          { senderId: 'sender-1', minDelayMs: 2000, hourlyLimit: 3, nowMs: baseTime },
          fakeRedis as never,
        ),
      ),
    );

    const granted = simultaneous.filter((r) => r.allowed);
    const delayed = simultaneous.filter((r) => !r.allowed);
    expect(granted).toHaveLength(1);
    expect(delayed).toHaveLength(4);
    expect(delayed.every((r) => !r.allowed && r.reason === 'MIN_DELAY')).toBe(true);

    // Advance by 2000ms -> 2nd slot granted; advance by another 2000ms -> 3rd slot granted
    const second = await acquireSendSlot(
      { senderId: 'sender-1', minDelayMs: 2000, hourlyLimit: 3, nowMs: baseTime + 2000 },
      fakeRedis as never,
    );
    const third = await acquireSendSlot(
      { senderId: 'sender-1', minDelayMs: 2000, hourlyLimit: 3, nowMs: baseTime + 4000 },
      fakeRedis as never,
    );
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(true);

    // 4th email in same hour hits HOURLY_LIMIT
    const fourth = await acquireSendSlot(
      { senderId: 'sender-1', minDelayMs: 2000, hourlyLimit: 3, nowMs: baseTime + 6000 },
      fakeRedis as never,
    );
    expect(fourth.allowed).toBe(false);
    if (!fourth.allowed) {
      expect(fourth.reason).toBe('HOURLY_LIMIT');
      expect(fourth.retryAtMs).toBe(baseTime + HOUR_MS);
    }
  });

  it('reserves ordered reschedule timestamps across overflow hour windows', async () => {
    const fakeRedis = createAtomicFakeRedis();
    const nextWindow = Date.UTC(2026, 11, 10, 15, 0, 0);

    const slots: number[] = [];
    for (let i = 0; i < 4; i++) {
      slots.push(
        await reserveNextWindowTimestamp(
          {
            senderId: 'sender-1',
            nextWindowStartMs: nextWindow,
            hourlyLimit: 2,
            spacingMs: 2000,
          },
          fakeRedis as never,
        ),
      );
    }

    expect(slots).toEqual([
      nextWindow,
      nextWindow + 2000,
      nextWindow + HOUR_MS,
      nextWindow + HOUR_MS + 2000,
    ]);
  });
});
