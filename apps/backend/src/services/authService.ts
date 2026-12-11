import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { signAuthToken } from '../middleware/auth.js';
import { signOAuthState, verifyOAuthState } from '../utils/crypto.js';
import { BadRequestError, UnauthorizedError } from '../utils/errors.js';

const oauth2Client = new OAuth2Client(
  env.GOOGLE_CLIENT_ID,
  env.GOOGLE_CLIENT_SECRET,
  env.GOOGLE_REDIRECT_URI,
);

export function getGoogleAuthUrl(): string {
  const state = signOAuthState({ provider: 'google' });
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    prompt: 'select_account',
    state,
  });
}

export async function handleGoogleCallback(code: string, state: string) {
  try {
    verifyOAuthState<{ provider: string }>(state);
  } catch (err) {
    throw new BadRequestError(err instanceof Error ? err.message : 'Invalid OAuth state');
  }

  const { tokens } = await oauth2Client.getToken(code);
  if (!tokens.id_token) {
    throw new UnauthorizedError('Google OAuth did not return an ID token');
  }

  const ticket = await oauth2Client.verifyIdToken({
    idToken: tokens.id_token,
    audience: env.GOOGLE_CLIENT_ID,
  });

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new UnauthorizedError('Unable to verify Google account profile');
  }

  const adminEmails = env.BULL_BOARD_ADMIN_EMAILS.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const role = adminEmails.includes(payload.email.toLowerCase()) ? 'ADMIN' : 'USER';

  const user = await prisma.user.upsert({
    where: { googleId: payload.sub },
    update: {
      email: payload.email.toLowerCase(),
      name: payload.name ?? payload.email.split('@')[0],
      avatarUrl: payload.picture ?? null,
    },
    create: {
      googleId: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name ?? payload.email.split('@')[0],
      avatarUrl: payload.picture ?? null,
      role,
    },
  });

  // Provision a default Ethereal sender for the user on first login if none exists
  const senderCount = await prisma.sender.count({ where: { userId: user.id } });
  if (senderCount === 0) {
    await prisma.sender.create({
      data: {
        userId: user.id,
        name: `${user.name} (Ethereal)`,
        email: env.ETHEREAL_SMTP_USER || user.email,
        smtpHost: env.ETHEREAL_SMTP_HOST,
        smtpPort: env.ETHEREAL_SMTP_PORT,
        smtpUser: env.ETHEREAL_SMTP_USER || null,
        hourlyLimit: env.DEFAULT_HOURLY_SENDER_LIMIT,
        isDefault: true,
        isActive: true,
      },
    });
  }

  const token = signAuthToken({
    id: user.id,
    email: user.email,
    role: user.role,
  });

  return { user, token };
}
