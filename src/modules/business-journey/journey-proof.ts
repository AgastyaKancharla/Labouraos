import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';

/**
 * One-link business onboarding (16 Dec 2026): the owner proves his number once on his agreement link
 * (the code that signs, or a code asked for later). That proof is kept for this session as a short
 * signed token bound to the link, so the vacancy step does not ask for another code. It opens nothing
 * on its own: it is sent with the link's own token and is refused for any other link.
 */
export const JOURNEY_PROOF_HEADER = 'x-journey-proof';
/** Two hours. */
export const JOURNEY_PROOF_VALID_DAYS = 2 / 24;
const CONTEXT = 'laboura:business-journey-proof:v1';

function key(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

export function issueJourneyProof(linkId: string, now: Date = new Date()): string {
  return signExpiringToken(key(), `journey:${linkId}`, JOURNEY_PROOF_VALID_DAYS, now);
}

export function isValidJourneyProof(linkId: string, token: unknown, now: Date = new Date()): boolean {
  return verifyExpiringToken(key(), `journey:${linkId}`, token, now);
}
