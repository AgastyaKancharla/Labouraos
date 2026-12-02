import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { publicLink } from '../../common/public-link';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';

/**
 * Item 12 (3 Dec 2026): "Download your signed copy" for job seekers, partners and businesses. The
 * link names one acceptance (the exact text they agreed to) and is signed with its own expiry, so an
 * acceptance id alone opens nothing. The app and the pages make a fresh link each time they show it.
 */
export const LEGAL_COPY_LINK_VALID_DAYS = 7;
const CONTEXT = 'laboura:legal-copy:v1';

function key(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

export function legalCopyToken(acceptanceId: string, now: Date = new Date()): string {
  return signExpiringToken(key(), acceptanceId, LEGAL_COPY_LINK_VALID_DAYS, now);
}

export function isValidLegalCopyToken(acceptanceId: string, token: unknown, now: Date = new Date()): boolean {
  return verifyExpiringToken(key(), acceptanceId, token, now);
}

export function legalCopyLink(acceptanceId: string, now: Date = new Date()): string {
  return publicLink(`/legal/copy/${encodeURIComponent(acceptanceId)}?token=${encodeURIComponent(legalCopyToken(acceptanceId, now))}`);
}
