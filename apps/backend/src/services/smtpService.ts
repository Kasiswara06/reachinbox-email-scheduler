import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { decryptSecret } from '../utils/crypto.js';

export interface SenderSmtpConfig {
  name: string;
  email: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string | null;
  smtpPassEncrypted: string | null;
}

export interface SendMailInput {
  sender: SenderSmtpConfig;
  toEmail: string;
  toName?: string | null;
  subject: string;
  body: string;
}

export interface SendMailResult {
  messageId: string;
  etherealPreviewUrl: string | null;
}

const transporterCache = new Map<string, Transporter>();

function getTransporter(sender: SenderSmtpConfig): Transporter {
  const user = sender.smtpUser || env.ETHEREAL_SMTP_USER;
  const pass = sender.smtpPassEncrypted
    ? decryptSecret(sender.smtpPassEncrypted)
    : env.ETHEREAL_SMTP_PASS;
  const host = sender.smtpHost || env.ETHEREAL_SMTP_HOST;
  const port = sender.smtpPort || env.ETHEREAL_SMTP_PORT;

  if (!user || !pass) {
    throw new Error(
      'SMTP credentials are not configured. Set ETHEREAL_SMTP_USER and ETHEREAL_SMTP_PASS or configure sender SMTP credentials.',
    );
  }

  const cacheKey = `${host}:${port}:${user}`;
  const cached = transporterCache.get(cacheKey);
  if (cached) return cached;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
  });

  transporterCache.set(cacheKey, transporter);
  return transporter;
}

export async function sendViaEtherealSmtp(input: SendMailInput): Promise<SendMailResult> {
  const transporter = getTransporter(input.sender);

  const toAddress = input.toName
    ? `"${input.toName.replace(/"/g, '')}" <${input.toEmail}>`
    : input.toEmail;

  const fromAddress = `"${input.sender.name.replace(/"/g, '')}" <${input.sender.email}>`;

  const isHtml = /<[a-z][\s\S]*>/i.test(input.body);

  const info = await transporter.sendMail({
    from: fromAddress,
    to: toAddress,
    subject: input.subject,
    ...(isHtml
      ? { html: input.body, text: input.body.replace(/<[^>]+>/g, ' ').trim() }
      : { text: input.body }),
  });

  const previewUrl = nodemailer.getTestMessageUrl(info);

  return {
    messageId: info.messageId,
    etherealPreviewUrl: typeof previewUrl === 'string' ? previewUrl : null,
  };
}
