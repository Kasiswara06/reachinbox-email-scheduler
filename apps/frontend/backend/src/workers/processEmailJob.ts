import { DelayedError, type Job } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import type { EmailJobPayload } from '../queues/emailQueue.js';
import { indexEmailRecord } from '../services/elasticService.js';
import {
  acquireSendSlot,
  recordHourlyWindowUsage,
  reserveNextWindowTimestamp,
} from '../services/rateLimitService.js';
import { sendRateLimitSlackNotification } from '../services/slackService.js';
import { sendViaEtherealSmtp } from '../services/smtpService.js';

async function refreshCampaignTerminalStatus(campaignId: string): Promise<void> {
  const campaign = await prisma.emailCampaign.findUnique({
    where: { id: campaignId },
    select: { id: true, totalRecipients: true, status: true },
  });
  if (!campaign || campaign.status === 'CANCELLED') return;

  const counts = await prisma.scheduledEmail.groupBy({
    by: ['status'],
    where: { campaignId },
    _count: { _all: true },
  });

  let sent = 0;
  let failed = 0;
  let terminal = 0;

  for (const row of counts) {
    if (row.status === 'SENT') {
      sent += row._count._all;
      terminal += row._count._all;
    } else if (row.status === 'FAILED') {
      failed += row._count._all;
      terminal += row._count._all;
    } else if (row.status === 'CANCELLED') {
      terminal += row._count._all;
    }
  }

  let nextStatus = campaign.status;
  if (terminal >= campaign.totalRecipients) {
    nextStatus = failed > 0 ? 'PARTIALLY_FAILED' : 'COMPLETED';
  } else if (campaign.status === 'SCHEDULED') {
    nextStatus = 'IN_PROGRESS';
  }

  await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      sentCount: sent,
      failedCount: failed,
      status: nextStatus,
    },
  });
}

