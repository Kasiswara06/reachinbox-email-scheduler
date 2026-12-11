import { Client } from '@elastic/elasticsearch';
import { env } from './env.js';
import { logger } from './logger.js';

export const esClient = new Client({
  node: env.ELASTICSEARCH_URL,
  requestTimeout: 5000,
  maxRetries: 2,
});

export async function ensureEmailIndex(): Promise<boolean> {
  try {
    const exists = await esClient.indices.exists({ index: env.ELASTICSEARCH_INDEX });
    if (!exists) {
      await esClient.indices.create({
        index: env.ELASTICSEARCH_INDEX,
        mappings: {
          properties: {
            id: { type: 'keyword' },
            campaignId: { type: 'keyword' },
            userId: { type: 'keyword' },
            senderId: { type: 'keyword' },
            senderEmail: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            senderName: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            recipientEmail: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            recipientName: { type: 'text' },
            subject: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            status: { type: 'keyword' },
            scheduledAt: { type: 'date' },
            originalScheduledAt: { type: 'date' },
            sentAt: { type: 'date' },
            failedAt: { type: 'date' },
            createdAt: { type: 'date' },
            updatedAt: { type: 'date' },
          },
        },
      });
      logger.info({ index: env.ELASTICSEARCH_INDEX }, 'Created Elasticsearch index');
    }
    return true;
  } catch (err) {
    logger.warn({ err, index: env.ELASTICSEARCH_INDEX }, 'Elasticsearch unavailable during index check');
    return false;
  }
}
