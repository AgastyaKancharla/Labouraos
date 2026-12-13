import { IST_OFFSET_MS, istDay } from './finance-rules';
import { NO_STATUTORY, StatutoryConfig, computeStatutory } from './statutory-rules';

/**
 * Pure payroll rules (Phase 22 Part B, specs/phase-22.md). Amounts are integer
 * paise; days are counted in half days so nothing is a float. Time is passed in.
 *
 * Master Guide: "Payroll comes only from attendance: the month's attendance
 * (full days, half days, leave, shortfall not made up) becomes the salary
 * sheet"; "Shortfall not made up by month end is deducted from salary"; "No
 * login and no approved leave is absent (unpaid)"; weekly days off and public
 * holidays are paid days off; "Staff pay: monthly salary, no commission".
 * Owner decisions (11 Nov, 12 Nov): a day's pay is the monthly salary ÷ 26 in
 * every month; loss of pay is that per absent or unpaid-leave working day and
 * half for a half day. Someone who joins, leaves or is away part of the month
 * is paid for the days actually on staff: salary ÷ 26 × (working days on staff
 * + public holidays on staff), never more than the full salary (the leaving
 * day is on staff; a holiday is paid, never absent); someone on staff the
 * whole month gets the full salary. Absences come off after that.
 * Net pay is never below ₹0 and keeps its paise.
 */

/** A month key (yyyy-mm) that exists. */
export function isMonthKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

/** Days in a calendar month (28–31). */
export function calendarDaysIn(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The fixed divisor for a day's pay (owner decision 11 Nov: 26 in every month; Settings `payrollSalaryDays`). */
export const DEFAULT_SALARY_DAYS = 26;
export function salaryDaysFor(policyDays: number | null | undefined): number {
  return typeof policyDays === 'number' && Number.isInteger(policyDays) && policyDays >= 20 && policyDays <= 31 ? policyDays : DEFAULT_SALARY_DAYS;
}

/** First and last IST day keys of a month. */
export function monthDays(month: string): { first: string; last: string } {
  return { first: `${month}-01`, last: `${month}-${String(calendarDaysIn(month)).padStart(2, '0')}` };
}

/** 00:00 IST on the 1st, and the last millisecond of the month in IST, as UTC instants. */
export function monthBounds(month: string): { from: Date; to: Date } {
  const [y, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1) - IST_OFFSET_MS);
  const to = new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS - 1);
  return { from, to };
}

