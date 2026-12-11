import { DelayedError, type Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findEmail: vi.fn(),
  updateEmail: vi.fn(),
  updateManyEmail: vi.fn(),
  groupByEmail: vi.fn(),
  updateCampaign: vi.fn(),
  createEvent: vi.fn(),
  transaction: vi.fn(async (ops: unknown[]) => ops),
  acquireSendSlot: vi.fn(),
  reserveNextWindowTimestamp: vi.fn(),
  recordHourlyWindowUsage: vi.fn(),
  sendViaEtherealSmtp: vi.fn(),
  sendRateLimitSlackNotification: vi.fn(),
  indexEmailRecord: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    scheduledEmail: {
      findUnique: mocks.findEmail,
      update: mocks.updateEmail,
      updateMany: mocks.updateManyEmail,
      groupBy: mocks.groupByEmail,
    },
    emailCampaign: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'camp-1',
        totalRecipients: 1,
        status: 'SCHEDULED',
      }),
      update: mocks.updateCampaign,
    },
    emailEvent: { create: mocks.createEvent },
    $transaction: mocks.transaction,
  },
}));

vi.mock('../src/config/redis.js', () => ({
  createRedisConnection: vi.fn(() => ({ on: vi.fn(), quit: vi.fn() })),
  redisClient: {},
}));

vi.mock('../src/services/rateLimitService.js', () => ({
  acquireSendSlot: mocks.acquireSendSlot,
  reserveNextWindowTimestamp: mocks.reserveNextWindowTimestamp,
  recordHourlyWindowUsage: mocks.recordHourlyWindowUsage,
}));

vi.mock('../src/services/smtpService.js', () => ({
  sendViaEtherealSmtp: mocks.sendViaEtherealSmtp,
}));

vi.mock('../src/services/slackService.js', () => ({
  sendRateLimitSlackNotification: mocks.sendRateLimitSlackNotification,
}));

vi.mock('../src/services/elasticService.js', () => ({
  indexEmailRecord: mocks.indexEmailRecord,
}));

import { processEmailJob } from '../src/workers/processEmailJob.js';
import type { EmailJobPayload } from '../src/queues/emailQueue.js';

function makeEmailRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'email-1',
    campaignId: 'camp-1',
    userId: 'user-1',
    senderId: 'sender-1',
    recipientEmail: 'lead@example.com',
    recipientName: 'Lead',
    subject: 'Hello',
    body: 'Body text',
    status: 'QUEUED',
    scheduledAt: new Date(),
    originalScheduledAt: new Date(),
    sender: {
      id: 'sender-1',
      name: 'Sender',
      email: 'sender@ethereal.email',
      smtpHost: 'smtp.ethereal.email',
      smtpPort: 587,
      smtpUser: 'u',
      smtpPassEncrypted: null,
      hourlyLimit: 50,
    },
    campaign: { id: 'camp-1', status: 'SCHEDULED' },
    ...overrides,
  };
}

function makeJob(attemptsMade = 0) {
  return {
    id: 'email_email-1',
    data: {
      scheduledEmailId: 'email-1',
      campaignId: 'camp-1',
      userId: 'user-1',
      senderId: 'sender-1',
      delayBetweenEmailsMs: 2000,
      hourlyLimit: 50,
    },
    attemptsMade,
    opts: { attempts: 3 },
    moveToDelayed: vi.fn().mockResolvedValue(undefined),
  } as unknown as Job<EmailJobPayload>;
}

describe('processEmailJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.groupByEmail.mockResolvedValue([{ status: 'SENT', _count: { _all: 1 } }]);
  });

  it('sends email via Ethereal SMTP and updates DB + Elastic on success', async () => {
    mocks.findEmail.mockResolvedValue(makeEmailRecord());
    mocks.acquireSendSlot.mockResolvedValue({
      allowed: true,
      usedCount: 1,
      windowStartMs: 1000,
      windowEndMs: 3601000,
    });
    mocks.updateManyEmail.mockResolvedValue({ count: 1 });
    mocks.sendViaEtherealSmtp.mockResolvedValue({
      messageId: '<msg-123@ethereal.email>',
      etherealPreviewUrl: 'https://ethereal.email/message/abc',
    });

    await processEmailJob(makeJob(), 'lock-token');

    expect(mocks.sendViaEtherealSmtp).toHaveBeenCalledTimes(1);
    expect(mocks.updateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'email-1' },
        data: expect.objectContaining({
          status: 'SENT',
          messageId: '<msg-123@ethereal.email>',
          etherealPreviewUrl: 'https://ethereal.email/message/abc',
        }),
      }),
    );
    expect(mocks.indexEmailRecord).toHaveBeenCalledWith('email-1');
  });

  it('skips duplicate sends when email is already SENT (idempotency)', async () => {
    mocks.findEmail.mockResolvedValue(makeEmailRecord({ status: 'SENT' }));

    await processEmailJob(makeJob(), 'lock-token');

    expect(mocks.acquireSendSlot).not.toHaveBeenCalled();
    expect(mocks.sendViaEtherealSmtp).not.toHaveBeenCalled();
  });

  it('reschedules job and triggers Slack alert when hourly limit is reached', async () => {
    const nextHour = Date.UTC(2026, 11, 10, 15, 0, 0);
    mocks.findEmail.mockResolvedValue(makeEmailRecord());
    mocks.acquireSendSlot.mockResolvedValue({
      allowed: false,
      reason: 'HOURLY_LIMIT',
      retryAtMs: nextHour,
      usedCount: 50,
      windowStartMs: nextHour - 3600000,
      windowEndMs: nextHour,
    });
    mocks.reserveNextWindowTimestamp.mockResolvedValue(nextHour + 4000);

    const job = makeJob();
    await expect(processEmailJob(job, 'lock-token')).rejects.toBeInstanceOf(DelayedError);

    expect(job.moveToDelayed).toHaveBeenCalledWith(nextHour + 4000, 'lock-token');
    expect(mocks.sendRateLimitSlackNotification).toHaveBeenCalledTimes(1);
    expect(mocks.sendViaEtherealSmtp).not.toHaveBeenCalled();
  });

  it('marks email as FAILED when SMTP fails on final attempt', async () => {
    mocks.findEmail.mockResolvedValue(makeEmailRecord());
    mocks.acquireSendSlot.mockResolvedValue({
      allowed: true,
      usedCount: 1,
      windowStartMs: 1000,
      windowEndMs: 3601000,
    });
    mocks.updateManyEmail.mockResolvedValue({ count: 1 });
    mocks.sendViaEtherealSmtp.mockRejectedValue(new Error('SMTP 550 Mailbox unavailable'));

    await expect(processEmailJob(makeJob(2), 'lock-token')).rejects.toThrow(
      'SMTP 550 Mailbox unavailable',
    );

    expect(mocks.updateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          errorMessage: 'SMTP 550 Mailbox unavailable',
        }),
      }),
    );
  });
});
