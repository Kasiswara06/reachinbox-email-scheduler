import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

export function createRedisConnection(name: string): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: true,
    retryStrategy(times) {
      const delay = Math.min(times * 200, 5000);
      return delay;
    },
  });

  client.on('error', (err) => {
    logger.error({ err, redisConnection: name }, 'Redis connection error');
  });

  client.on('ready', () => {
    logger.info({ redisConnection: name }, 'Redis connection ready');
  });

  return client;
}

export const redisClient = createRedisConnection('shared-api');
