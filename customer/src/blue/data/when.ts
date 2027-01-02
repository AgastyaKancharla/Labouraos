import type { MeetingPlans, MeetingTime } from '@/api/meetings';
import { line, type Line } from './core';

/** Days and times of India, as the server counts them. Everything here is pure. */
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;

/** "2027-01-02": the day in India at a moment. */
export const dayKey = (ms: number = Date.now()): string => new Date(ms + IST).toISOString().slice(0, 10);

export function addDays(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);
}

/** How many days from today: 0 today, 1 tomorrow, negative in the past. */
export const daysFrom = (iso: string, now: number): number => Math.round((Date.parse(`${dayKey(Date.parse(iso))}T00:00:00Z`) - Date.parse(`${dayKey(now)}T00:00:00Z`)) / DAY);

/** "in 20 min", "in 3 hours", "in 2 days"; null without a time, or once it has passed. */
export function leftLine(iso: string | null | undefined, now: number): Line | null {
  const ms = iso ? Date.parse(iso) - now : Number.NaN;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const min = Math.ceil(ms / MINUTE);
  if (min < 60) return line('in {n} min', { n: min });
  const hours = Math.floor(min / 60);
  if (hours < 48) return hours === 1 ? line('in 1 hour') : line('in {n} hours', { n: hours });
  return line('in {n} days', { n: Math.floor(hours / 24) });
}

const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const timeMs = (t: MeetingTime): number => Date.parse(`${t.date}T${t.time}:00+05:30`);
/** An ISO moment as the day and clock the server takes. */
export const toMeetingTime = (ms: number): MeetingTime => ({ date: dayKey(ms), time: new Date(ms + IST).toISOString().slice(11, 16) });

/** The days (a week of them) and the start times the server allows for an interview. */
export function pickable(times: MeetingPlans['times'], now: number = Date.now()): { days: string[]; clocks: string[]; open: (t: MeetingTime) => boolean } {
  const first = Date.parse(times.notBefore) || now + DAY;
  const clocks: string[] = [];
  for (let m = minutes(times.from); m + 60 <= minutes(times.to); m += 60) clocks.push(clockOf(m));
  const open = (t: MeetingTime) => timeMs(t) >= first;
  const days = Array.from({ length: 8 }, (_, i) => dayKey(first + i * DAY))
    .filter((date) => clocks.some((time) => open({ date, time })))
    .slice(0, 7);
  return { days, clocks, open };
}

// ------------------------------------------------------------------ date of birth and first day

const two = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" from what a person typed or picked ("14 / 08 / 2002"); null when it is not a real date, in the future or before 1946. */
export function birthKey(typed: string, today: string = dayKey()): string | null {
  const m = /^\s*(\d{1,2})\s*[/. -]\s*(\d{1,2})\s*[/. -]\s*(\d{4})\s*$/.exec(typed) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(typed.replace(/\D/g, ''));
  if (!m) return null;
  const key = `${m[3]}-${two(Number(m[2]))}-${two(Number(m[1]))}`;
  const date = new Date(`${key}T00:00:00.000Z`);
  // 30 February is not a date: it must read back as the same day.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key) return null;
  return key <= today && key >= '1946-01-01' ? key : null;
}

/** Whole years on a day. */
export function ageOn(birth: string, today: string = dayKey()): number {
  const [by = 0, bm = 0, bd = 0] = birth.split('-').map(Number);
  const [ty = 0, tm = 0, td = 0] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** The day sent as `availableFrom`: 'now', 'week', 'month', or the day itself. */
export function startKey(start: string, today: string = dayKey()): string {
  if (start === 'now') return today;
  if (start === 'week') return addDays(today, 7);
  if (start === 'month') return addDays(today, 30);
  return start;
}

/** A place to about 100 metres: enough to count jobs near it, and not anyone's door. */
export const toBlurredPin = (at: { latitude: number; longitude: number }) => ({ latitude: Math.round(at.latitude * 1000) / 1000, longitude: Math.round(at.longitude * 1000) / 1000 });
