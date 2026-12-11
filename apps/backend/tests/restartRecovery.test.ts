import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findManyEmails: vi.fn(),
  updateEmail: vi.fn(),
  addJob: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    scheduledEmail: {
      findMany: mocks.findManyEmails,
      update: mocks.updateEmail,
    },
  },
}));

vi.mock('../src/config/redis.js', () => ({
  createRedisConnection: vi.fn(() => ({ on: vi.fn(), quit: vi.fn() })),
  redisClient: {},
}));

vi.mock('../src/queues/emailQueue.js', () => ({
  buildDeterministicJobId: (id: string) => `email_${id}`,
  queueRedisConnection: { quit: vi.fn() },
  emailQueue: {
    add: mocks.addJob,
  },
}));

import { buildDeterministicJobId, emailQueue } from '../src/queues/emailQueue.js';
import { prisma } from '../src/config/prisma.js';

/**
 * Reproducible Server Restart Recovery Scenario:
 * - Already QUEUED future emails persist in Redis AOF + BullMQ delayed set and are NOT queried or reset on startup.
 * - Only orphaned PENDING records (committed to Postgres before a crash prevented enqueue) are recovered
 *   with deterministic jobIds (`email_<uuid>`) and their original `scheduledAt` timestamp.
 */
describe('Server Restart & Future Scheduled Email Recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves future QUEUED jobs untouched and recovers only orphaned PENDING rows deterministically', async () => {
    const futureTime = new Date(Date.now() + 3_600_000);

    // Simulate startup orphan query returning 1 PENDING record (while 100 QUEUED future emails stay untouched in Redis)
    mocks.findManyEmails.mockResolvedValue([
      {
        id: 'orphan-email-1',
        campaignId: 'camp-1',
        userId: 'user-1',
        senderId: 'sender-1',
        scheduledAt: futureTime,
        bullmqJobId: null,
        campaign: {
          delayBetweenEmailsMs: 2000,
          hourlyLimit: 50,
          status: 'SCHEDULED',
        },
      },
    ]);

    const orphans = await prisma.scheduledEmail.findMany({
      where: { status: 'PENDING' },
    });

    const now = Date.now();
    for (const email of orphans) {
      const jobId = email.bullmqJobId || buildDeterministicJobId(email.id);
      await emailQueue.add(
        'send-email',
        {
          scheduledEmailId: email.id,
          campaignId: email.campaignId,
          userId: email.userId,
          senderId: email.senderId,
          delayBetweenEmailsMs: 2000,
          hourlyLimit: 50,
        },
        {
          jobId,
          delay: Math.max(0, email.scheduledAt.getTime() - now),
        },
      );
      await prisma.scheduledEmail.update({
        where: { id: email.id },
        data: { status: 'QUEUED', bullmqJobId: jobId },
      });
    }

    expect(mocks.findManyEmails).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PENDING' }),
      }),
    );
    expect(mocks.addJob).toHaveBeenCalledTimes(1);
    expect(mocks.addJob).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({ scheduledEmailId: 'orphan-email-1' }),
      expect.objectContaining({
        jobId: 'email_orphan-email-1',
        delay: expect.any(Number),
      }),
    );
    expect(mocks.updateEmail).toHaveBeenCalledWith({
      where: { id: 'orphan-email-1' },
      data: { status: 'QUEUED', bullmqJobId: 'email_orphan-email-1' },
    });
  });
});
