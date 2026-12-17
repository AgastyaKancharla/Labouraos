/**
 * A number as office staff read it out: "98765 43210" for an Indian mobile, else the digits as stored.
 *
 * Owner decision, 17 Dec 2026: call agents, field agents, Team Leads and Managers see whole numbers everywhere (no stars),
 * like the CEO. Screens send this in their phone fields; the masking interceptor still cuts it to the last 4 digits for any
 * role that is not allowed (Finance sees none, the Quality Auditor and roles added later see the last 4), and every answer
 * that hands a whole number to an allowed role is audited there.
 */
export function shownNumber(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `${ten.slice(0, 5)} ${ten.slice(5)}` : String(phone ?? '').replace(/[^\d+]/g, '');
}
