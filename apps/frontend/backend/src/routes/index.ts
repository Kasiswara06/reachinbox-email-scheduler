import { Router } from 'express';
import multer from 'multer';
import {
  MAX_UPLOAD_BYTES,
  createSenderSchema,
  emailQuerySchema,
  scheduleEmailsSchema,
  updateCampaignStatusSchema,
} from '@reachinbox/shared';
import { esClient } from '../config/elasticsearch.js';
import { prisma } from '../config/prisma.js';
import { redisClient } from '../config/redis.js';
import {
  getCurrentUser,
  googleCallback,
  logout,
  redirectToGoogle,
} from '../controllers/authController.js';
import {
  getCampaigns,
  getEmailById,
  getEmails,
  getEmailStats,
  patchCampaignStatus,
  scheduleEmails,
  uploadAndParseRecipients,
} from '../controllers/emailController.js';
import { getSenders, postSender, removeSender } from '../controllers/senderController.js';
import {
  slackCallback,
  slackConnect,
  slackDisconnect,
  slackStatus,
} from '../controllers/slackController.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export const apiRouter = Router();

apiRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const checks = {
      database: false,
      redis: false,
      elasticsearch: false,
    };

    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.database = true;
    } catch {
      checks.database = false;
    }

    try {
      const pong = await redisClient.ping();
      checks.redis = pong === 'PONG';
    } catch {
      checks.redis = false;
    }

    try {
      const ping = await esClient.ping();
      checks.elasticsearch = Boolean(ping);
    } catch {
      checks.elasticsearch = false;
    }

    const healthy = checks.database && checks.redis;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      checks,
      timestamp: new Date().toISOString(),
    });
  }),
);

// Auth routes
apiRouter.get('/auth/google', authRateLimiter, redirectToGoogle);
apiRouter.get('/auth/google/callback', authRateLimiter, asyncHandler(googleCallback));
apiRouter.get('/auth/me', requireAuth, getCurrentUser);
apiRouter.post('/auth/logout', logout);

// Sender routes
apiRouter.get('/senders', requireAuth, asyncHandler(getSenders));
apiRouter.post(
  '/senders',
  requireAuth,
  validateBody(createSenderSchema),
  asyncHandler(postSender),
);
apiRouter.delete('/senders/:id', requireAuth, asyncHandler(removeSender));

// CSV/TXT upload parsing
apiRouter.post(
  '/uploads/parse',
  requireAuth,
  upload.single('file'),
  asyncHandler(uploadAndParseRecipients),
);

// Emails & campaigns
apiRouter.post(
  '/emails/schedule',
  requireAuth,
  validateBody(scheduleEmailsSchema),
  asyncHandler(scheduleEmails),
);
apiRouter.get(
  '/emails',
  requireAuth,
  validateQuery(emailQuerySchema),
  asyncHandler(getEmails),
);
apiRouter.get('/emails/stats', requireAuth, asyncHandler(getEmailStats));
apiRouter.get('/emails/:id', requireAuth, asyncHandler(getEmailById));

apiRouter.get('/campaigns', requireAuth, asyncHandler(getCampaigns));
apiRouter.patch(
  '/campaigns/:id/status',
  requireAuth,
  validateBody(updateCampaignStatusSchema),
  asyncHandler(patchCampaignStatus),
);

// Slack OAuth & connection routes
apiRouter.get('/slack/status', requireAuth, asyncHandler(slackStatus));
apiRouter.get('/slack/connect', requireAuth, slackConnect);
apiRouter.get('/slack/callback', asyncHandler(slackCallback));
apiRouter.post('/slack/disconnect', requireAuth, asyncHandler(slackDisconnect));
