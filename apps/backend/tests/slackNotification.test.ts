import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redisSet: vi.fn(),
  findSlack: vi.fn(),
  updateManyRateLimit: vi.fn(),
  postMessage: vi.fn(),
}));

vi.mock('../src/config/redis.js', () => ({
  createRedisConnection: vi.fn(() => ({ on: vi.fn(), quit: vi.fn() })),
  redisClient: {
    set: mocks.redisSet,
  },
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    slackIntegration: { findUnique: mocks.findSlack },
    rateLimitRecord: { updateMany: mocks.updateManyRateLimit },
  },
}));

vi.mock('@slack/web-api', () => ({
  WebClient: class MockWebClient {
    chat = { postMessage: mocks.postMessage };
    auth = { revoke: vi.fn() };
  },
}));

import { encryptSecret } from '../src/utils/crypto.js';
import { sendRateLimitSlackNotification } from '../src/services/slackService.js';

describe('slackService rate-limit notifications', () => {
  const payload = {
    userId: 'user-1',
    senderId: 'sender-1',
    senderEmail: 'sender@ethereal.email',
    senderName: 'Alex Sender',
    windowStart: new Date('2026-12-10T14:00:00.000Z'),
    windowEnd: new Date('2026-12-10T15:00:00.000Z'),
    limitValue: 50,
    usedCount: 50,
    rescheduledTo: new Date('2026-12-10T15:00:00.000Z'),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends Slack message when connected and prevents duplicate spam via Redis NX lock', async () => {
    mocks.redisSet.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    mocks.findSlack.mockResolvedValue({
      userId: 'user-1',
      isActive: true,
      channelId: 'C12345',
      botAccessTokenEncrypted: encryptSecret('xoxb-test-token'),
    });
    mocks.updateManyRateLimit.mockResolvedValue({ count: 1 });
    mocks.postMessage.mockResolvedValue({ ok: true });

    const first = await sendRateLimitSlackNotification(payload);
    const second = await sendRateLimitSlackNotification(payload);

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(mocks.postMessage).toHaveBeenCalledTimes(1);
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'C12345',
      }),
    );
  });

  it('continues gracefully without throwing when Slack is not connected', async () => {
    mocks.redisSet.mockResolvedValueOnce('OK');
    mocks.findSlack.mockResolvedValue(null);

    const sent = await sendRateLimitSlackNotification(payload);

    expect(sent).toBe(false);
    expect(mocks.postMessage).not.toHaveBeenCalled();
  });
});
