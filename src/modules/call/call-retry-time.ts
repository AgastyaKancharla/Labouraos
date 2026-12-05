import { parseClock } from './call-window';

/**
 * When an unanswered call is tried again (Master Guide, "What happens when
 * things don't go to plan": the calling system logs it, a WhatsApp goes out
 * and a retry is scheduled).
 *
 * Owner decision (5 Dec 2026): there is no calling window any more (calls may
 * be placed at any time of day), so a retry is simply due a few hours later:
 * - missed in the morning (before 12:00 IST) → RETRY_AFTER_MINUTES later, but
 *   never before 12:00 the same day, so the second try is an afternoon or
 *   evening call — a no-pickup hit needs a morning AND an evening call on the
 *   same IST day (morning/evening is decided by the IST time of each call,
 *   before or after noon; see CallService and the nightly no-pickup job);
 * - missed at or after noon → RETRY_AFTER_MINUTES later (after a late-evening
 *   miss that is the next day).
 * The person's own best time to call is information for the agent only.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const NOON = 12 * 60;

/** How long after an unanswered call the retry is due. */
export const RETRY_AFTER_MINUTES = 3 * 60;

/** UTC instant of IST midnight of the IST day containing `at`. */
function istMidnightUtc(at: Date): number {
  return Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

export function nextRetryAt(missedAt: Date): Date {
  const later = missedAt.getTime() + RETRY_AFTER_MINUTES * MINUTE_MS;
  const midnight = istMidnightUtc(missedAt);
  const minuteOfDay = Math.floor((missedAt.getTime() - midnight) / MINUTE_MS);
  if (minuteOfDay < NOON) return new Date(Math.max(later, midnight + NOON * MINUTE_MS));
  return new Date(later);
}

/**
 * Follow-up calls are retried the next day: tomorrow (IST) at the start of the
 * office day (Settings shiftStart; 09:30 when it cannot be read). This is when
 * the item becomes due, not a calling window.
 */
export function nextDayRetryAt(missedAt: Date, officeDayStart: string): Date {
  const start = parseClock(officeDayStart) ?? 9 * 60 + 30;
  return new Date(istMidnightUtc(missedAt) + DAY_MS + start * MINUTE_MS);
}
