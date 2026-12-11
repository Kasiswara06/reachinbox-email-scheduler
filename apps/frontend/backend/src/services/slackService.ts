import { WebClient } from '@slack/web-api';
import type { SlackIntegrationDTO } from '@reachinbox/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { redisClient } from '../config/redis.js';
import { decryptSecret, encryptSecret, signOAuthState, verifyOAuthState } from '../utils/crypto.js';
import { BadRequestError } from '../utils/errors.js';

export function getSlackAuthUrl(userId: string): string {
  if (!env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET) {
    throw new BadRequestError('Slack OAuth is not configured on this server (missing SLACK_CLIENT_ID/SECRET)');
  }

  const state = signOAuthState({ provider: 'slack', userId });
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: 'chat:write,channels:read,groups:read,incoming-webhook',
    redirect_uri: env.SLACK_REDIRECT_URI,
    state,
  });

  return `https://slack.com/oauth/v2/authorize?${params.toString()}`;
}

interface SlackOAuthResponse {
  ok: boolean;
  error?: string;
  access_token?: string;
  scope?: string;
  authed_user?: { id?: string };
  team?: { id?: string; name?: string };
  incoming_webhook?: {
    channel?: string;
    channel_id?: string;
  };
}

export async function handleSlackCallback(code: string, state: string): Promise<{ userId: string }> {
  let parsedState: { provider: string; userId: string };
  try {
    parsedState = verifyOAuthState<{ provider: string; userId: string }>(state);
  } catch (err) {
    throw new BadRequestError(err instanceof Error ? err.message : 'Invalid Slack OAuth state');
  }

  if (parsedState.provider !== 'slack' || !parsedState.userId) {
    throw new BadRequestError('Invalid Slack OAuth state payload');
  }

  const body = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    client_secret: env.SLACK_CLIENT_SECRET,
    code,
    redirect_uri: env.SLACK_REDIRECT_URI,
  });

  const resp = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await resp.json()) as SlackOAuthResponse;
  if (!data.ok || !data.access_token || !data.team?.id) {
    throw new BadRequestError(`Slack OAuth token exchange failed: ${data.error ?? 'unknown_error'}`);
  }

  const encryptedToken = encryptSecret(data.access_token);

  await prisma.slackIntegration.upsert({
    where: { userId: parsedState.userId },
    update: {
      teamId: data.team.id,
      teamName: data.team.name ?? 'Slack Workspace',
      channelId: data.incoming_webhook?.channel_id ?? null,
      channelName: data.incoming_webhook?.channel ?? null,
      botAccessTokenEncrypted: encryptedToken,
      authedUserId: data.authed_user?.id ?? null,
      scope: data.scope ?? null,
      isActive: true,
      connectedAt: new Date(),
      revokedAt: null,
    },
    create: {
      userId: parsedState.userId,
      teamId: data.team.id,
      teamName: data.team.name ?? 'Slack Workspace',
      channelId: data.incoming_webhook?.channel_id ?? null,
      channelName: data.incoming_webhook?.channel ?? null,
      botAccessTokenEncrypted: encryptedToken,
      authedUserId: data.authed_user?.id ?? null,
      scope: data.scope ?? null,
      isActive: true,
    },
  });

  return { userId: parsedState.userId };
}

export async function getSlackStatus(userId: string): Promise<SlackIntegrationDTO> {
  const integration = await prisma.slackIntegration.findUnique({
    where: { userId },
  });

  if (!integration || !integration.isActive) {
    return {
      connected: false,
      teamId: null,
      teamName: null,
      channelId: null,
      channelName: null,
      connectedAt: null,
    };
  }

  return {
    connected: true,
    teamId: integration.teamId,
    teamName: integration.teamName,
    channelId: integration.channelId,
    channelName: integration.channelName,
    connectedAt: integration.connectedAt.toISOString(),
  };
}

export async function disconnectSlack(userId: string): Promise<void> {
  const integration = await prisma.slackIntegration.findUnique({
    where: { userId },
  });

  if (!integration || !integration.isActive) {
    return;
  }

  try {
    const token = decryptSecret(integration.botAccessTokenEncrypted);
    const client = new WebClient(token);
    await client.auth.revoke();
  } catch (err) {
    logger.warn({ err, userId }, 'Slack token revoke call failed; proceeding with local disconnect');
  }

  await prisma.slackIntegration.update({
    where: { userId },
    data: {
      isActive: false,
      revokedAt: new Date(),
    },
  });
}

export interface RateLimitAlertPayload {
  userId: string;
  senderId: string;
  senderEmail: string;
  senderName: string;
  windowStart: Date;
  windowEnd: Date;
  limitValue: number;
  usedCount: number;
  rescheduledTo: Date;
}

export async function sendRateLimitSlackNotification(
  payload: RateLimitAlertPayload,
): Promise<boolean> {
  const redisLockKey = `slack:ratelimit_notified:${payload.senderId}:${payload.windowStart.getTime()}`;

  // Distributed idempotency guard: only one worker may notify per sender + hour window
  const lockAcquired = await redisClient.set(redisLockKey, '1', 'PX', 7200_000, 'NX');
  if (lockAcquired !== 'OK') {
    return false;
  }

  const integration = await prisma.slackIntegration.findUnique({
    where: { userId: payload.userId },
  });

  if (!integration || !integration.isActive) {
    logger.info(
      { userId: payload.userId, senderId: payload.senderId },
      'Hourly rate limit hit; Slack not connected for user, skipping notification',
    );
    return false;
  }

  // Database idempotency check & atomic mark
  const updated = await prisma.rateLimitRecord.updateMany({
    where: {
      senderId: payload.senderId,
      windowStart: payload.windowStart,
      slackNotifiedAt: null,
    },
    data: {
      slackNotifiedAt: new Date(),
    },
  });

  if (updated.count === 0) {
    return false;
  }

  try {
    const botToken = decryptSecret(integration.botAccessTokenEncrypted);
    const client = new WebClient(botToken);
    const targetChannel = integration.channelId || env.SLACK_DEFAULT_CHANNEL;

    const text = `ReachInbox Rate Limit Alert: Sender ${payload.senderName} (${payload.senderEmail}) reached its hourly limit of ${payload.limitValue} emails.`;

    await client.chat.postMessage({
      channel: targetChannel,
      text,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: 'ReachInbox: Sender Hourly Rate Limit Reached',
          },
        },
        {
          type: 'section',
          fields: [
            { type: 'mrkdwn', text: `*Sender:*\n${payload.senderName} (${payload.senderEmail})` },
            { type: 'mrkdwn', text: `*Hourly Limit:*\n${payload.usedCount} / ${payload.limitValue} emails` },
            { type: 'mrkdwn', text: `*Window:*\n${payload.windowStart.toISOString()} - ${payload.windowEnd.toISOString()}` },
            { type: 'mrkdwn', text: `*Rescheduled To:*\n${payload.rescheduledTo.toISOString()}` },
          ],
        },
      ],
    });

    logger.info(
      { userId: payload.userId, senderId: payload.senderId, channel: targetChannel },
      'Sent Slack rate-limit notification',
    );
    return true;
  } catch (err) {
    logger.error(
      { err, userId: payload.userId, senderId: payload.senderId },
      'Failed to deliver Slack rate-limit notification',
    );
    return false;
  }
}
