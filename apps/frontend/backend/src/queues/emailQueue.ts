import { Queue } from 'bullmq';
import { QUEUE_NAMES } from '@reachinbox/shared';
import { env } from '../config/env.js';
import { createRedisConnection } from '../config/redis.js';

export interface EmailJobPayload {
  scheduledEmailId: string;
  campaignId: string;
  userId: string;
  senderId: string;
  delayBetweenEmailsMs: number;
  hourlyLimit: number;
}

export const queueRedisConnection = createRedisConnection('bullmq-queue');

export const emailQueue = new Queue<EmailJobPayload>(QUEUE_NAMES.EMAIL_SEND, {
  connection: queueRedisConnection,
  defaultJobOptions: {
    attempts: env.EMAIL_MAX_ATTEMPTS,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: {
      age: 7 * 24 * 3600,
      count: 5000,
    },
    removeOnFail: {
      age: 30 * 24 * 3600,
    },
  },
});

export function buildDeterministicJobId(scheduledEmailId: string): string {
  return `email_${scheduledEmailId}`;
}
