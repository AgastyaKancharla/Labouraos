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
