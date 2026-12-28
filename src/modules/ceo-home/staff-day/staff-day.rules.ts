/**
 * CEO Home section 3 "Staff day" (approved design, 28 Dec 2026). Pure: what one person's day adds up to. Production, breaks,
 * idle and Start of day come from the attendance rules; this only lays them out and splits the time short of the target.
 */

export interface Span {
  status: string;
  startedAt: Date;
  endedAt: Date | null;
}

export const SHORT_PARTS = ['late', 'early', 'extraBreak', 'idle', 'startOfDay', 'stayedExtra', 'other'] as const;
export type ShortPart = (typeof SHORT_PARTS)[number];
/** Minutes. `stayedExtra` and a break not taken count against the others; all of them add up to the minutes short. */
export type ShortParts = Record<ShortPart, number>;

export interface DayInput {
  now: Date;
  loginAt: Date | null;
  logoutAt: Date | null;
  shiftStartsAt: Date;
  shiftEndsAt: Date;
  targetSeconds: number;
  shortBreakMinutes: number;
  lunchMinutes: number;
  shortBreaks: number;
  totals: { productionSeconds: number; breakSeconds: number; idleSeconds: number; startOfDaySeconds: number };
  segments: readonly Span[];
}

export interface BreakTaken {
  kind: 'short' | 'lunch';
  n: number;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  /** Minutes over that break's allowance; below 0 = minutes not used. */
  overMinutes: number;
}

/** Rounds values (in minutes, any sign) to whole minutes that add up to `total`: the largest remainders get the spare minutes. */
export function roundToTotal(values: readonly number[], total: number): number[] {
  const out = values.map((v) => Math.floor(v));
  let spare = total - out.reduce((s, v) => s + v, 0);
  const order = values.map((v, i) => ({ i, rest: v - Math.floor(v) })).sort((a, b) => b.rest - a.rest);
  for (let k = 0; spare > 0 && order.length; k += 1, spare -= 1) out[order[k % order.length].i] += 1;
  return out;
}

const seconds = (a: Date, b: Date) => Math.max(0, Math.floor((b.getTime() - a.getTime()) / 1000));
const noParts = (): ShortParts => ({ late: 0, early: 0, extraBreak: 0, idle: 0, startOfDay: 0, stayedExtra: 0, other: 0 });

export function dayFigures(input: DayInput) {
  const { now, loginAt, logoutAt, totals } = input;
  const end = logoutAt ?? now;
  let shorts = 0;
  let lunches = 0;
  const breaks: BreakTaken[] = input.segments
    .filter((s) => s.status === 'short_break' || s.status === 'lunch')
    .map((s) => {
      const lunch = s.status === 'lunch';
      const taken = seconds(s.startedAt, s.endedAt ?? end);
      return {
        kind: lunch ? ('lunch' as const) : ('short' as const),
        n: lunch ? (lunches += 1) : (shorts += 1),
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        seconds: taken,
        overMinutes: Math.floor(taken / 60) - (lunch ? input.lunchMinutes : input.shortBreakMinutes),
      };
    });
  const idle = input.segments
    .filter((s) => s.status === 'idle')
    .map((s) => ({ startedAt: s.startedAt.toISOString(), endedAt: s.endedAt?.toISOString() ?? null }));
  const breakAllowanceSeconds = (input.shortBreaks * input.shortBreakMinutes + input.lunchMinutes) * 60;

  const targetMinutes = Math.round(input.targetSeconds / 60);
  const shortMinutes = loginAt ? Math.max(0, targetMinutes - Math.floor(totals.productionSeconds / 60)) : 0;
  let parts = noParts();
  if (loginAt && shortMinutes > 0) {
    const late = loginAt > input.shiftStartsAt ? seconds(input.shiftStartsAt, loginAt) : 0;
    const before = loginAt < input.shiftStartsAt ? seconds(loginAt, input.shiftStartsAt) : 0;
    const early = logoutAt && logoutAt < input.shiftEndsAt ? seconds(logoutAt, input.shiftEndsAt) : 0;
    const after = logoutAt && logoutAt > input.shiftEndsAt ? seconds(input.shiftEndsAt, logoutAt) : 0;
    const raw = {
      late: late / 60,
      early: early / 60,
      extraBreak: (totals.breakSeconds - breakAllowanceSeconds) / 60,
      idle: totals.idleSeconds / 60,
      startOfDay: totals.startOfDaySeconds / 60,
      stayedExtra: -(before + after) / 60,
    };
    // What the named parts do not explain: time still to go today, or time signed out or not counted.
    const other = shortMinutes - Object.values(raw).reduce((s, v) => s + v, 0);
    const rounded = roundToTotal([...Object.values(raw), other], shortMinutes);
    parts = Object.fromEntries(SHORT_PARTS.map((p, i) => [p, rounded[i]])) as ShortParts;
    // "Stayed extra" is shown as minutes taken off.
    parts.stayedExtra = -parts.stayedExtra || 0;
  }
  return {
    breaks,
    breakSeconds: totals.breakSeconds,
    breakAllowanceSeconds,
    idle,
    idleSeconds: totals.idleSeconds,
    startOfDaySeconds: totals.startOfDaySeconds,
    productionSeconds: totals.productionSeconds,
    targetSeconds: input.targetSeconds,
    earlyMinutes: logoutAt && logoutAt < input.shiftEndsAt ? Math.floor(seconds(logoutAt, input.shiftEndsAt) / 60) : 0,
    stayedMinutes: logoutAt && logoutAt > input.shiftEndsAt ? Math.floor(seconds(input.shiftEndsAt, logoutAt) / 60) : 0,
    shortSeconds: shortMinutes * 60,
    shortParts: parts,
  };
}

export interface TeamRow {
  loginAt: string | null;
  lateMinutes: number;
  productionSeconds: number;
  targetSeconds: number;
  breakSeconds: number;
  breakAllowanceSeconds: number;
  breaks: readonly unknown[];
  shortSeconds: number;
}

/** The strip under the table: the people who signed in, one entry per person per day. */
export function teamTotals(rows: readonly TeamRow[]) {
  const worked = rows.filter((r) => r.loginAt);
  const sum = (pick: (r: TeamRow) => number) => worked.reduce((s, r) => s + pick(r), 0);
  return {
    productionSeconds: sum((r) => r.productionSeconds),
    targetSeconds: sum((r) => r.targetSeconds),
    breakSeconds: sum((r) => r.breakSeconds),
    breakAllowanceSeconds: sum((r) => r.breakAllowanceSeconds),
    overBreak: worked.filter((r) => r.breakSeconds > r.breakAllowanceSeconds).length,
    withBreaks: worked.filter((r) => r.breaks.length > 0).length,
    late: worked.filter((r) => r.lateMinutes > 0).length,
    loggedIn: worked.length,
    lateMinutes: sum((r) => r.lateMinutes),
    shortSeconds: sum((r) => r.shortSeconds),
  };
}
