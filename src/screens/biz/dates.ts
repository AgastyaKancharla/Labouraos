/** IST calendar day (YYYY-MM-DD) of a time. */
export function istDayKey(input: string | number): string {
  const ms = typeof input === 'number' ? input : Date.parse(input);
  return new Date(ms + 330 * 60_000).toISOString().slice(0, 10);
}

/** True when the time falls on today's IST date. */
export function isTodayIst(iso: string, now: number = Date.now()): boolean {
  return istDayKey(iso) === istDayKey(now);
}
