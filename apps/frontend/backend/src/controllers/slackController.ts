import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import {
  disconnectSlack,
  getSlackAuthUrl,
  getSlackStatus,
  handleSlackCallback,
} from '../services/slackService.js';

export async function slackStatus(req: Request, res: Response): Promise<void> {
  const status = await getSlackStatus(req.user!.id);
  res.json(status);
}

export function slackConnect(req: Request, res: Response): void {
  const url = getSlackAuthUrl(req.user!.id);
  res.json({ url });
}

export async function slackCallback(req: Request, res: Response): Promise<void> {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

  if (oauthError) {
    res.redirect(`${env.FRONTEND_URL}?slack_error=${encodeURIComponent(oauthError)}`);
    return;
  }

  if (!code || !state) {
    res.redirect(`${env.FRONTEND_URL}?slack_error=missing_oauth_params`);
    return;
  }

  try {
    await handleSlackCallback(code, state);
    res.redirect(`${env.FRONTEND_URL}?slack=connected`);
  } catch (err) {
    const msg = err instanceof Error ? encodeURIComponent(err.message) : 'slack_oauth_failed';
    res.redirect(`${env.FRONTEND_URL}?slack_error=${msg}`);
  }
}

export async function slackDisconnect(req: Request, res: Response): Promise<void> {
  await disconnectSlack(req.user!.id);
  res.json({ success: true, connected: false });
}
