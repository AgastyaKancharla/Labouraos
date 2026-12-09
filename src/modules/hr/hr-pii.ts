import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { getCallRoutingKey } from '../staff/call-routing-key';

/**
 * Field encryption for the HR profile (PAN, address, emergency contact). AES-256-GCM, the same format as the
 * call-routing phone, but under its own key: derived (HKDF) from the existing server secret with a purpose
 * label, so a value encrypted here can never be opened as a phone and no new secret has to be created.
 * The stored text is not the value; the last 4 characters are kept separately for display.
 */
function key(): Buffer {
  return Buffer.from(hkdfSync('sha256', getCallRoutingKey(), Buffer.alloc(0), 'laboura-hr-staff-profile-v1', 32));
}

export function encryptHrValue(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptHrValue(stored: string): string {
  const [ivPart, tagPart, dataPart] = stored.split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('Stored HR value is not encrypted');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
}

export function last4(value: string): string {
  return value.replace(/\s+/g, '').slice(-4);
}
