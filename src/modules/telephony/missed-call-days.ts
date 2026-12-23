/**
 * IST day boundaries for the missed-call numbers (owner, 22 Dec 2026: "two clocks": the CEO tile counted all days while
 * the list opened on Today). India has no daylight saving, so IST is a fixed UTC+05:30 and this arithmetic is exact.
 * Every function takes the time as an argument (callers pass their clock); nothing here reads the system clock.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
export const DAY_MS = 24 * 60 * 60_000;

/** 00:00 IST of the IST day that contains `at`, as a UTC instant. */
export function istMidnightOf(at: Date): Date {
  return new Date(Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/** The IST calendar day (YYYY-MM-DD) of an instant. */
export function istDayOf(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface MissedDayWindows {
  /** 00:00 IST today. */
  todayStart: Date;
  /** 00:00 IST yesterday. */
  yesterdayStart: Date;
  /** 00:00 IST tomorrow (the end of today, not included). */
  tomorrowStart: Date;
}

/** Today's and yesterday's IST day boundaries at `now`. */
export function missedDayWindows(now: Date): MissedDayWindows {
  const todayStart = istMidnightOf(now);
  return { todayStart, yesterdayStart: new Date(todayStart.getTime() - DAY_MS), tomorrowStart: new Date(todayStart.getTime() + DAY_MS) };
}

/** Last 10 digits of a phone number, whatever its spelling. */
export function lastTen(phone: string): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-10);
}

/** How many different people (last 10 digits) a list of numbers holds. */
export function distinctPeople(phones: Array<string | null | undefined>): number {
  return new Set(phones.filter((p): p is string => Boolean(p)).map(lastTen)).size;
}

/**
 * The two "not called back" counts of the CEO Call center tile: every day, and only the numbers that rang on today's IST day
 * (the same day the Missed calls list opens on). Both read missed calls still waiting (pending or assigned).
 */
export function notCalledBackWhere(now: Date) {
  const waiting = { status: { in: ['pending', 'assigned'] } };
  return { allDays: waiting, today: { ...waiting, createdAt: { gte: missedDayWindows(now).todayStart } } };
}
