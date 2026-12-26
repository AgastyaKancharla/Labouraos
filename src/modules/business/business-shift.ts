/**
 * Shifts per business (17 Nov, Master Guide rev 193) — pure helpers.
 * A shift is a name and an IST start / end time ("HH:MM", 24-hour); an end
 * before the start runs past midnight.
 */
import { to12h } from '../../common/time/clock12';

export const MAX_SHIFTS_PER_BUSINESS = 12;
export const MAX_SHIFT_NAME = 40;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface ShiftInput {
  name: string;
  startTime: string;
  endTime: string;
}

/** "7:00", "07:00", "7", "7 AM", "7:30 pm" → "HH:MM" (24-hour); anything else → null. */
export function normaliseTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = value.trim().toLowerCase().replace(/\./g, '').match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  const text = `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
  return HHMM.test(text) ? text : null;
}

/** Checks a shift from a form; returns the clean values or the list of wrong fields. */
export function readShiftInput(body: unknown, partial = false, nameOptional = false): { value: Partial<ShiftInput>; errors: string[] } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const value: Partial<ShiftInput> = {};
  const errors: string[] = [];
  if ((!partial && !(nameOptional && (b.name === undefined || b.name === null || b.name === ''))) || b.name !== undefined) {
    const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > MAX_SHIFT_NAME) errors.push('name');
    else value.name = name;
  }
  for (const key of ['startTime', 'endTime'] as const) {
    if (partial && b[key] === undefined) continue;
    const t = normaliseTime(b[key]);
    if (!t) errors.push(key);
    else value[key] = t;
  }
  if (value.startTime && value.endTime && value.startTime === value.endTime) errors.push('endTime');
  return { value, errors };
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Owner decision (1 Dec, AGENTS.md §6 Businesses): a shift is at most 16 hours; longer is an AM/PM slip (06:30–03:00 is 20½ hours). */
export const MAX_SHIFT_MINUTES = 16 * 60;

/** Length of a shift in minutes; a shift that ends at or before it starts runs past midnight. */
export function shiftMinutes(startTime: string, endTime: string): number {
  const length = minutes(endTime) - minutes(startTime);
  return length > 0 ? length : length + 24 * 60;
}

/** Owner, 22 Dec 2026: a typed shift is at least 1 hour (the same start and end is not a shift either). */
export const MIN_SHIFT_MINUTES = 60;
/** Night hours for the day/night reading: 22:00 to 06:00. */
const NIGHT_START = 22 * 60;
const NIGHT_END = 6 * 60;

/**
 * Day or night, from the times (matching compares it with the job seeker's
 * shift preference day / night / rotational / any): a shift is "night" when
 * at least half of it falls between 22:00 and 06:00.
 */
export function shiftCategory(startTime: string, endTime: string): 'day' | 'night' {
  const start = minutes(startTime);
  let end = minutes(endTime);
  if (end <= start) end += 24 * 60;
  let night = 0;
  for (let m = start; m < end; m += 1) {
    const clock = m % (24 * 60);
    if (clock >= NIGHT_START || clock < NIGHT_END) night += 1;
  }
  return night * 2 >= end - start ? 'night' : 'day';
}

/** "07:00" → "7:00 AM", "15:30" → "3:30 PM" (anything else as it is). */
export function clock12(hhmm: string): string {
  return to12h(hhmm);
}

/**
 * "Morning 7:00 AM–3:00 PM": what the vacancy shows and keeps in its `shift`.
 * 29 Nov (browser test): 24-hour labels read wrongly ("Morning 2 06:30–03:00"); people read a
 * 12-hour clock. The times themselves stay HH:MM in shiftStartTime / shiftEndTime.
 */
export function shiftLabel(shift: ShiftInput): string {
  if (shift.name === timeLabel(shift.startTime, shift.endTime)) return `${clock12(shift.startTime)}–${clock12(shift.endTime)}`;
  return `${shift.name} ${clock12(shift.startTime)}–${clock12(shift.endTime)}`;
}

/** 20 Dec: the name a shift gets when only its times were typed, e.g. "10:00 AM – 7:00 PM". */
export function timeLabel(startTime: string, endTime: string): string {
  return `${clock12(startTime)} – ${clock12(endTime)}`;
}

/**
 * What matching compares with the job seeker's preference: day/night from
 * the picked shift's times, else the vacancy's own `shift` word (older
 * vacancies: day, night, rotational or free text).
 */
export function vacancyShiftCategory(vacancy: { shift: string | null; shiftStartTime?: string | null; shiftEndTime?: string | null }): string | null {
  if (vacancy.shiftStartTime && vacancy.shiftEndTime && normaliseTime(vacancy.shiftStartTime) && normaliseTime(vacancy.shiftEndTime)) {
    return shiftCategory(vacancy.shiftStartTime, vacancy.shiftEndTime);
  }
  return vacancy.shift ? vacancy.shift.toLowerCase() : null;
}

/**
 * True when the shift is no reason to keep this person from this vacancy. A person who takes any shift
 * fits every vacancy, and a vacancy open to any shift (also what a WhatsApp confirmation without a shift
 * saves) fits everyone who told us a preference. Otherwise the two must be the same: a rotational
 * vacancy still needs a person who chose rotational or any, because it includes nights.
 */
export function shiftFits(preference: string | null, category: string | null): boolean {
  const wanted = preference?.trim().toLowerCase();
  if (!wanted) return false;
  if (wanted === 'any') return true;
  const offered = category?.trim().toLowerCase();
  return offered === 'any' || offered === wanted;
}
