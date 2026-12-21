/**
 * Call agent scorecard calendar (owner, 20-21 Dec 2026). Pure functions, no database, no clock.
 *
 * Probation = 4 WORKING weeks, Monday to Saturday (Sunday off), starting with the week of the agent's joining date
 * (`Staff.joinedOn`): a mid-week joiner's week 1 is short (it starts on his joining date). Joined Mon 21 Dec 2026:
 * Week 1 = 21-26 Dec, Week 2 = 28 Dec-2 Jan, Week 3 = 4-9 Jan, Week 4 = 11-16 Jan 2027; probation ends Saturday 16 Jan.
 * After it the agent is on calendar months (period "month"). Dates are IST calendar dates written "YYYY-MM-DD"; a
 * Sunday belongs to the week before it (nothing is counted differently, there is just no target for it).
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_MS = 330 * 60 * 1000;

export type ProbationPeriod = 'probation_w1' | 'probation_w2' | 'probation_w3' | 'probation_w4';
export type ScorecardPeriod = ProbationPeriod | 'month';

export const PROBATION_PERIODS: readonly ProbationPeriod[] = ['probation_w1', 'probation_w2', 'probation_w3', 'probation_w4'];

/** The IST calendar date of an instant. */
export function istYmd(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** The instant an IST calendar day starts. */
export function istDayStart(ymd: string): Date {
  return new Date(Date.parse(`${ymd}T00:00:00.000Z`) - IST_MS);
}

export function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(ymd: string): number {
  return new Date(`${ymd}T00:00:00.000Z`).getUTCDay();
}

/** The Monday of the week a date is in (a Sunday belongs to the Monday before it). */
export function mondayOf(ymd: string): string {
  const dow = dayOfWeek(ymd);
  return addDays(ymd, -((dow + 6) % 7));
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00.000Z`) - Date.parse(`${fromYmd}T00:00:00.000Z`)) / DAY_MS);
}

export interface WeekRange {
  period: ProbationPeriod;
  /** 1 to 4. */
  index: number;
  label: string;
  /** First counted day (a joiner's week 1 starts on his joining date). */
  startYmd: string;
  /** The Saturday (last working day). */
  endYmd: string;
  /** Counting window: start of `startYmd` up to (not including) the Monday after, so a Sunday is counted too. */
  start: Date;
  end: Date;
}

/**
 * Owner, 21 Dec 2026: the scorecard's probation weeks are fixed calendar weeks starting Monday 21 Dec 2026 (week 1 =
 * 21-26 Dec, week 2 = 28 Dec-2 Jan, week 3 = 4-9 Jan, week 4 = 11-16 Jan). The call agents who joined before that
 * (16-18 Dec 2026) are in week 1 this week, not week 2. So the scorecard counts probation weeks from the LATER of the
 * joining date (`joinedOn ?? createdAt`) and this date. Only the scorecard reads it: `Staff.joinedOn`, HR's probation
 * end dates and the letters are unchanged.
 */
export const SCORECARD_START_YMD = '2026-12-21';

/** The day an agent's scorecard probation counts from: the later of his joining date and `SCORECARD_START_YMD`. */
export function scorecardStartYmd(joinedYmd: string): string {
  return joinedYmd < SCORECARD_START_YMD ? SCORECARD_START_YMD : joinedYmd;
}

/** The 4 probation weeks of someone who joined on `joinedYmd`. A joiner on a Sunday starts with the Monday after. */
export function probationWeeks(joinedYmd: string): WeekRange[] {
  const first = dayOfWeek(joinedYmd) === 0 ? addDays(joinedYmd, 1) : joinedYmd;
  const monday = mondayOf(first);
  return PROBATION_PERIODS.map((period, i) => {
    const mon = addDays(monday, i * 7);
    const startYmd = i === 0 ? first : mon;
    const endYmd = addDays(mon, 5);
    return {
      period,
      index: i + 1,
      label: `Week ${i + 1}`,
      startYmd,
      endYmd,
      start: istDayStart(startYmd),
      end: istDayStart(addDays(mon, 7)),
    };
  });
}

/** Last day of probation (the Saturday of week 4). */
export function probationEnd(joinedYmd: string): string {
  const weeks = probationWeeks(joinedYmd);
  return weeks[3].endYmd;
}

/** The probation week a date is in, or null before joining and after probation. */
export function probationWeekOn(joinedYmd: string | null, ymd: string): WeekRange | null {
  if (!joinedYmd) return null;
  const weeks = probationWeeks(joinedYmd);
  return weeks.find((w) => ymd >= w.startYmd && ymd < istYmd(w.end)) ?? null;
}

/** "Day X of Y" of probation on a date (working days counted Monday-Saturday, holidays included as days), or null outside it. */
export function probationDay(joinedYmd: string | null, ymd: string): { day: number; of: number } | null {
  if (!joinedYmd || !probationWeekOn(joinedYmd, ymd)) return null;
  const weeks = probationWeeks(joinedYmd);
  const total = weeks.reduce((n, w) => n + daysBetween(w.startYmd, w.endYmd) + 1, 0);
  let day = 0;
  for (const w of weeks) {
    const last = ymd < w.endYmd ? ymd : w.endYmd;
    if (last >= w.startYmd) day += daysBetween(w.startYmd, last) + 1;
  }
  return { day, of: total };
}

export interface CalendarMonth {
  label: string;
  start: Date;
  end: Date;
  startYmd: string;
  endYmd: string;
}

/** A calendar month "YYYY-MM" (IST). */
export function calendarMonth(label: string): CalendarMonth {
  const [y, m] = label.split('-').map(Number);
  const startYmd = `${label}-01`;
  const nextLabel = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const nextStart = `${nextLabel}-01`;
  return { label, start: istDayStart(startYmd), end: istDayStart(nextStart), startYmd, endYmd: addDays(nextStart, -1) };
}

/** Is this IST date a day off (weekly off such as Sunday, or a holiday)? */
export type OffDay = (ymd: string) => boolean;

export function makeOffDay(weeklyOffDays: readonly number[], holidays: ReadonlySet<string>): OffDay {
  return (ymd) => weeklyOffDays.includes(dayOfWeek(ymd)) || holidays.has(ymd);
}

/** Working days from `fromYmd` to `toYmd` inclusive (0 when the range is empty). */
export function workingDaysIn(fromYmd: string, toYmd: string, off: OffDay): number {
  let n = 0;
  for (let d = fromYmd; d <= toYmd; d = addDays(d, 1)) if (!off(d)) n += 1;
  return n;
}

/**
 * Working days of a week that count for a per-day target: those elapsed so far (up to and including `todayYmd`). A week
 * that has not started yet counts all its working days (so the target can be shown); a finished week counts them all.
 */
export function elapsedWorkingDays(week: { startYmd: string; endYmd: string }, todayYmd: string, off: OffDay): number {
  if (todayYmd < week.startYmd) return workingDaysIn(week.startYmd, week.endYmd, off);
  const upTo = todayYmd < week.endYmd ? todayYmd : week.endYmd;
  return workingDaysIn(week.startYmd, upTo, off);
}

export interface Shift {
  start: string;
  end: string;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Office minutes between two instants: only the minutes inside the agent's shift on working days count. A chat that
 * arrives before his shift starts is counted from the shift start (the minutes before it are simply not office time).
 */
export function officeMinutesBetween(from: Date, to: Date, shift: Shift, off: OffDay): number {
  if (to.getTime() <= from.getTime()) return 0;
  let total = 0;
  const lastDay = istYmd(to);
  for (let d = istYmd(from); d <= lastDay; d = addDays(d, 1)) {
    if (off(d)) continue;
    const dayStart = istDayStart(d).getTime();
    const open = Math.max(dayStart + minutesOf(shift.start) * 60_000, from.getTime());
    const close = Math.min(dayStart + minutesOf(shift.end) * 60_000, to.getTime());
    if (close > open) total += (close - open) / 60_000;
  }
  return total;
}
