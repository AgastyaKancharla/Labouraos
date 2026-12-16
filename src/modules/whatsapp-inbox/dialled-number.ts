import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { getCallRoutingKey } from '../staff/call-routing-key';

/**
 * The other person's number on a call that has no record (16 Dec 2026, call log): AES-256-GCM under its own key, derived (HKDF)
 * from the existing server secret with a purpose label (the same pattern as the HR profile's personal data), so a value sealed
 * here can never be opened as a calling phone and no new secret is needed. The browser never receives it; only the server
 * opens it, to place "Call again" for the staff member who owns the call.
 */
function key(): Buffer {
  return Buffer.from(hkdfSync('sha256', getCallRoutingKey(), Buffer.alloc(0), 'laboura-call-log-dialled-number-v1', 32));
}

export function encryptDialledNumber(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptDialledNumber(stored: string): string {
  const [ivPart, tagPart, dataPart] = stored.split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('Stored number is not sealed');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
}
