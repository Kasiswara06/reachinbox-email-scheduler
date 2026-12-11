import crypto from 'node:crypto';
import type { EmailStatus, Prisma } from '@prisma/client';
import type {
  CampaignDTO,
  EmailQueryInput,
  PaginatedResponse,
  ScheduleEmailsInput,
  ScheduledEmailDTO,
} from '@reachinbox/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { buildDeterministicJobId, emailQueue } from '../queues/emailQueue.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { indexEmailRecord, searchEmailIdsInElastic } from './elasticService.js';

function mapScheduledEmail(record: {
  id: string;
  campaignId: string;
  userId: string;
  senderId: string;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduledAt: Date;
  originalScheduledAt: Date;
  sentAt: Date | null;
  failedAt: Date | null;
  attempts: number;
  maxAttempts: number;
  messageId: string | null;
  etherealPreviewUrl: string | null;
  errorMessage: string | null;
  idempotencyKey: string;
  bullmqJobId: string | null;
  createdAt: Date;
  updatedAt: Date;
  sender: { email: string; name: string };
  events?: Array<{
    id: string;
    scheduledEmailId: string;
    eventType: string;
    message: string | null;
    metadata: Prisma.JsonValue;
    createdAt: Date;
  }>;
}): ScheduledEmailDTO {
  return {
    id: record.id,
    campaignId: record.campaignId,
    userId: record.userId,
    senderId: record.senderId,
    senderEmail: record.sender.email,
    senderName: record.sender.name,
    recipientEmail: record.recipientEmail,
    recipientName: record.recipientName,
    subject: record.subject,
    body: record.body,
    status: record.status,
    scheduledAt: record.scheduledAt.toISOString(),
    originalScheduledAt: record.originalScheduledAt.toISOString(),
    sentAt: record.sentAt?.toISOString() ?? null,
    failedAt: record.failedAt?.toISOString() ?? null,
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    messageId: record.messageId,
    etherealPreviewUrl: record.etherealPreviewUrl,
    errorMessage: record.errorMessage,
    idempotencyKey: record.idempotencyKey,
    bullmqJobId: record.bullmqJobId,
    events: record.events?.map((ev) => ({
      id: ev.id,
      scheduledEmailId: ev.scheduledEmailId,
      eventType: ev.eventType,
      message: ev.message,
      metadata: (ev.metadata as Record<string, unknown> | null) ?? null,
      createdAt: ev.createdAt.toISOString(),
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function scheduleEmailsCampaign(
  userId: string,
  input: ScheduleEmailsInput,
): Promise<{ campaign: CampaignDTO; deduplicated: boolean }> {
  // Check idempotency key first
  const existingCampaign = await prisma.emailCampaign.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } },
  });

  if (existingCampaign) {
    return {
      campaign: {
        id: existingCampaign.id,
        userId: existingCampaign.userId,
        senderId: existingCampaign.senderId,
        subject: existingCampaign.subject,
        body: existingCampaign.body,
        status: existingCampaign.status,
        startTime: existingCampaign.startTime.toISOString(),
        delayBetweenEmailsMs: existingCampaign.delayBetweenEmailsMs,
        hourlyLimit: existingCampaign.hourlyLimit,
        totalRecipients: existingCampaign.totalRecipients,
        sentCount: existingCampaign.sentCount,
        failedCount: existingCampaign.failedCount,
        idempotencyKey: existingCampaign.idempotencyKey,
        createdAt: existingCampaign.createdAt.toISOString(),
        updatedAt: existingCampaign.updatedAt.toISOString(),
      },
      deduplicated: true,
    };
  }

  // Verify sender ownership
  const sender = await prisma.sender.findFirst({
    where: { id: input.senderId, userId, isActive: true },
  });
  if (!sender) {
    throw new NotFoundError('Selected sender was not found or is inactive');
  }

  // Deduplicate recipients server-side defensively
  const uniqueMap = new Map<string, { email: string; name?: string }>();
  for (const r of input.recipients) {
    const normalizedEmail = r.email.trim().toLowerCase();
    if (!uniqueMap.has(normalizedEmail)) {
      uniqueMap.set(normalizedEmail, { email: normalizedEmail, name: r.name?.trim() || undefined });
    }
  }
  const uniqueRecipients = Array.from(uniqueMap.values());

  const startMs = Math.max(new Date(input.startTime).getTime(), Date.now());
  const effectiveDelayMs = Math.max(input.delayBetweenEmailsMs, env.MIN_DELAY_BETWEEN_EMAILS_MS);

  // Persist campaign, recipients, scheduled emails, and initial events in a single DB transaction BEFORE enqueuing
  const created = await prisma.$transaction(async (tx) => {
    const campaign = await tx.emailCampaign.create({
      data: {
        userId,
        senderId: sender.id,
        subject: input.subject,
        body: input.body,
        status: 'SCHEDULED',
        startTime: new Date(startMs),
        delayBetweenEmailsMs: effectiveDelayMs,
        hourlyLimit: input.hourlyLimit,
        totalRecipients: uniqueRecipients.length,
        idempotencyKey: input.idempotencyKey,
      },
    });

    const scheduledRows: Array<{
      id: string;
      scheduledAt: Date;
      bullmqJobId: string;
    }> = [];

    for (let i = 0; i < uniqueRecipients.length; i++) {
      const rec = uniqueRecipients[i];
      const scheduledAt = new Date(startMs + i * effectiveDelayMs);
      const emailId = crypto.randomUUID();
      const jobId = buildDeterministicJobId(emailId);
      const emailIdempotencyKey = `${campaign.id}:${rec.email}`;

      const recipientRow = await tx.emailRecipient.create({
        data: {
          campaignId: campaign.id,
          userId,
          email: rec.email,
          name: rec.name ?? null,
        },
      });

      await tx.scheduledEmail.create({
        data: {
          id: emailId,
          campaignId: campaign.id,
          recipientId: recipientRow.id,
          userId,
          senderId: sender.id,
          recipientEmail: rec.email,
          recipientName: rec.name ?? null,
          subject: input.subject,
          body: input.body,
          status: 'PENDING',
          scheduledAt,
          originalScheduledAt: scheduledAt,
          maxAttempts: env.EMAIL_MAX_ATTEMPTS,
          idempotencyKey: emailIdempotencyKey,
          bullmqJobId: jobId,
        },
      });

      await tx.emailEvent.create({
        data: {
          scheduledEmailId: emailId,
          userId,
          eventType: 'SCHEDULED',
          message: `Scheduled for ${scheduledAt.toISOString()}`,
          metadata: { senderEmail: sender.email, delayBetweenEmailsMs: effectiveDelayMs },
        },
      });

      scheduledRows.push({ id: emailId, scheduledAt, bullmqJobId: jobId });
    }

    return { campaign, scheduledRows };
  });

  // Enqueue delayed BullMQ jobs in chunks so 1,000+ emails don't spike memory or Redis pipelining
  const CHUNK_SIZE = 200;
  const now = Date.now();

  for (let i = 0; i < created.scheduledRows.length; i += CHUNK_SIZE) {
    const slice = created.scheduledRows.slice(i, i + CHUNK_SIZE);
    await emailQueue.addBulk(
      slice.map((row) => ({
        name: 'send-email',
        data: {
          scheduledEmailId: row.id,
          campaignId: created.campaign.id,
          userId,
          senderId: sender.id,
          delayBetweenEmailsMs: effectiveDelayMs,
          hourlyLimit: input.hourlyLimit,
        },
        opts: {
          jobId: row.bullmqJobId,
          delay: Math.max(0, row.scheduledAt.getTime() - now),
        },
      })),
    );

    await prisma.scheduledEmail.updateMany({
      where: {
        id: { in: slice.map((r) => r.id) },
        status: 'PENDING',
      },
      data: { status: 'QUEUED' },
    });
  }

  // Index asynchronously (outbox catches any ES outage without failing scheduling)
  void Promise.allSettled(created.scheduledRows.map((row) => indexEmailRecord(row.id)));

  return {
    campaign: {
      id: created.campaign.id,
      userId: created.campaign.userId,
      senderId: created.campaign.senderId,
      subject: created.campaign.subject,
      body: created.campaign.body,
      status: created.campaign.status,
      startTime: created.campaign.startTime.toISOString(),
      delayBetweenEmailsMs: created.campaign.delayBetweenEmailsMs,
      hourlyLimit: created.campaign.hourlyLimit,
      totalRecipients: created.campaign.totalRecipients,
      sentCount: created.campaign.sentCount,
      failedCount: created.campaign.failedCount,
      idempotencyKey: created.campaign.idempotencyKey,
      createdAt: created.campaign.createdAt.toISOString(),
      updatedAt: created.campaign.updatedAt.toISOString(),
    },
    deduplicated: false,
  };
}

export async function listEmails(
  userId: string,
  query: EmailQueryInput,
): Promise<PaginatedResponse<ScheduledEmailDTO>> {
  // Try Elasticsearch first for search/filtering, fall back to PostgreSQL if ES is unavailable
  try {
    const esResult = await searchEmailIdsInElastic(userId, query);
    if (esResult.ids.length === 0) {
      return {
        items: [],
        total: esResult.total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(esResult.total / query.limit)),
        source: 'elasticsearch',
      };
    }

    const rows = await prisma.scheduledEmail.findMany({
      where: { id: { in: esResult.ids }, userId },
      include: { sender: { select: { email: true, name: true } } },
    });

    const rowById = new Map(rows.map((r) => [r.id, r]));
    const ordered = esResult.ids
      .map((id) => rowById.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));

    return {
      items: ordered.map(mapScheduledEmail),
      total: esResult.total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(esResult.total / query.limit)),
      source: 'elasticsearch',
    };
  } catch (err) {
    logger.warn({ err }, 'Elasticsearch query unavailable; falling back to PostgreSQL source of truth');
  }

  // PostgreSQL fallback
  const where: Prisma.ScheduledEmailWhereInput = { userId };

  if (query.tab === 'scheduled') {
    where.status = { in: ['PENDING', 'QUEUED', 'PROCESSING', 'RESCHEDULED'] };
  } else if (query.tab === 'sent') {
    where.status = { in: ['SENT', 'FAILED'] };
  } else if (query.tab === 'failed') {
    where.status = 'FAILED';
  }

  if (query.status) where.status = query.status;
  if (query.senderId) where.senderId = query.senderId;
  if (query.campaignId) where.campaignId = query.campaignId;

  if (query.search && query.search.trim().length > 0) {
    const term = query.search.trim();
    where.OR = [
      { recipientEmail: { contains: term, mode: 'insensitive' } },
      { recipientName: { contains: term, mode: 'insensitive' } },
      { subject: { contains: term, mode: 'insensitive' } },
      { sender: { email: { contains: term, mode: 'insensitive' } } },
    ];
  }

  const orderBy: Prisma.ScheduledEmailOrderByWithRelationInput[] =
    query.tab === 'sent'
      ? [{ sentAt: 'desc' }, { failedAt: 'desc' }, { createdAt: 'desc' }]
      : [{ scheduledAt: 'asc' }, { createdAt: 'desc' }];

  const [total, rows] = await Promise.all([
    prisma.scheduledEmail.count({ where }),
    prisma.scheduledEmail.findMany({
      where,
      include: { sender: { select: { email: true, name: true } } },
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    items: rows.map(mapScheduledEmail),
    total,
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
    source: 'database',
  };
}

export async function getEmailDetails(userId: string, emailId: string): Promise<ScheduledEmailDTO> {
  const email = await prisma.scheduledEmail.findFirst({
    where: { id: emailId, userId },
    include: {
      sender: { select: { email: true, name: true } },
      events: { orderBy: { createdAt: 'asc' } },
    },
  });

  if (!email) {
    throw new NotFoundError('Scheduled email not found');
  }

  return mapScheduledEmail(email);
}

export async function listCampaigns(userId: string): Promise<CampaignDTO[]> {
  const campaigns = await prisma.emailCampaign.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return campaigns.map((c) => ({
    id: c.id,
    userId: c.userId,
    senderId: c.senderId,
    subject: c.subject,
    body: c.body,
    status: c.status,
    startTime: c.startTime.toISOString(),
    delayBetweenEmailsMs: c.delayBetweenEmailsMs,
    hourlyLimit: c.hourlyLimit,
    totalRecipients: c.totalRecipients,
    sentCount: c.sentCount,
    failedCount: c.failedCount,
    idempotencyKey: c.idempotencyKey,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));
}

export async function updateCampaignStatus(
  userId: string,
  campaignId: string,
  status: 'PAUSED' | 'SCHEDULED' | 'CANCELLED',
): Promise<CampaignDTO> {
  const campaign = await prisma.emailCampaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) {
    throw new NotFoundError('Campaign not found');
  }
  if (campaign.status === 'COMPLETED' || campaign.status === 'CANCELLED') {
    throw new ConflictError(`Cannot transition campaign from ${campaign.status}`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const nextCampaign = await tx.emailCampaign.update({
      where: { id: campaignId },
      data: { status },
    });

    if (status === 'CANCELLED') {
      await tx.scheduledEmail.updateMany({
        where: {
          campaignId,
          status: { in: ['PENDING', 'QUEUED', 'RESCHEDULED'] },
        },
        data: { status: 'CANCELLED' },
      });
    }

    return nextCampaign;
  });

  if (status === 'CANCELLED') {
    const cancelledEmails = await prisma.scheduledEmail.findMany({
      where: { campaignId, status: 'CANCELLED' },
      select: { id: true, bullmqJobId: true },
    });
    for (const email of cancelledEmails) {
      if (email.bullmqJobId) {
        const job = await emailQueue.getJob(email.bullmqJobId);
        if (job) {
          await job.remove().catch(() => undefined);
        }
      }
      void indexEmailRecord(email.id);
    }
  }

  return {
    id: updated.id,
    userId: updated.userId,
    senderId: updated.senderId,
    subject: updated.subject,
    body: updated.body,
    status: updated.status,
    startTime: updated.startTime.toISOString(),
    delayBetweenEmailsMs: updated.delayBetweenEmailsMs,
    hourlyLimit: updated.hourlyLimit,
    totalRecipients: updated.totalRecipients,
    sentCount: updated.sentCount,
    failedCount: updated.failedCount,
    idempotencyKey: updated.idempotencyKey,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}