export async function processEmailJob(job: Job<EmailJobPayload>, token?: string): Promise<void> {
  const { scheduledEmailId } = job.data;

  const email = await prisma.scheduledEmail.findUnique({
    where: { id: scheduledEmailId },
    include: {
      sender: true,
      campaign: { select: { id: true, status: true } },
    },
  });

  if (!email) {
    logger.warn({ scheduledEmailId, jobId: job.id }, 'ScheduledEmail record missing; skipping job');
    return;
  }

  // Idempotency guard: never re-send an already sent or cancelled email
  if (email.status === 'SENT' || email.status === 'CANCELLED') {
    logger.info({ scheduledEmailId, status: email.status }, 'Skipping already finalized email');
    return;
  }

  if (email.campaign.status === 'CANCELLED') {
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: { status: 'CANCELLED' },
    });
    return;
  }

  if (email.campaign.status === 'PAUSED') {
    const resumeCheckAt = Date.now() + 60_000;
    if (token) {
      await job.moveToDelayed(resumeCheckAt, token);
      throw new DelayedError();
    }
    return;
  }

  const effectiveDelayMs = Math.max(
    job.data.delayBetweenEmailsMs,
    env.MIN_DELAY_BETWEEN_EMAILS_MS,
  );
  const effectiveHourlyLimit = Math.max(1, job.data.hourlyLimit || email.sender.hourlyLimit);

  const slot = await acquireSendSlot({
    senderId: email.senderId,
    minDelayMs: effectiveDelayMs,
    hourlyLimit: effectiveHourlyLimit,
  });

  if (!slot.allowed) {
    if (slot.reason === 'HOURLY_LIMIT') {
      const rescheduleAtMs = await reserveNextWindowTimestamp({
        senderId: email.senderId,
        nextWindowStartMs: slot.windowEndMs,
        hourlyLimit: effectiveHourlyLimit,
        spacingMs: effectiveDelayMs,
      });

      const rescheduleDate = new Date(rescheduleAtMs);

      await prisma.$transaction([
        prisma.scheduledEmail.update({
          where: { id: email.id },
          data: {
            status: 'RESCHEDULED',
            scheduledAt: rescheduleDate,
          },
        }),
        prisma.emailEvent.create({
          data: {
            scheduledEmailId: email.id,
            userId: email.userId,
            eventType: 'RESCHEDULED_RATE_LIMIT',
            message: `Hourly limit (${effectiveHourlyLimit}/hr) reached for ${email.sender.email}; rescheduled to ${rescheduleDate.toISOString()}`,
            metadata: {
              windowStart: new Date(slot.windowStartMs).toISOString(),
              windowEnd: new Date(slot.windowEndMs).toISOString(),
              usedCount: slot.usedCount,
              hourlyLimit: effectiveHourlyLimit,
            },
          },
        }),
      ]);

      await recordHourlyWindowUsage({
        userId: email.userId,
        senderId: email.senderId,
        windowStartMs: slot.windowStartMs,
        windowEndMs: slot.windowEndMs,
        limitValue: effectiveHourlyLimit,
        usedCount: slot.usedCount,
      });

      await sendRateLimitSlackNotification({
        userId: email.userId,
        senderId: email.senderId,
        senderEmail: email.sender.email,
        senderName: email.sender.name,
        windowStart: new Date(slot.windowStartMs),
        windowEnd: new Date(slot.windowEndMs),
        limitValue: effectiveHourlyLimit,
        usedCount: slot.usedCount,
        rescheduledTo: rescheduleDate,
      });

      void indexEmailRecord(email.id);

      if (token) {
        await job.moveToDelayed(rescheduleAtMs, token);
        throw new DelayedError();
      }
      return;
    }

    // MIN_DELAY case: move to next allowed slot with small jitter to avoid thundering herd
    const jitterMs = Math.floor(Math.random() * 120);
    const retryAtMs = slot.retryAtMs + jitterMs;

    await prisma.$transaction([
      prisma.scheduledEmail.update({
        where: { id: email.id },
        data: { scheduledAt: new Date(retryAtMs) },
      }),
      prisma.emailEvent.create({
        data: {
          scheduledEmailId: email.id,
          userId: email.userId,
          eventType: 'DELAY_THROTTLED',
          message: `Minimum send delay enforced; deferred to ${new Date(retryAtMs).toISOString()}`,
        },
      }),
    ]);

    if (token) {
      await job.moveToDelayed(retryAtMs, token);
      throw new DelayedError();
    }
    return;
  }

  // Claim processing atomically in DB
  const claim = await prisma.scheduledEmail.updateMany({
    where: {
      id: email.id,
      status: { notIn: ['SENT', 'CANCELLED'] },
    },
    data: {
      status: 'PROCESSING',
      attempts: { increment: 1 },
    },
  });

  if (claim.count === 0) {
    return;
  }

  await recordHourlyWindowUsage({
    userId: email.userId,
    senderId: email.senderId,
    windowStartMs: slot.windowStartMs,
    windowEndMs: slot.windowEndMs,
    limitValue: effectiveHourlyLimit,
    usedCount: slot.usedCount,
  });

  try {
    const result = await sendViaEtherealSmtp({
      sender: {
        name: email.sender.name,
        email: email.sender.email,
        smtpHost: email.sender.smtpHost,
        smtpPort: email.sender.smtpPort,
        smtpUser: email.sender.smtpUser,
        smtpPassEncrypted: email.sender.smtpPassEncrypted,
      },
      toEmail: email.recipientEmail,
      toName: email.recipientName,
      subject: email.subject,
      body: email.body,
    });

    const sentAt = new Date();
    await prisma.$transaction([
      prisma.scheduledEmail.update({
        where: { id: email.id },
        data: {
          status: 'SENT',
          sentAt,
          messageId: result.messageId,
          etherealPreviewUrl: result.etherealPreviewUrl,
          errorMessage: null,
        },
      }),
      prisma.emailEvent.create({
        data: {
          scheduledEmailId: email.id,
          userId: email.userId,
          eventType: 'SENT',
          message: `Delivered via SMTP (${result.messageId})`,
          metadata: {
            messageId: result.messageId,
            etherealPreviewUrl: result.etherealPreviewUrl,
          },
        },
      }),
    ]);

    await refreshCampaignTerminalStatus(email.campaignId);
    await indexEmailRecord(email.id);

    logger.info(
      {
        scheduledEmailId: email.id,
        recipient: email.recipientEmail,
        messageId: result.messageId,
        previewUrl: result.etherealPreviewUrl,
      },
      'Email sent successfully',
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'SMTP delivery error';
    const maxAttempts = job.opts.attempts ?? env.EMAIL_MAX_ATTEMPTS;
    const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

    if (isFinalAttempt) {
      await prisma.$transaction([
        prisma.scheduledEmail.update({
          where: { id: email.id },
          data: {
            status: 'FAILED',
            failedAt: new Date(),
            errorMessage: errMsg,
          },
        }),
        prisma.emailEvent.create({
          data: {
            scheduledEmailId: email.id,
            userId: email.userId,
            eventType: 'FAILED',
            message: errMsg,
            metadata: { attemptsMade: job.attemptsMade + 1 },
          },
        }),
      ]);
      await refreshCampaignTerminalStatus(email.campaignId);
      await indexEmailRecord(email.id);
    } else {
      await prisma.$transaction([
        prisma.scheduledEmail.update({
          where: { id: email.id },
          data: {
            status: 'QUEUED',
            errorMessage: errMsg,
          },
        }),
        prisma.emailEvent.create({
          data: {
            scheduledEmailId: email.id,
            userId: email.userId,
            eventType: 'RETRY_SCHEDULED',
            message: `Attempt ${job.attemptsMade + 1} failed: ${errMsg}`,
          },
        }),
      ]);
    }

    throw err;
  }
}
