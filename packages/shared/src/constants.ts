export const QUEUE_NAMES = {
  EMAIL_SEND: 'email-send-queue',
  ELASTIC_SYNC: 'elastic-sync-queue',
} as const;

export const EMAIL_STATUSES = [
  'PENDING',
  'QUEUED',
  'PROCESSING',
  'RESCHEDULED',
  'SENT',
  'FAILED',
  'CANCELLED',
] as const;

export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const CAMPAIGN_STATUSES = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'PAUSED',
  'CANCELLED',
  'PARTIALLY_FAILED',
] as const;

export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_RECIPIENTS_PER_BATCH = 10000;
