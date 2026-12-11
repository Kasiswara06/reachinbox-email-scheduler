import { Worker } from 'bullmq';
import { QUEUE_NAMES } from '@reachinbox/shared';
import { ensureEmailIndex } from '../config/elasticsearch.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { createRedisConnection, redisClient } from '../config/redis.js';
import {
  buildDeterministicJobId,
  emailQueue,
  type EmailJobPayload,
  queueRedisConnection,
} from '../queues/emailQueue.js';
import { processElasticOutboxBatch } from '../services/elasticService.js';
import { processEmailJob } from './processEmailJob.js';

/**
 * Safely recovers ONLY orphaned PENDING records that were committed to PostgreSQL
 * before a process crash prevented BullMQ enqueuing. Never modifies or resets
 * existing QUEUED/RESCHEDULED jobs in Redis.
 */
async function recoverOrphanedPendingEmails(): Promise<void> {
  const cutoff = new Date(Date.now() - 30_000);
  const orphans = await prisma.scheduledEmail.findMany({
    where: {
      status: 'PENDING',
      createdAt: { lt: cutoff },
    },
    include: {
      campaign: {
        select: { delayBetweenEmailsMs: true, hourlyLimit: true, status: true },
      },
    },
    take: 500,
  });

  if (orphans.length === 0) return;

  const now = Date.now();
  for (const email of orphans) {
    if (email.campaign.status === 'CANCELLED') continue;
    const jobId = email.bullmqJobId || buildDeterministicJobId(email.id);
    await emailQueue.add(
      'send-email',
      {
        scheduledEmailId: email.id,
        campaignId: email.campaignId,
        userId: email.userId,
        senderId: email.senderId,
        delayBetweenEmailsMs: email.campaign.delayBetweenEmailsMs,
        hourlyLimit: email.campaign.hourlyLimit,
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

  logger.info({ count: orphans.length }, 'Recovered orphaned PENDING emails into BullMQ');
}

async function startWorker() {
  await ensureEmailIndex();
  await recoverOrphanedPendingEmails();

  const workerConnection = createRedisConnection('bullmq-worker');

  const worker = new Worker<EmailJobPayload>(
    QUEUE_NAMES.EMAIL_SEND,
    async (job, token) => {
      await processEmailJob(job, token);
    },
    {
      connection: workerConnection,
      concurrency: env.WORKER_CONCURRENCY,
    },
  );

  worker.on('completed', (job) => {
    logger.debug({ jobId: job.id, emailId: job.data.scheduledEmailId }, 'Job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, emailId: job?.data?.scheduledEmailId, err },
      'Job failed',
    );
  });

  worker.on('error', (err) => {
    logger.error({ err }, 'BullMQ worker error');
  });

  const outboxTimer = setInterval(() => {
    void processElasticOutboxBatch().catch((err) => {
      logger.warn({ err }, 'Elastic outbox sync tick failed');
    });
  }, env.ELASTIC_SYNC_INTERVAL_MS);

  logger.info(
    {
      concurrency: env.WORKER_CONCURRENCY,
      minDelayMs: env.MIN_DELAY_BETWEEN_EMAILS_MS,
      defaultHourlyLimit: env.DEFAULT_HOURLY_SENDER_LIMIT,
    },
    'ReachInbox BullMQ worker started',
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down BullMQ worker gracefully...');
    clearInterval(outboxTimer);
    await worker.close();
    await Promise.allSettled([
      emailQueue.close(),
      workerConnection.quit(),
      queueRedisConnection.quit(),
      redisClient.quit(),
      prisma.$disconnect(),
    ]);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startWorker().catch((err) => {
  logger.error({ err }, 'Fatal error starting BullMQ worker');
  process.exit(1);
});
