import { z } from 'zod';
import { EMAIL_STATUSES, MAX_RECIPIENTS_PER_BATCH } from './constants.js';

export const recipientInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid recipient email format').max(320),
  name: z.string().trim().max(120).optional(),
});

export const scheduleEmailsSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(300, 'Subject too long'),
  body: z.string().trim().min(1, 'Email body is required').max(100000, 'Email body too large'),
  recipients: z
    .array(recipientInputSchema)
    .min(1, 'At least one valid recipient is required')
    .max(MAX_RECIPIENTS_PER_BATCH, `Maximum ${MAX_RECIPIENTS_PER_BATCH} recipients per batch`),
  senderId: z.string().uuid('Invalid sender ID'),
  startTime: z.string().datetime({ message: 'Valid ISO 8601 startTime is required' }),
  delayBetweenEmailsMs: z
    .number()
    .int()
    .min(0, 'Delay cannot be negative')
    .max(3_600_000, 'Delay cannot exceed 1 hour'),
  hourlyLimit: z
    .number()
    .int()
    .min(1, 'Hourly limit must be at least 1')
    .max(100_000, 'Hourly limit too large'),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, 'Idempotency key must be at least 8 characters')
    .max(128, 'Idempotency key too long'),
});

export type ScheduleEmailsInput = z.infer<typeof scheduleEmailsSchema>;

export const createSenderSchema = z.object({
  name: z.string().trim().min(1, 'Sender name is required').max(100),
  email: z.string().trim().toLowerCase().email('Valid sender email is required').max(320),
  smtpHost: z.string().trim().min(1).max(255).optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpUser: z.string().trim().max(255).optional(),
  smtpPass: z.string().max(255).optional(),
  hourlyLimit: z.number().int().min(1).max(100_000).optional(),
  isDefault: z.boolean().optional(),
});

export type CreateSenderInput = z.infer<typeof createSenderSchema>;

export const emailQuerySchema = z.object({
  tab: z.enum(['scheduled', 'sent', 'failed', 'all']).default('scheduled'),
  status: z.enum(EMAIL_STATUSES).optional(),
  senderId: z.string().uuid().optional(),
  campaignId: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type EmailQueryInput = z.infer<typeof emailQuerySchema>;

export const updateCampaignStatusSchema = z.object({
  status: z.enum(['PAUSED', 'SCHEDULED', 'CANCELLED']),
});

export type UpdateCampaignStatusInput = z.infer<typeof updateCampaignStatusSchema>;
