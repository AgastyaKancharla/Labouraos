import { OFFICE_CLOSED_DAYS, OFFICE_CLOSE_MINUTE, OFFICE_OPEN_MINUTE } from '../../common/office-hours';

/**
 * "Working hours" of the missed-call rule as a small object, so the same arithmetic runs on two clocks (owner, 27 Dec 2026):
 * the old office hours (Mon-Sat 9 AM-7 PM, `src/common/office-hours.ts`, what the rule used until now) and, with the switch
 * reach_rule on, the company shift from Settings (PricingPolicy.shiftStart / shiftEnd, 9:30 AM-6:30 PM today), Monday to
 * Saturday. Pure: no database, no clock (callers pass `at`). IST is a fixed UTC+05:30.
 */
export interface WorkClock {
  isOpen(at: Date): boolean;
  /** Now when open already, else the next opening. */
  nextOpenAt(at: Date): Date;
  /** Whole open minutes between two instants. */
  minutesBetween(from: Date, to: Date): number;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

function istParts(at: Date): { dow: number; minute: number; dayStartMs: number } {
  const shifted = at.getTime() + IST_OFFSET_MS;
  const dayStartShifted = Math.floor(shifted / DAY_MS) * DAY_MS;
  return { dow: new Date(dayStartShifted).getUTCDay(), minute: Math.floor((shifted - dayStartShifted) / 60_000), dayStartMs: dayStartShifted - IST_OFFSET_MS };
}

/** A clock open from `openMinute` up to (not including) `closeMinute` IST, every day except `closedDays` (0 = Sunday). */
export function makeWorkClock(openMinute: number, closeMinute: number, closedDays: readonly number[] = OFFICE_CLOSED_DAYS): WorkClock {
  const isOpen = (at: Date) => {
    const { dow, minute } = istParts(at);
    return !closedDays.includes(dow) && minute >= openMinute && minute < closeMinute;
  };
  const nextOpenAt = (at: Date) => {
    if (isOpen(at)) return new Date(at.getTime());
    const { dow, minute, dayStartMs } = istParts(at);
    if (!closedDays.includes(dow) && minute < openMinute) return new Date(dayStartMs + openMinute * 60_000);
    for (let ahead = 1; ahead <= 7; ahead += 1) {
      if (!closedDays.includes((dow + ahead) % 7)) return new Date(dayStartMs + ahead * DAY_MS + openMinute * 60_000);
    }
    /* istanbul ignore next: at least one day of the week is open */
    return new Date(at.getTime());
  };
  const minutesBetween = (from: Date, to: Date) => {
    if (to.getTime() <= from.getTime()) return 0;
    let total = 0;
    let dayStart = Math.floor((from.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
    while (dayStart < to.getTime()) {
      const dow = new Date(dayStart + IST_OFFSET_MS).getUTCDay();
      if (!closedDays.includes(dow)) {
        const a = Math.max(dayStart + openMinute * 60_000, from.getTime());
        const b = Math.min(dayStart + closeMinute * 60_000, to.getTime());
        if (b > a) total += Math.floor((b - a) / 60_000);
      }
      dayStart += DAY_MS;
    }
    return total;
  };
  return { isOpen, nextOpenAt, minutesBetween };
}

/** The old clock: the office hours of `src/common/office-hours.ts`. The default everywhere, so nothing changes with the switch off. */
export const OFFICE_CLOCK: WorkClock = makeWorkClock(OFFICE_OPEN_MINUTE, OFFICE_CLOSE_MINUTE);

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const DEFAULT_SHIFT = { start: '09:30', end: '18:30' } as const;

/** The company shift as a clock, Monday to Saturday; a missing or unreadable shift falls back to the default of Settings (9:30 AM-6:30 PM). */
export function shiftClock(shiftStart: string | null | undefined, shiftEnd: string | null | undefined): WorkClock {
  const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  let start = typeof shiftStart === 'string' && HHMM.test(shiftStart) ? shiftStart : DEFAULT_SHIFT.start;
  let end = typeof shiftEnd === 'string' && HHMM.test(shiftEnd) ? shiftEnd : DEFAULT_SHIFT.end;
  if (minutes(end) <= minutes(start)) {
    start = DEFAULT_SHIFT.start;
    end = DEFAULT_SHIFT.end;
  }
  return makeWorkClock(minutes(start), minutes(end));
}
