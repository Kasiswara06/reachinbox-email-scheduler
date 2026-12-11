import type { Request, Response } from 'express';
import {
  parseRecipientContent,
  type EmailQueryInput,
  type ScheduleEmailsInput,
  type UpdateCampaignStatusInput,
} from '@reachinbox/shared';
import { prisma } from '../config/prisma.js';
import {
  getEmailDetails,
  listCampaigns,
  listEmails,
  scheduleEmailsCampaign,
  updateCampaignStatus,
} from '../services/emailService.js';
import { BadRequestError } from '../utils/errors.js';

export async function uploadAndParseRecipients(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    throw new BadRequestError('Please upload a .csv or .txt file');
  }

  const fileName = req.file.originalname.toLowerCase();
  if (!fileName.endsWith('.csv') && !fileName.endsWith('.txt')) {
    throw new BadRequestError('Only .csv and .txt files are supported');
  }

  const content = req.file.buffer.toString('utf8');
  if (!content.trim()) {
    throw new BadRequestError('Uploaded file is empty');
  }

  try {
    const parsed = parseRecipientContent(content);
    res.json(parsed);
  } catch (err) {
    throw new BadRequestError(err instanceof Error ? err.message : 'Failed to parse recipient file');
  }
}

export async function scheduleEmails(req: Request, res: Response): Promise<void> {
  const input = req.body as ScheduleEmailsInput;
  const result = await scheduleEmailsCampaign(req.user!.id, input);
  res.status(result.deduplicated ? 200 : 201).json(result);
}

export async function getEmails(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as EmailQueryInput;
  const result = await listEmails(req.user!.id, query);
  res.json(result);
}

export async function getEmailStats(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const grouped = await prisma.scheduledEmail.groupBy({
    by: ['status'],
    where: { userId },
    _count: { _all: true },
  });

  const counts: Record<string, number> = {};
  for (const row of grouped) {
    counts[row.status] = row._count._all;
  }

  res.json({
    scheduled:
      (counts.PENDING ?? 0) +
      (counts.QUEUED ?? 0) +
      (counts.PROCESSING ?? 0) +
      (counts.RESCHEDULED ?? 0),
    rescheduled: counts.RESCHEDULED ?? 0,
    sent: counts.SENT ?? 0,
    failed: counts.FAILED ?? 0,
    cancelled: counts.CANCELLED ?? 0,
  });
}

export async function getEmailById(req: Request, res: Response): Promise<void> {
  const email = await getEmailDetails(req.user!.id, String(req.params.id));
  res.json({ email });
}

export async function getCampaigns(req: Request, res: Response): Promise<void> {
  const campaigns = await listCampaigns(req.user!.id);
  res.json({ campaigns });
}

export async function patchCampaignStatus(req: Request, res: Response): Promise<void> {
  const body = req.body as UpdateCampaignStatusInput;
  const campaign = await updateCampaignStatus(req.user!.id, String(req.params.id), body.status);
  res.json({ campaign });
}
