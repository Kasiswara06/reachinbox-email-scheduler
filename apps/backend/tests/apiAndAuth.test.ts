import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findUniqueUser: vi.fn(),
  findUniqueCampaign: vi.fn(),
  findFirstSender: vi.fn(),
  transaction: vi.fn(),
  addBulk: vi.fn(),
  updateManyEmail: vi.fn(),
}));

vi.mock('../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: mocks.findUniqueUser },
    emailCampaign: { findUnique: mocks.findUniqueCampaign },
    sender: { findFirst: mocks.findFirstSender },
    scheduledEmail: { updateMany: mocks.updateManyEmail },
    $transaction: mocks.transaction,
    $queryRaw: vi.fn().mockResolvedValue([1]),
  },
}));

vi.mock('../src/config/redis.js', () => ({
  createRedisConnection: vi.fn(() => ({
    on: vi.fn(),
    quit: vi.fn(),
    ping: vi.fn().mockResolvedValue('PONG'),
  })),
  redisClient: {
    ping: vi.fn().mockResolvedValue('PONG'),
  },
}));

vi.mock('../src/queues/emailQueue.js', () => ({
  buildDeterministicJobId: (id: string) => `email_${id}`,
  queueRedisConnection: { quit: vi.fn() },
  emailQueue: {
    addBulk: mocks.addBulk,
    close: vi.fn(),
    getJob: vi.fn(),
  },
}));

vi.mock('../src/bullboard/bullBoardRouter.js', async () => {
  const { Router } = await import('express');
  return {
    createBullBoardRouter: () => {
      const r = Router();
      r.get('/', (_req, res) => res.status(200).send('bull-board'));
      return r;
    },
  };
});

vi.mock('../src/services/elasticService.js', () => ({
  indexEmailRecord: vi.fn().mockResolvedValue(true),
  searchEmailIdsInElastic: vi.fn(),
}));

import { createApp } from '../src/app.js';
import { AUTH_COOKIE_NAME, signAuthToken } from '../src/middleware/auth.js';

describe('API Authentication, Validation, Uploads & Idempotency', () => {
  const app = createApp();
  const userId = '11111111-1111-1111-1111-111111111111';
  const senderId = '22222222-2222-2222-2222-222222222222';
  const authToken = signAuthToken({ id: userId, email: 'user@example.com', role: 'USER' });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUniqueUser.mockResolvedValue({
      id: userId,
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
      role: 'USER',
      createdAt: new Date(),
    });
  });

  it('blocks unauthenticated requests to private APIs and Bull Board', async () => {
    const emailsRes = await request(app).get('/api/emails');
    expect(emailsRes.status).toBe(401);

    const slackRes = await request(app).get('/api/slack/status');
    expect(slackRes.status).toBe(401);

    const bullBoardRes = await request(app).get('/admin/queues').set('Accept', 'application/json');
    expect(bullBoardRes.status).toBe(401);
  });

  it('rejects invalid scheduling payloads with structured validation errors', async () => {
    const res = await request(app)
      .post('/api/emails/schedule')
      .set('Cookie', [`${AUTH_COOKIE_NAME}=${authToken}`])
      .send({
        subject: '',
        body: 'Hello',
        recipients: [{ email: 'not-an-email' }],
        senderId: 'not-a-uuid',
        startTime: 'invalid-date',
        delayBetweenEmailsMs: -5,
        hourlyLimit: 0,
        idempotencyKey: 'short',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('deduplicates repeated campaign submissions sharing the same idempotencyKey', async () => {
    mocks.findUniqueCampaign.mockResolvedValue({
      id: '33333333-3333-3333-3333-333333333333',
      userId,
      senderId,
      subject: 'Hello',
      body: 'Body',
      status: 'SCHEDULED',
      startTime: new Date(),
      delayBetweenEmailsMs: 2000,
      hourlyLimit: 50,
      totalRecipients: 1,
      sentCount: 0,
      failedCount: 0,
      idempotencyKey: 'idem-key-12345678',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = await request(app)
      .post('/api/emails/schedule')
      .set('Cookie', [`${AUTH_COOKIE_NAME}=${authToken}`])
      .send({
        subject: 'Hello',
        body: 'Body',
        recipients: [{ email: 'lead@example.com' }],
        senderId,
        startTime: new Date(Date.now() + 60_000).toISOString(),
        delayBetweenEmailsMs: 2000,
        hourlyLimit: 50,
        idempotencyKey: 'idem-key-12345678',
      });

    expect(res.status).toBe(200);
    expect(res.body.deduplicated).toBe(true);
    expect(mocks.addBulk).not.toHaveBeenCalled();
  });

  it('parses valid CSV uploads and rejects unsupported file types', async () => {
    const validRes = await request(app)
      .post('/api/uploads/parse')
      .set('Cookie', [`${AUTH_COOKIE_NAME}=${authToken}`])
      .attach('file', Buffer.from('email,name\na@test.com,Alice\na@test.com,Dup\nbad'), 'leads.csv');

    expect(validRes.status).toBe(200);
    expect(validRes.body.validRecipients).toEqual([{ email: 'a@test.com', name: 'Alice' }]);
    expect(validRes.body.duplicateCount).toBe(1);
    expect(validRes.body.invalidEntries).toHaveLength(1);

    const badExtRes = await request(app)
      .post('/api/uploads/parse')
      .set('Cookie', [`${AUTH_COOKIE_NAME}=${authToken}`])
      .attach('file', Buffer.from('a@test.com'), 'malware.exe');

    expect(badExtRes.status).toBe(400);
  });
});
