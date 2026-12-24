/**
 * Owner, 22 Dec 2026: a pay that looks wrong is FLAGGED for staff to check, never changed. Amounts are paise.
 *  - monthly above ₹1,00,000: "Check this pay" (probably an extra zero)
 *  - daily below ₹300: "Check this pay" (probably a monthly figure typed in a daily box, or a missing zero)
 */
export const PAY_CHECK_MONTHLY_ABOVE_PAISE = 1_00_000 * 100;
export const PAY_CHECK_DAILY_BELOW_PAISE = 300 * 100;

export type PayWarning = 'check_this_pay';

export function payWarning(
  minPaise: number | null | undefined,
  maxPaise: number | null | undefined,
  period: string | null | undefined,
): PayWarning | null {
  const values = [minPaise, maxPaise].filter((v): v is number => typeof v === 'number' && v > 0);
  if (!values.length) return null;
  if (period === 'daily') return Math.min(...values) < PAY_CHECK_DAILY_BELOW_PAISE ? 'check_this_pay' : null;
  return Math.max(...values) > PAY_CHECK_MONTHLY_ABOVE_PAISE ? 'check_this_pay' : null;
}

export const PAY_WARNING_TEXT = 'Check this pay';
