/** Owner decision 11 Dec 2026: probation is 1 month, then pure production; notice is 1 month. */
export const DEFAULT_PROBATION_MONTHS = 1;
export const DEFAULT_NOTICE_DAYS = 30;

/** `d` plus `n` calendar months in UTC; a day that does not exist in the target month becomes that month's last day. */
export function addMonthsClamped(d: Date, n: number): Date {
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay)));
}

/**
 * Last day of probation: the day before the monthly anniversary (14 Dec -> 13 Jan, 1 Dec -> 31 Dec). When that day
 * does not exist in the target month it is the month's last day (31 Jan -> 28 Feb).
 */
export function probationEndFor(joinedOn: Date): Date {
  const year = joinedOn.getUTCFullYear();
  const month = joinedOn.getUTCMonth();
  const dayOfMonth = joinedOn.getUTCDate();
  if (dayOfMonth === 1) return new Date(Date.UTC(year, month + DEFAULT_PROBATION_MONTHS, 0));
  const targetMonth = month + DEFAULT_PROBATION_MONTHS;
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, targetMonth, Math.min(dayOfMonth - 1, lastDay)));
}
