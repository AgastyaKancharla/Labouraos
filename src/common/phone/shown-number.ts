/**
 * A number as office staff read it out: "98765 43210" for an Indian mobile, else the digits as stored.
 *
 * Owner decisions, 17 Dec 2026: every staff login sees whole numbers everywhere (no stars) — call and field agents,
 * Team Leads and Managers first, then "in whole software, the number should be shown" (HR, Finance, Quality too).
 * Screens send this in their phone fields; the masking interceptor still cuts it to the last 4 digits for any role it does
 * not know (default-deny, such as the customer app), and every answer that hands out a whole number is audited there.
 * Pages opened from a link (no login) never get it.
 */
export function shownNumber(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `${ten.slice(0, 5)} ${ten.slice(5)}` : String(phone ?? '').replace(/[^\d+]/g, '');
}
