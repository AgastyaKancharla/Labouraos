/** Same rule as the server (src/modules/job-seeker/pay-warning.ts): flag, never change. Amounts in paise. */
export function payNeedsCheck(minPaise: number | null | undefined, maxPaise: number | null | undefined, period: string | null | undefined): boolean {
  const values = [minPaise, maxPaise].filter((v): v is number => typeof v === 'number' && v > 0);
  if (!values.length) return false;
  return period === 'daily' ? Math.min(...values) < 300_00 : Math.max(...values) > 1_00_000_00;
}
