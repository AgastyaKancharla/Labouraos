import { getCalendarPartsInTimezone, localCalendarToUtc } from '../../common/time/period-boundary';

/**
 * Owner decision, 12 Dec 2026: there is no "result by 8 PM the same day" rule any more. The result can
 * come from the owner in the Laboura app, from the owner when we call, or from the matchmaker calling
 * the owner. Nothing is shown to the owner; staff chase the result from the next morning, when they
 * are logged in (about 9:30 to 10:00), so `Interview.resultDueAt` now means "chase from".
 *
 * ONE place for the time, shared by every booking site (offer, change of time, field in-shop) and
 * reusable by the matchmaker's call list. Not a business rule that can be set in Settings.
 */
export const RESULT_CHASE_FROM_HOUR = 10;
export const RESULT_CHASE_FROM_MINUTE = 30;
export const RESULT_CHASE_TIMEZONE = 'Asia/Kolkata';

/** The next morning (IST) after the interview's slot ends, at 10:30 IST, as a UTC instant. */
export function resultChaseFrom(slotEndsAt: Date): Date {
  const day = getCalendarPartsInTimezone(slotEndsAt, RESULT_CHASE_TIMEZONE);
  // Date.UTC rolls the day over a month or year end; read the parts back from it.
  const next = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  return localCalendarToUtc(
    next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(),
    RESULT_CHASE_FROM_HOUR, RESULT_CHASE_FROM_MINUTE, 0, 0, RESULT_CHASE_TIMEZONE,
  );
}
