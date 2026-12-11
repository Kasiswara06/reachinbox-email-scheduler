import type { EmailQueryInput } from '@reachinbox/shared';
import { esClient } from '../config/elasticsearch.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';

export interface IndexedEmailDoc {
  id: string;
  campaignId: string;
  userId: string;
  senderId: string;
  senderEmail: string;
  senderName: string;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  status: string;
  scheduledAt: string;
  originalScheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function indexEmailRecord(scheduledEmailId: string): Promise<boolean> {
  const record = await prisma.scheduledEmail.findUnique({
    where: { id: scheduledEmailId },
    include: {
      sender: { select: { email: true, name: true } },
    },
  });

  if (!record) return true;

  const doc: IndexedEmailDoc = {
    id: record.id,
    campaignId: record.campaignId,
    userId: record.userId,
    senderId: record.senderId,
    senderEmail: record.sender.email,
    senderName: record.sender.name,
    recipientEmail: record.recipientEmail,
    recipientName: record.recipientName,
    subject: record.subject,
    status: record.status,
    scheduledAt: record.scheduledAt.toISOString(),
    originalScheduledAt: record.originalScheduledAt.toISOString(),
    sentAt: record.sentAt?.toISOString() ?? null,
    failedAt: record.failedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };

  try {
    await esClient.index({
      index: env.ELASTICSEARCH_INDEX,
      id: record.id,
      document: doc,
    });

    await prisma.$transaction([
      prisma.scheduledEmail.update({
        where: { id: record.id },
        data: { esSyncedAt: new Date() },
      }),
      prisma.elasticOutbox.updateMany({
        where: { scheduledEmailId: record.id, processedAt: null },
        data: { processedAt: new Date() },
      }),
    ]);

    return true;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Elasticsearch indexing error';
    logger.warn({ err, scheduledEmailId }, 'Failed to index email in Elasticsearch; queuing in outbox');

    await prisma.elasticOutbox.upsert({
      where: { scheduledEmailId: record.id },
      update: {
        attempts: { increment: 1 },
        lastError: errMsg,
        processedAt: null,
        nextRetryAt: new Date(Date.now() + 15_000),
      },
      create: {
        scheduledEmailId: record.id,
        operation: 'UPSERT',
        attempts: 1,
        lastError: errMsg,
        nextRetryAt: new Date(Date.now() + 15_000),
      },
    });
    return false;
  }
}

export async function processElasticOutboxBatch(batchSize = 50): Promise<number> {
  const pending = await prisma.elasticOutbox.findMany({
    where: {
      processedAt: null,
      nextRetryAt: { lte: new Date() },
      attempts: { lt: 10 },
    },
    take: batchSize,
    orderBy: { nextRetryAt: 'asc' },
  });

  let synced = 0;
  for (const item of pending) {
    const ok = await indexEmailRecord(item.scheduledEmailId);
    if (ok) synced++;
  }
  return synced;
}

export async function searchEmailIdsInElastic(
  userId: string,
  query: EmailQueryInput,
): Promise<{ ids: string[]; total: number }> {
  const must: Record<string, unknown>[] = [{ term: { userId } }];

  if (query.tab === 'scheduled') {
    must.push({ terms: { status: ['PENDING', 'QUEUED', 'PROCESSING', 'RESCHEDULED'] } });
  } else if (query.tab === 'sent') {
    must.push({ terms: { status: ['SENT', 'FAILED'] } });
  } else if (query.tab === 'failed') {
    must.push({ term: { status: 'FAILED' } });
  }

  if (query.status) {
    must.push({ term: { status: query.status } });
  }
  if (query.senderId) {
    must.push({ term: { senderId: query.senderId } });
  }
  if (query.campaignId) {
    must.push({ term: { campaignId: query.campaignId } });
  }

  if (query.search && query.search.trim().length > 0) {
    must.push({
      multi_match: {
        query: query.search.trim(),
        fields: ['recipientEmail^2', 'subject^2', 'recipientName', 'senderEmail', 'senderName'],
        type: 'phrase_prefix',
      },
    });
  }

  const from = (query.page - 1) * query.limit;
  const sortField = query.tab === 'sent' ? 'sentAt' : 'scheduledAt';
  const sortOrder = query.tab === 'sent' ? 'desc' : 'asc';

  const result = await esClient.search<{ id: string }>({
    index: env.ELASTICSEARCH_INDEX,
    from,
    size: query.limit,
    query: {
      bool: { filter: must.filter((m) => !('multi_match' in m)), must: must.filter((m) => 'multi_match' in m) },
    },
    sort: [{ [sortField]: { order: sortOrder, missing: '_last' } }, { createdAt: { order: 'desc' } }],
    _source: false,
  });

  const hits = result.hits.hits;
  const total =
    typeof result.hits.total === 'number'
      ? result.hits.total
      : (result.hits.total?.value ?? hits.length);

  return {
    ids: hits.map((h) => h._id).filter((id): id is string => Boolean(id)),
    total,
  };
}
