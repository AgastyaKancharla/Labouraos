/**
 * The 12-hour clock for everything a person reads (owner's rule, 23 Dec 2026: no 24-hour times anywhere,
 * always AM/PM, always India time). Stored and API values stay "HH:MM" 24-hour strings; only the text
 * a person reads goes through these helpers.
 *
 * "2:02 PM", "12:05 AM", "12:00 PM": no leading zero on the hour, a normal space, upper-case AM/PM.
 */
const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** An hour (0-23) and minute (0-59) as "2:02 PM". */
export function clock12(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The IST wall clock of an instant: "2:02 PM". */
export function formatClock12IST(date: Date): string {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return clock12(d.getUTCHours(), d.getUTCMinutes());
}

/** The IST day and time of an instant: "4 Dec 2026, 2:02 PM". */
export function formatDateTime12IST(date: Date): string {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${clock12(d.getUTCHours(), d.getUTCMinutes())}`;
}

/** The IST day and time without the year: "4 Dec, 2:02 PM". */
export function formatDayTime12IST(date: Date): string {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${clock12(d.getUTCHours(), d.getUTCMinutes())}`;
}

/** A stored "HH:MM" (also "H:MM" or "HH:MM:SS") as people read it: "14:30" → "2:30 PM". Anything that is not a clock comes back unchanged. */
export function to12h(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return hhmm;
  return clock12(h, min);
}