export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** "October 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' })} ${y}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-29" -> "29 Nov 2026" (the web's formatDateIST wording, for text the server writes). Anything else comes back as it was. */
export function dayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return day;
  return `${Number(m[3])} ${SHORT_MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/**
 * The month's sheet can be prepared once the month is over (the 1st of the next
 * month, IST), when every day's attendance is final.
 */
export function canPrepareOn(month: string, now: Date): boolean {
  return monthEnded(month, now);
}

/** A month has ended once the 1st of the next month has begun (IST). */
export function monthEnded(month: string, now: Date): boolean {
  return istDay(now) >= `${nextMonth(month)}-01`;
}

/** A period away (deactivated): days strictly after `leftDay` and before `returnedDay` are not on the staff. */
export interface AwayPeriod {
  leftDay: string;
  returnedDay: string | null;
}

/**
 * The first day payroll counts for a person (owner decision 12 Nov): the later of
 * their joining day and the go-live date the CEO set in Settings. Days before
 * go-live are handled outside the app — counted as not on staff, never absent
 * and never loss of pay — so the part-month rule (salary ÷ 26 × (working days on
 * staff + holidays on staff)) pays only from go-live. No go-live set: the joining day.
 */
export function payStartDay(joinedDay: string, goLiveDay: string | null | undefined): string {
  return goLiveDay && goLiveDay > joinedDay ? goLiveDay : joinedDay;
}

/** Whether the person was on the staff on a day: on or after joining, and not away (the leaving day is on the staff). */
export function onStaffOn(day: string, joinedDay: string, away: readonly AwayPeriod[]): boolean {
  if (day < joinedDay) return false;
  return !away.some((p) => day > p.leftDay && (p.returnedDay === null || day < p.returnedDay));
}

/**
 * The month's working days (yyyy-mm-dd, weekly offs and holidays left out)
 * split into those the person was on the staff and those they were not.
 */
export function staffWorkingDays(workingDays: readonly string[], joinedDay: string, away: readonly AwayPeriod[]): { employed: string[]; notEmployed: number } {
  const employed = workingDays.filter((d) => onStaffOn(d, joinedDay, away));
  return { employed, notEmployed: workingDays.length - employed.length };
}

/**
 * Public holidays that fall on a day the person was on the staff (holidays on
 * a weekly off are not in the list: ÷ 26 already leaves weekly offs out). A
 * holiday is paid, never absent, so these count as paid days on staff.
 */
export function holidaysOnStaff(holidayDays: readonly string[], joinedDay: string, away: readonly AwayPeriod[]): number {
  return holidayDays.filter((d) => onStaffOn(d, joinedDay, away)).length;
}

/**
 * Statutory deductions. The company is not registered yet, so none is applied
 * by default: each prints as a zero line "added after registration" until the
 * CA confirms the numbers and the CEO switches it on (HR wave 1: `StatutoryRate`
 * and `CompanyStatutory`, `statutory-rules.ts`). Master Guide: "PF and ESI are
 * added once the company is registered (a question for the CA, with Karnataka
 * professional tax)".
 */
export const STATUTORY_DEDUCTIONS = [
  { key: 'pf', label: 'Provident fund (PF)' },
  { key: 'esi', label: 'ESI' },
  { key: 'professional_tax', label: 'Professional tax' },
  { key: 'lwf', label: 'Labour welfare fund (LWF)' },
] as const;
export const STATUTORY_NOTE = 'Added after company registration';

/**
 * How the monthly salary is shown on the payslip (standard corporate format,
 * as on the approved payslip design): basic 50%, house rent allowance 20%,
 * special allowance the rest. It only splits the same gross for display — the
 * CA may change the split; the pay itself does not change.
 */
export function earningsSplit(monthlyPaise: number): { basicPaise: number; hraPaise: number; specialPaise: number } {
  const basicPaise = Math.round(monthlyPaise / 2);
  const hraPaise = Math.round(monthlyPaise / 5);
  return { basicPaise, hraPaise, specialPaise: monthlyPaise - basicPaise - hraPaise };
}

/** a × b / c rounded to the nearest paisa, all whole numbers. */
function mulDivRound(a: number, b: number, c: number): number {
  if (c <= 0) return 0;
  return Math.round((a * b) / c);
}

/**
 * Petrol allowance (owner decision 11 Dec 2026): a fixed monthly amount for a field agent, set only by the CEO.
 * The largest a month's petrol can be set to: ₹10,000 (whole paise).
 */
export const PETROL_MAX_PAISE = 1_000_000;
/** The `StaffAllowance.kind` of petrol. */
export const PETROL_KIND = 'petrol';

export interface PayInput {
  monthlyPaise: number;
  /** The fixed divisor (26). */
  salaryDays: number;
  /** Working days in the month the person was on the staff. */
  employedWorkingDays: number;
  /** Working days in the month the person was not on the staff (before joining, away, after leaving). */
  notEmployedWorkingDays: number;
  /** Public holidays (not on a weekly off) that fell while the person was on the staff: paid days. */
  holidaysOnStaff?: number;
  /** Public holidays (not on a weekly off) that fell while the person was NOT on the staff (before joining, away, after leaving). */
  holidaysOffStaff?: number;
  /** Absent and unpaid-leave working days ×2, + 1 for each half day, + unmarked working days ×2. */
  lossOfPayHalfDays: number;
  /** Shortfall not made up by month end, in whole minutes. */
  shortfallMinutes: number;
  /** Production minutes in a full day (Settings: productionHoursFullDay × 60). */
  fullDayMinutes: number;
  /** A change carried from an earlier approved month (+ pays back, − takes back). */
  correctionPaise?: number;
  /** The month (yyyy-mm) and the statutory rates in force for it (HR wave 1). Omitted or all null = no statutory deduction. */
  month?: string;
  statutory?: StatutoryConfig;
  /**
   * Petrol allowance (owner 11 Dec 2026), the monthly amount in force, whole paise; 0 or omitted = none.
   * Paid in full when on staff the whole month, otherwise pro rata for the days on staff (same ÷ 26 rule as
   * the salary); never reduced by loss of pay, shortfall or absence.
   */
  petrolMonthlyPaise?: number;
  /** Petrol counts in PF and ESI wages (CEO's switch; false or omitted = it does not, and every statutory result is as before). */
  petrolInStatutoryWages?: boolean;
}

export interface PayResult {
  basicPaise: number;
  hraPaise: number;
  specialPaise: number;
  grossPaise: number;
  /**
   * What the days on staff earn before absences: the full salary when on staff
   * the whole month, otherwise salary ÷ 26 × (working days + public holidays
   * on staff), never more than the full salary.
   */
  earnedPaise: number;
  /** The salary not earned for the part of the month not on staff (monthly − earned). */
  notEmployedPaise: number;
  lossOfPayHalfDays: number;
  paidHalfDays: number;
  lossOfPayPaise: number;
  shortfallPaise: number;
  pfPaise: number;
  esiPaise: number;
  professionalTaxPaise: number;
  lwfPaise: number;
  /** Employer contributions and the wages the returns use (HR wave 1); not deducted from the person. */
  employerPfPaise: number;
  employerEsiPaise: number;
  employerLwfPaise: number;
  pfWagesPaise: number;
  esiWagesPaise: number;
  deductionsPaise: number;
  /** The petrol allowance paid for the month (0 when none). Not part of grossPaise (the salary); added to the net pay. */
  petrolPaise: number;
  /** The part of the correction applied on this sheet (± paise). */
  correctionPaise: number;
  /** A take-back left over because it was larger than this month's pay (≤ 0); goes on the next sheet. */
  carryForwardPaise: number;
  netPaise: number;
}

/**
 * One person's pay for a month (owner decisions 11 Nov; Master Guide 12 Nov).
 * A day's pay is the monthly salary ÷ 26. On staff the whole month (not one
 * working day or public holiday of it off the staff): the full salary (weekly
 * offs and holidays paid, whatever the number of working days).
 * Joined, left or away part of the month: paid for the days actually on
 * staff — salary ÷ 26 × (working days on staff + public holidays on staff,
 * since a holiday is paid, never absent), never more than the full salary —
 * so joining on the last working day always pays one day. Then loss
 * of pay takes salary ÷ 26 per absent, unpaid-leave or unmarked working day
 * and half that for a half day, and shortfall not made up takes the day's pay
 * pro rata per production minute, both capped at what was earned. Net is
 * never below zero and keeps its paise; a take-back larger than the month's
 * pay is carried forward (carryForwardPaise), never dropped.
 */
export function computePay(input: PayInput): PayResult {
  if (!Number.isSafeInteger(input.monthlyPaise) || input.monthlyPaise < 0) throw new Error('monthlyPaise must be whole paise');
  const monthly = input.monthlyPaise;
  const days = Math.max(1, input.salaryDays);
  const split = earningsSplit(monthly);
  const notEmployedDays = Math.max(0, input.notEmployedWorkingDays);
  // Paid days on staff: working days plus the public holidays that fell while on staff.
  const employedDays = Math.max(0, input.employedWorkingDays) + Math.max(0, input.holidaysOnStaff ?? 0);
  // On staff the whole month: not one working day and not one holiday missed while off the staff.
  const wholeMonth = notEmployedDays === 0 && Math.max(0, input.holidaysOffStaff ?? 0) === 0;
  const earnedPaise = wholeMonth ? monthly : Math.min(monthly, mulDivRound(monthly, employedDays, days));
  const notEmployedPaise = monthly - earnedPaise;
  const lostHalfDays = Math.max(0, input.lossOfPayHalfDays);
  const lossOfPayPaise = Math.min(earnedPaise, mulDivRound(monthly, lostHalfDays, days * 2));
  const shortfallPaise = Math.min(earnedPaise - lossOfPayPaise, mulDivRound(monthly, Math.max(0, input.shortfallMinutes), days * Math.max(1, input.fullDayMinutes)));
  // Statutory lines are worked out on what was earned this month (after loss of pay and shortfall),
  // never on a correction, and never more than that (net stays at or above ₹0).
  const earnedWagesPaise = Math.max(0, earnedPaise - lossOfPayPaise - shortfallPaise);
  // Petrol: whole month on staff = the full amount, else pro rata for the days on staff (never more than the amount).
  // Absence, loss of pay and shortfall never reduce it (owner 11 Dec 2026).
  const petrolMonthly = input.petrolMonthlyPaise ?? 0;
  if (!Number.isSafeInteger(petrolMonthly) || petrolMonthly < 0) throw new Error('petrolMonthlyPaise must be whole paise');
  const petrolPaise = petrolMonthly === 0 ? 0 : wholeMonth ? petrolMonthly : Math.min(petrolMonthly, mulDivRound(petrolMonthly, employedDays, days));
  const petrolCounts = input.petrolInStatutoryWages === true;
  const statutory = computeStatutory(input.statutory ?? NO_STATUTORY, {
    month: input.month ?? '0000-01',
    monthlyPaise: monthly,
    salaryDays: days,
    earnedWagesPaise,
    basicMonthlyPaise: split.basicPaise,
    extraWagesPaise: petrolCounts ? petrolPaise : 0,
    extraMonthlyPaise: petrolCounts ? petrolMonthly : 0,
  });
  const { pfPaise, esiPaise, professionalTaxPaise, lwfPaise } = statutory;
  const deductionsPaise = notEmployedPaise + lossOfPayPaise + shortfallPaise + pfPaise + esiPaise + professionalTaxPaise + lwfPaise;
  const wanted = input.correctionPaise ?? 0;
  const beforeCorrection = monthly - deductionsPaise + petrolPaise;
  // A take-back larger than this month's pay: apply what fits, carry the rest.
  const carryForwardPaise = Math.min(0, beforeCorrection + wanted);
  const correctionPaise = wanted - carryForwardPaise;
  // Days paid out of the 26: all of them on staff the whole month, else the days on staff (at most 26).
  const baseDays = wholeMonth ? days : Math.min(days, employedDays);
  return {
    ...split,
    grossPaise: monthly,
    earnedPaise,
    notEmployedPaise,
    lossOfPayHalfDays: lostHalfDays,
    paidHalfDays: Math.max(0, baseDays * 2 - lostHalfDays),
    lossOfPayPaise,
    shortfallPaise,
    pfPaise,
    esiPaise,
    professionalTaxPaise,
    lwfPaise,
    employerPfPaise: statutory.employerPfPaise,
    employerEsiPaise: statutory.employerEsiPaise,
    employerLwfPaise: statutory.employerLwfPaise,
    pfWagesPaise: statutory.pfWagesPaise,
    esiWagesPaise: statutory.esiWagesPaise,
    deductionsPaise,
    petrolPaise,
    correctionPaise,
    carryForwardPaise,
    netPaise: Math.max(0, beforeCorrection + correctionPaise),
  };
}

/**
 * Attendance loss of pay in half days: absent, unpaid leave and unmarked days
 * are whole days, a half day loses half. Absent and unpaid leave can be half
 * days (owner decision 12 Nov: half-day leave): an unpaid half day of leave is
 * one half (salary ÷ 26 ÷ 2), and so is a working half not worked. A paid half
 * day of leave costs nothing. Always a whole number of halves.
 */
export function lossOfPayHalfDays(days: { absentDays: number; unpaidLeaveDays: number; halfDays: number; unmarkedDays?: number }): number {
  return Math.round(days.absentDays * 2 + days.unpaidLeaveDays * 2 + days.halfDays + (days.unmarkedDays ?? 0) * 2);
}

/** "Seventeen thousand four hundred eighteen rupees" for the payslip (Indian numbering). */
export function rupeesInWords(paise: number): string {
  const rupees = Math.floor(Math.max(0, paise) / 100);
  const p = Math.max(0, paise) % 100;
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`);
  const three = (n: number) => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return [h ? `${ones[h]} hundred` : '', r ? two(r) : ''].filter(Boolean).join(' ');
  };
  const words = (n: number): string => {
    if (n === 0) return 'zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 10_000_000);
    const lakh = Math.floor((n % 10_000_000) / 100_000);
    const thousand = Math.floor((n % 100_000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${words(crore)} crore`);
    if (lakh) parts.push(`${two(lakh)} lakh`);
    if (thousand) parts.push(`${two(thousand)} thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(' ');
  };
  const text = `${words(rupees)} rupee${rupees === 1 ? '' : 's'}${p ? ` and ${two(p)} paise` : ''}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Filing reminders for a month (FN-Tax "Dates"; the CA confirms each):
 * GSTR-1 by the 11th of the next month, GSTR-3B (pay GST) by the 20th, TDS
 * deducted by Laboura paid by the 7th, TDS returns every quarter.
 */
export function filingDates(month: string): { gstr1: string; gstr3b: string; tdsPay: string; tdsReturn: string } {
  const nm = nextMonth(month);
  const [y, m] = month.split('-').map(Number);
  // Quarterly TDS returns: Apr–Jun by 31 Jul, Jul–Sep by 31 Oct, Oct–Dec by 31 Jan, Jan–Mar by 31 May.
  const q = m >= 4 && m <= 6 ? `${y}-07-31` : m >= 7 && m <= 9 ? `${y}-10-31` : m >= 10 ? `${y + 1}-01-31` : `${y}-05-31`;
  return { gstr1: `${nm}-11`, gstr3b: `${nm}-20`, tdsPay: `${nm}-07`, tdsReturn: q };
}
