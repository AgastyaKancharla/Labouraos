import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';

const DAY_MS = 24 * 3600 * 1000;

/** The Monday (IST day key) of the week a day key is in. Weeks run Monday to Sunday, IST. */
export function weekStartKey(dayKey: string): string {
  const weekday = (new Date(`${dayKey}T00:00:00.000Z`).getUTCDay() + 6) % 7; // Monday = 0
  return istDayKey(new Date(istStartOfDay(dayKey).getTime() - weekday * DAY_MS));
}

/** The first day (IST day key) of the month a day key is in. */
export function monthStartKey(dayKey: string): string {
  return `${dayKey.slice(0, 8)}01`;
}

/** The day key `days` days after (or before, when negative) a day key. */
export function addDays(dayKey: string, days: number): string {
  return istDayKey(new Date(istStartOfDay(dayKey).getTime() + days * DAY_MS));
}

/** The first day of the next month, for the end of a month. */
export function nextMonthKey(dayKey: string): string {
  const [y, m] = dayKey.slice(0, 7).split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return `${next}-01`;
}
