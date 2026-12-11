import type { CreateSenderInput, SenderDTO } from '@reachinbox/shared';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { encryptSecret } from '../utils/crypto.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';

function mapSender(sender: {
  id: string;
  name: string;
  email: string;
  smtpHost: string;
  smtpPort: number;
  hourlyLimit: number;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
}): SenderDTO {
  return {
    id: sender.id,
    name: sender.name,
    email: sender.email,
    smtpHost: sender.smtpHost,
    smtpPort: sender.smtpPort,
    hourlyLimit: sender.hourlyLimit,
    isDefault: sender.isDefault,
    isActive: sender.isActive,
    createdAt: sender.createdAt.toISOString(),
  };
}

export async function listUserSenders(userId: string): Promise<SenderDTO[]> {
  const senders = await prisma.sender.findMany({
    where: { userId, isActive: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return senders.map(mapSender);
}

export async function createSender(userId: string, input: CreateSenderInput): Promise<SenderDTO> {
  const existing = await prisma.sender.findUnique({
    where: { userId_email: { userId, email: input.email.toLowerCase() } },
  });
  if (existing) {
    throw new BadRequestError(`Sender with email ${input.email} already exists`);
  }

  const created = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.sender.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }

    return tx.sender.create({
      data: {
        userId,
        name: input.name,
        email: input.email.toLowerCase(),
        smtpHost: input.smtpHost ?? env.ETHEREAL_SMTP_HOST,
        smtpPort: input.smtpPort ?? env.ETHEREAL_SMTP_PORT,
        smtpUser: input.smtpUser ?? null,
        smtpPassEncrypted: input.smtpPass ? encryptSecret(input.smtpPass) : null,
        hourlyLimit: input.hourlyLimit ?? env.DEFAULT_HOURLY_SENDER_LIMIT,
        isDefault: input.isDefault ?? false,
        isActive: true,
      },
    });
  });

  return mapSender(created);
}

export async function deleteSender(userId: string, senderId: string): Promise<void> {
  const sender = await prisma.sender.findFirst({
    where: { id: senderId, userId },
  });
  if (!sender) {
    throw new NotFoundError('Sender not found');
  }
  await prisma.sender.update({
    where: { id: senderId },
    data: { isActive: false, isDefault: false },
  });
}
