/**
 * Dates. The API stores and returns UTC (AGENTS.md §2 rule 5); everything a
 * person sees is in IST (Asia/Kolkata, UTC+05:30, no daylight saving).
 * Always format through these helpers — never `toLocaleString()` without a
 * time zone, which would show the viewer's machine time.
 */
export const IST_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60 * 1000;

type DateInput = Date | string | number;

function toDate(value: DateInput): Date {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Not a date: ${String(value)}`);
  return d;
}

function parts(value: DateInput) {
  const d = toDate(value);
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-11
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(), // 0 = Sunday
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number) => String(n).padStart(2, '0');

/** "30 Oct 2026" */
export function formatDateIST(value: DateInput): string {
  const p = parts(value);
  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
}

/** "30 Oct" */
export function formatDayMonthIST(value: DateInput): string {
  const p = parts(value);
  return `${p.day} ${MONTHS[p.month]}`;
}

/**
 * A week as people read it: "21–27 Dec", or "29 Dec – 4 Jan" when it crosses a month. `startKey` is the Monday
 * (yyyy-mm-dd); `endKey` the Sunday (left out: six days after the Monday). Weeks run Monday to Sunday.
 */
export function weekRangeLabel(startKey: string, endKey?: string): string {
  const last = endKey ?? addDaysToKey(startKey, 6);
  const a = parts(istStartOfDay(startKey));
  const b = parts(istStartOfDay(last));
  if (a.year === b.year && a.month === b.month) return `${a.day}–${b.day} ${MONTHS[a.month]}`;
  return `${a.day}\u00a0${MONTHS[a.month]} – ${b.day}\u00a0${MONTHS[b.month]}`;
}

/** The 12-hour clock for an hour (0-23) and minute: "2:02 PM", "12:05 AM", "12:00 PM". No leading zero on the hour. */
export function clock12(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Minutes since midnight IST (0-1439), for comparing a moment with a stored "HH:MM" without printing any clock. */
export function istMinutesOfDay(value: DateInput): number {
  const p = parts(value);
  return p.hour * 60 + p.minute;
}

/** "2:02 PM" (12-hour clock, IST — the owner's rule of 23 Dec 2026: no 24-hour times anywhere) */
export function formatTimeIST(value: DateInput): string {
  const p = parts(value);
  return clock12(p.hour, p.minute);
}

/** A stored "HH:MM" (24-hour) string as people read it: "14:30" → "2:30 PM". Anything else comes back unchanged. */
export function hhmmTo12h(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return hhmm;
  return clock12(h, min);
}

/**
 * Free text that holds 24-hour clock times, shown the 12-hour way: "09:00–18:00" → "9:00 AM – 6:00 PM",
 * "Morning 07:00-15:00" → "Morning 7:00 AM – 3:00 PM". Times already followed by AM/PM, and text with no
 * "hh:mm" in it ("9 to 6", "Flexible"), come back unchanged.
 */
export function hoursTextTo12h(text: string | null | undefined): string {
  if (!text) return '';
  const converted = text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[AaPp][Mm])/g, (_m, h: string, mm: string) => clock12(Number(h), Number(mm)));
  return converted === text ? text : converted.replace(/(\b(?:AM|PM))\s*[–-]\s*(?=\d)/g, '$1 – ');
}

/** "30 Oct 2:02 PM" */
export function formatDateTimeIST(value: DateInput): string {
  return `${formatDayMonthIST(value)} ${formatTimeIST(value)}`;
}

/** "Thursday, 30 Oct 2026" */
export function formatLongDateIST(value: DateInput): string {
  const p = parts(value);
  return `${WEEKDAYS[p.weekday]}, ${p.day} ${MONTHS[p.month]} ${p.year}`;
}

/** "October" — the month label used in "Money · October". */
export function formatMonthIST(value: DateInput): string {
  return MONTHS_LONG[parts(value).month];
}

/** The IST calendar day as yyyy-mm-dd (the value of an <input type="date">). */
export function istDateKey(value: DateInput): string {
  const p = parts(value);
  return `${p.year}-${pad(p.month + 1)}-${pad(p.day)}`;
}

/** The UTC instant of 00:00 IST on the given yyyy-mm-dd day. */
export function istStartOfDay(dateKey: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) throw new RangeError(`Expected yyyy-mm-dd, got ${dateKey}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - IST_OFFSET_MS);
}

/** The last millisecond of the given IST day, as a UTC instant. */
export function istEndOfDay(dateKey: string): Date {
  return new Date(istStartOfDay(dateKey).getTime() + 24 * 60 * 60 * 1000 - 1);
}

/** Adds whole days to a yyyy-mm-dd key. */
export function addDaysToKey(dateKey: string, days: number): string {
  const start = istStartOfDay(dateKey);
  return istDateKey(new Date(start.getTime() + days * 24 * 60 * 60 * 1000));
}

/**
 * An `<input type="datetime-local">` value ("2026-12-14T18:00", the wall clock the person typed) read as IST and
 * turned into the UTC instant the API stores ("2026-12-14T12:30:00.000Z"). The browser's own time zone is never used.
 * Anything that is not yyyy-mm-ddThh:mm (or with seconds) gives '' so the server asks for the time.
 */
export function istLocalInputToIso(local: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(local.trim());
  if (!m) return '';
  const hour = Number(m[2]);
  const minute = Number(m[3]);
  if (hour > 23 || minute > 59) return '';
  let start: Date;
  try {
    start = istStartOfDay(m[1]);
  } catch {
    return '';
  }
  if (Number.isNaN(start.getTime()) || istDateKey(start) !== m[1]) return '';
  return new Date(start.getTime() + (hour * 60 + minute) * 60 * 1000).toISOString();
}

/** "morning" before 12:00 IST, "afternoon" before 17:00, then "evening". */
export function istPartOfDay(value: DateInput): 'morning' | 'afternoon' | 'evening' {
  const h = parts(value).hour;
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}

/** Age in whole years on the given day (for the 18+ date-of-birth rule). */
export function ageOn(dateOfBirthKey: string, todayKey: string): number {
  const [by, bm, bd] = dateOfBirthKey.split('-').map(Number);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age;
}

/** "1 day", "2.3 days" (CEO check 5 Dec 2026: no "1 days"). */
export function formatDays(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}
