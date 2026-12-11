import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { clearAuthCookie, setAuthCookie } from '../middleware/auth.js';
import { getGoogleAuthUrl, handleGoogleCallback } from '../services/authService.js';

export function redirectToGoogle(_req: Request, res: Response): void {
  const url = getGoogleAuthUrl();
  res.redirect(url);
}

export async function googleCallback(req: Request, res: Response): Promise<void> {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !state) {
    res.redirect(`${env.FRONTEND_URL}?auth_error=missing_oauth_params`);
    return;
  }

  try {
    const { token } = await handleGoogleCallback(code, state);
    setAuthCookie(res, token);
    res.redirect(`${env.FRONTEND_URL}?auth=success`);
  } catch (err) {
    const msg = err instanceof Error ? encodeURIComponent(err.message) : 'oauth_failed';
    res.redirect(`${env.FRONTEND_URL}?auth_error=${msg}`);
  }
}

export function getCurrentUser(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
    return;
  }

  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.name,
      avatarUrl: req.user.avatarUrl,
      role: req.user.role,
      createdAt: req.user.createdAt.toISOString(),
    },
    defaults: {
      minDelayBetweenEmailsMs: env.MIN_DELAY_BETWEEN_EMAILS_MS,
      defaultHourlySenderLimit: env.DEFAULT_HOURLY_SENDER_LIMIT,
      workerConcurrency: env.WORKER_CONCURRENCY,
    },
  });
}

export function logout(_req: Request, res: Response): void {
  clearAuthCookie(res);
  res.json({ success: true });
}
