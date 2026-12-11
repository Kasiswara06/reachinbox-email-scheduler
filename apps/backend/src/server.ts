import { createApp } from './app.js';
import { ensureEmailIndex } from './config/elasticsearch.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';
import { redisClient } from './config/redis.js';
import { emailQueue, queueRedisConnection } from './queues/emailQueue.js';

async function startServer() {
  await ensureEmailIndex();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ReachInbox API server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down API server gracefully...');
    server.close(async () => {
      await Promise.allSettled([
        emailQueue.close(),
        queueRedisConnection.quit(),
        redisClient.quit(),
        prisma.$disconnect(),
      ]);
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch((err) => {
  logger.error({ err }, 'Fatal error starting API server');
  process.exit(1);
});
