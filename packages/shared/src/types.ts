import type { CampaignStatus, EmailStatus } from './constants.js';

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: 'USER' | 'ADMIN';
  createdAt: string;
}

export interface SenderDTO {
  id: string;
  name: string;
  email: string;
  smtpHost: string;
  smtpPort: number;
  hourlyLimit: number;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CampaignDTO {
  id: string;
  userId: string;
  senderId: string;
  subject: string;
  body: string;
  status: CampaignStatus;
  startTime: string;
  delayBetweenEmailsMs: number;
  hourlyLimit: number;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailEventDTO {
  id: string;
  scheduledEmailId: string;
  eventType: string;
  message: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ScheduledEmailDTO {
  id: string;
  campaignId: string;
  userId: string;
  senderId: string;
  senderEmail: string;
  senderName: string;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduledAt: string;
  originalScheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  attempts: number;
  maxAttempts: number;
  messageId: string | null;
  etherealPreviewUrl: string | null;
  errorMessage: string | null;
  idempotencyKey: string;
  bullmqJobId: string | null;
  events?: EmailEventDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface SlackIntegrationDTO {
  connected: boolean;
  teamId: string | null;
  teamName: string | null;
  channelId: string | null;
  channelName: string | null;
  connectedAt: string | null;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  source?: 'elasticsearch' | 'database';
}

export interface ParsedRecipient {
  email: string;
  name?: string;
}

export interface CsvParseResult {
  validRecipients: ParsedRecipient[];
  invalidEntries: Array<{ raw: string; reason: string; line: number }>;
  duplicateCount: number;
  totalProcessed: number;
}
