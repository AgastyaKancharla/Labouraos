/**
 * The joining date as the job seeker reads it in `joining_confirmed` (owner decision, 5 Dec 2026):
 * the message is sent when the fee is paid (payment confirms the joining date, AGENTS.md §6), so
 * it must read as a future date — "Tue 8 Dec 2026, 9:00 AM" — never "joined". The approved
 * template already says "your joining at {{businessName}} is confirmed for {{joiningDate}}"; this
 * fills {{joiningDate}} with the weekday, the date and, when the vacancy has a business shift, the
 * shift's start time (IST).
 */
const TZ = 'Asia/Kolkata';

/** "09:00" → "9:00 AM", "18:30" → "6:30 PM"; anything else → null. */
export function shiftStartText(time: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((time ?? '').trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${m[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "Tue 8 Dec 2026" (IST), plus ", 9:00 AM" when the shift start is known. */
export function joiningDateText(joiningDate: Date, shiftStartTime?: string | null): string {
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(joiningDate);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  const day = `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`.replace(/\s+/g, ' ').trim();
  const time = shiftStartText(shiftStartTime);
  return time ? `${day}, ${time}` : day;
}

/**
 * True when the joining day is already over (IST calendar day before `now`). `joining_confirmed`
 * says "confirmed for {{joiningDate}}", so it is never sent with such a date (owner decision,
 * 5 Dec 2026): the agent calls the job seeker and agrees a new one instead. Today still counts as
 * a future joining.
 */
export function joiningDatePassed(joiningDate: Date, now: Date): boolean {
  const key = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return key(joiningDate) < key(now);
}
