import { parseClock } from '../call/call-window';

/** A booked in-person interview (at the shop, or at the Laboura office) lasts this long. */
export const BOOKED_SLOT_MINUTES = 60;

/**
 * Phone interviews (a 3-way call with the owner and the candidate at a set time) stay between
 * 9 AM and 9 PM IST. Owner decision, 5 Dec 2026: the calling window for staff calls is gone,
 * but a booked phone interview is an appointment for two members of the public, so it keeps
 * these hours as its own rule (no longer read from the old calling-hours settings).
 */
export const PHONE_INTERVIEW_START = '09:00';
export const PHONE_INTERVIEW_END = '21:00';

/** Booked types the candidate goes to in person. Phone interviews keep their own hours (above). */
export const IN_PERSON_TYPES = ['at_shop', 'laboura_office'] as const;

export function isInPersonType(type: string): boolean {
  return (IN_PERSON_TYPES as readonly string[]).includes(type);
}

const clockText = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/**
 * 4 Dec (live test): Laboura Field offered in-person interview times up to 9 PM (the calling
 * hours). Interviews are walk-in, 10:30 AM–6:00 PM by default (Master Guide §6,
 * `PricingPolicy.walkInStart` / `walkInEnd`), and the owner's result is due by 8 PM the same
 * day, so an in-person interview at a set time lies inside that window: it starts no earlier
 * than `walkInStart` and its hour ends by `walkInEnd` (as phone interviews fit inside
 * PHONE_INTERVIEW_START–END). Returns the first and the last start time ("HH:mm"), or null when the
 * policy's times are unusable.
 */
export function inPersonStartWindow(policy: { walkInStart: string; walkInEnd: string }): { from: string; to: string } | null {
  const start = parseClock(policy.walkInStart);
  const end = parseClock(policy.walkInEnd);
  if (start === null || end === null || end - BOOKED_SLOT_MINUTES < start) return null;
  return { from: clockText(start), to: clockText(end - BOOKED_SLOT_MINUTES) };
}

/** Whether an in-person interview may start at `time` ("HH:mm", India time). */
export function insideInPersonWindow(time: string, policy: { walkInStart: string; walkInEnd: string }): boolean {
  const window = inPersonStartWindow(policy);
  const minute = parseClock(time);
  if (!window || minute === null) return false;
  return minute >= (parseClock(window.from) as number) && minute <= (parseClock(window.to) as number);
}
