import { isApiError } from '../../../lib/api/errors';
import { addDaysToKey, formatDateIST, formatDateTimeIST, formatDayMonthIST, formatTimeIST, IST_TIME_ZONE, istDateKey } from '../../../lib/format/date';

/** The number as shown in the inbox: whole for staff allowed it (owner, 17 Dec 2026), else the last 4 the server sent. */
export const last4 = (phone: string) => (phone.replace(/\D/g, '').length >= 10 ? phone : `···${phone.replace(/\D/g, '').slice(-4)}`);

export const isSeniorRole = (role: string | undefined) => role === 'ceo' || role === 'manager' || role === 'team_lead';

/** A registered person is called through their record (consent and calling window checks on the server). */
export function recordToCall(e: unknown): { subjectType: 'job_seeker' | 'business' | 'referral'; subjectId: string } | null {
  if (!isApiError(e)) return null;
  const d = e.details as { code?: string; subjectType?: string; subjectId?: string } | undefined;
  if (d?.code !== 'USE_RECORD_CALL' || !d.subjectId) return null;
  if (d.subjectType !== 'job_seeker' && d.subjectType !== 'business' && d.subjectType !== 'referral') return null;
  return { subjectType: d.subjectType, subjectId: d.subjectId };
}

/** C2-25: today's messages show the time; older ones the date too ("1 Dec 12:15 AM"). */
export function chatTime(at: string, now: Date): string {
  return istDateKey(at) === istDateKey(now) ? formatTimeIST(at) : formatDateTimeIST(at);
}

/** C2-25: how long the person has waited, from their last unanswered message ("12 min", "3 h 5 min", "4 days"). */
export function waitedText(since: string | null, now: Date): string | null {
  if (!since) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** The time on a list row: today "2:05 PM", yesterday "Yesterday", this week the weekday, else "12 Dec". */
export function listTime(at: string, now: Date, yesterdayLabel: string): string {
  const key = istDateKey(at);
  const today = istDateKey(now);
  if (key === today) return formatTimeIST(at);
  if (key === addDaysToKey(today, -1)) return yesterdayLabel;
  for (let back = 2; back <= 6; back += 1) {
    if (key === addDaysToKey(today, -back)) return new Date(at).toLocaleDateString('en-US', { weekday: 'long', timeZone: IST_TIME_ZONE });
  }
  return formatDayMonthIST(at);
}

/** A day separator in the chat: "Today", "Yesterday" or "12 Dec 2026". */
export function dayLabel(at: string, now: Date, labels: { today: string; yesterday: string }): string {
  const key = istDateKey(at);
  const today = istDateKey(now);
  if (key === today) return labels.today;
  if (key === addDaysToKey(today, -1)) return labels.yesterday;
  return formatDateIST(at);
}

/** One or two capital letters for the round avatar; "#" for a number. */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean);
  if (words.length === 0) return '#';
  return (words.length === 1 ? words[0]!.slice(0, 1) : words[0]!.slice(0, 1) + words[1]!.slice(0, 1)).toUpperCase();
}

/** "2:05 PM today", "10:30 AM tomorrow" or "20 Dec 10:30 AM": when the free-reply window ends. */
export function windowEndText(endsAt: string, now: Date, labels: { today: string; tomorrow: string }): string {
  const key = istDateKey(endsAt);
  const today = istDateKey(now);
  if (key === today) return `${formatTimeIST(endsAt)} ${labels.today}`;
  if (key === addDaysToKey(today, 1)) return `${formatTimeIST(endsAt)} ${labels.tomorrow}`;
  return formatDateTimeIST(endsAt);
}

export const googleMapsUrl = (latitude: number, longitude: number) => `https://www.google.com/maps?q=${latitude},${longitude}`;
