import type { Request, Response } from 'express';
import type { CreateSenderInput } from '@reachinbox/shared';
import { createSender, deleteSender, listUserSenders } from '../services/senderService.js';

export async function getSenders(req: Request, res: Response): Promise<void> {
  const senders = await listUserSenders(req.user!.id);
  res.json({ senders });
}

export async function postSender(req: Request, res: Response): Promise<void> {
  const sender = await createSender(req.user!.id, req.body as CreateSenderInput);
  res.status(201).json({ sender });
}

export async function removeSender(req: Request, res: Response): Promise<void> {
  await deleteSender(req.user!.id, String(req.params.id));
  res.json({ success: true });
}
