import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { publicLink } from '../../common/public-link';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';

/**
 * Item 30 (3 Dec 2026): the owner's "candidate coming for your interview" message used to carry a
 * direct photo link that died 5 minutes after sending. It now carries a Laboura address signed for
 * that interview, valid until the end of the interview day (IST). Each open makes a fresh
 * 5-minute photo link and goes there, so the photo itself still never sits behind a long-lived URL.
 */
const CONTEXT = 'laboura:candidate-photo:v1';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function key(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

/** The end of the interview's day in India (23:59:59 IST), as a UTC instant. */
export function endOfInterviewDayIst(slotStartsAt: Date): Date {
  const istMidnightAfter = Math.floor((slotStartsAt.getTime() + IST_OFFSET_MS) / DAY_MS + 1) * DAY_MS;
  return new Date(istMidnightAfter - IST_OFFSET_MS - 1000);
}

export function candidatePhotoToken(interviewId: string, slotStartsAt: Date, now: Date = new Date()): string {
  const validMs = Math.max(endOfInterviewDayIst(slotStartsAt).getTime() - now.getTime(), 60 * 1000);
  return signExpiringToken(key(), interviewId, validMs / DAY_MS, now);
}

export function isValidCandidatePhotoToken(interviewId: string, token: unknown, now: Date = new Date()): boolean {
  return verifyExpiringToken(key(), interviewId, token, now);
}

export function candidatePhotoLink(interviewId: string, slotStartsAt: Date, now: Date = new Date()): string {
  return publicLink(`/interviews/${encodeURIComponent(interviewId)}/candidate-photo?token=${encodeURIComponent(candidatePhotoToken(interviewId, slotStartsAt, now))}`);
}
