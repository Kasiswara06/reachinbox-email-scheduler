import crypto from 'node:crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';

function deriveKey(): Buffer {
  // Always derive a fixed 32-byte key from ENCRYPTION_KEY via SHA-256
  return crypto.createHash('sha256').update(env.ENCRYPTION_KEY).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function signOAuthState(payload: Record<string, unknown>): string {
  const data = Buffer.from(JSON.stringify({ ...payload, nonce: crypto.randomBytes(16).toString('hex'), iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', env.JWT_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyOAuthState<T extends Record<string, unknown>>(state: string, maxAgeMs = 10 * 60 * 1000): T {
  const [data, sig] = state.split('.');
  if (!data || !sig) {
    throw new Error('Invalid OAuth state format');
  }
  const expectedSig = crypto.createHmac('sha256', env.JWT_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid OAuth state signature');
  }
  const decoded = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T & { iat: number };
  if (!decoded.iat || Date.now() - decoded.iat > maxAgeMs) {
    throw new Error('OAuth state expired');
  }
  return decoded;
}
