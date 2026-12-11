import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createBullBoardRouter } from './bullboard/bullBoardRouter.js';
import { env } from './config/env.js';
import { requireBullBoardAccess } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimiter.js';
import { apiRouter } from './routes/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows Bull Board UI assets while retaining other security headers
    }),
  );

  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  app.use('/api', apiRateLimiter, apiRouter);

  // Protected Bull Board queue monitoring dashboard
  app.use('/admin/queues', requireBullBoardAccess, createBullBoardRouter('/admin/queues'));

  app.use(errorHandler);

  return app;
}
