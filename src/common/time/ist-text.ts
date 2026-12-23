import { clock12 } from './clock12';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun 29 Nov, 12:30 PM" in IST (1 Dec browser test: the system-problem bell showed "2026-11-29T07:00:12.557Z"). */
export function istDateTimeLabel(date: Date): string {
  const d = new Date(date.getTime() + 330 * 60_000);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${clock12(d.getUTCHours(), d.getUTCMinutes())}`;
}

/** A UTC timestamp written into text ("2026-12-04T18:33:29.150Z", "2026-12-04T18:33Z"). */
const ISO_UTC_IN_TEXT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?Z\b/g;

/**
 * Text people read with every UTC timestamp in it written as IST
 * ("Signed in at 2026-12-04T18:33:29.150Z" → "Signed in at Sat 5 Dec, 12:03 AM").
 * Bells saved before their text was fixed (F3) still carry the raw form, so
 * every bell is passed through this when it is shown (Team Lead browser test
 * F3, 5 Dec).
 */
export function istTimesInText(text: string): string;
export function istTimesInText(text: string | null): string | null;
export function istTimesInText(text: string | null): string | null {
  if (!text) return text;
  return text.replace(ISO_UTC_IN_TEXT, (iso) => {
    const at = new Date(iso);
    return Number.isNaN(at.getTime()) ? iso : istDateTimeLabel(at);
  });
}
