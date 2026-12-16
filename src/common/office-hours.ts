/**
 * Laboura's office hours (owner decision, 16 Dec 2026): Monday to Saturday,
 * 09:00 to 19:00 India time; Sunday closed. Used by the WhatsApp details bot
 * and the missed-call WhatsApp message to say "we will call you shortly" or
 * "we are closed now".
 *
 * This is NOT the agents' shift (PricingPolicy.shiftStart / shiftEnd, per-agent
 * shifts in attendance/staff-shift.ts): a shift is when an agent works, office
 * hours are when the company answers customers. They are kept apart on purpose.
 *
 * India has no daylight saving time, so IST is a fixed UTC+05:30 and the
 * arithmetic below is exact. Every function takes the time as an argument
 * (callers pass their injected clock); nothing here reads the system clock.
 */
export const OFFICE_OPEN_MINUTE = 9 * 60;
export const OFFICE_CLOSE_MINUTE = 19 * 60;
/** Day of week (0 = Sunday ... 6 = Saturday) the office is closed all day. */
export const OFFICE_CLOSED_DAYS: readonly number[] = [0];

/** The sentence customers read for the hours. */
export const OFFICE_HOURS_TEXT = 'Mon–Sat, 9 AM–7 PM';

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The IST wall clock of an instant: day of week and minutes since midnight. */
function istParts(at: Date): { dow: number; minute: number; dayStartMs: number } {
  const shifted = at.getTime() + IST_OFFSET_MS;
  const dayStartShifted = Math.floor(shifted / DAY_MS) * DAY_MS;
  return {
    dow: new Date(dayStartShifted).getUTCDay(),
    minute: Math.floor((shifted - dayStartShifted) / 60_000),
    dayStartMs: dayStartShifted - IST_OFFSET_MS,
  };
}

/** True from 09:00:00 up to (not including) 19:00:00 IST, Monday to Saturday. */
export function isOfficeOpen(at: Date): boolean {
  const { dow, minute } = istParts(at);
  if (OFFICE_CLOSED_DAYS.includes(dow)) return false;
  return minute >= OFFICE_OPEN_MINUTE && minute < OFFICE_CLOSE_MINUTE;
}

/** The next moment the office opens: now when it is open already, else 09:00 IST of the next open day. */
export function nextOfficeOpenAt(at: Date): Date {
  if (isOfficeOpen(at)) return new Date(at.getTime());
  const { dow, minute, dayStartMs } = istParts(at);
  // Before opening on an open day: today at 09:00. Otherwise look at the following days.
  if (!OFFICE_CLOSED_DAYS.includes(dow) && minute < OFFICE_OPEN_MINUTE) {
    return new Date(dayStartMs + OFFICE_OPEN_MINUTE * 60_000);
  }
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    if (!OFFICE_CLOSED_DAYS.includes((dow + ahead) % 7)) {
      return new Date(dayStartMs + ahead * DAY_MS + OFFICE_OPEN_MINUTE * 60_000);
    }
  }
  /* istanbul ignore next: at least one day of the week is open */
  return new Date(at.getTime());
}
