import * as ist from '@/lib/format';
import { rupees } from '@/lib/money';
import { t } from './index';

/** Dates and times in India time, 12-hour clock, with the names of days and months in the app's language. */
type When = Date | string | number;
const named = (text: string) => text.replace(/\b[A-Z][a-z]{2}\b/g, (word) => t(word));

/** "Mon 4 Jan" */
export const day = (at: When): string => named(ist.formatDayIst(at));
/** "4:00 PM" */
export const time = (at: When): string => ist.formatTimeIst(at);
/** "Mon 4 Jan, 4:00 PM" */
export const dayTime = (at: When): string => `${day(at)}, ${time(at)}`;
/** "09:30" → "9:30 AM" */
export const clock = (hhmm: string): string => ist.formatShiftTime(hhmm);
/** The small leaf of a calendar: { mon: 'Jan', date: '4', week: 'Mon' } */
export function leaf(at: When): { mon: string; date: string; week: string } {
  const [week = '', date = '', mon = ''] = ist.formatDayIst(at).split(' ');
  return { week: t(week), date, mon: t(mon) };
}
/** ₹15,000 from 1500000 paise (whole rupees; the server's amounts are paise). */
export const money = (paise: number): string => rupees(paise);
