/**
 * The full and final settlement, worked out (HR wave 4, `docs/plans/hr-complete-console-plan-2026-12-09.md`
 * 1.8 and the owner's rules of 10 Dec 2026). Pure and deterministic: whole paise in, whole paise out, no
 * clock and no database. Dates arrive as arguments; the working-day calendar for the due date comes from
 * the caller (`addWorkingDays`, the same helper HR's checklist timers use).
 *
 * What it pays and what it takes back:
 * - pay for the days on staff in the month of the last working day (the payroll rules decide those days);
 * - leave pay, only when the company policy is switched on (it is off: leave lapses every month);
 * - gratuity, only from the qualifying years of service (a setting, default 5): basic x 15 / 26 x completed years;
 * - incentive, bonus and expense claims Finance enters (the app holds no source for them);
 * - statutory deductions (PF, ESI, professional tax, LWF) only for what the payroll switches already apply;
 * - notice pay not served, only when the exit says "pay in lieu": monthly gross / 30 x days not served;
 * - advance or loan recovery and other recoveries Finance enters, each with a label.
 * A net below zero means the person owes the company that much (nothing is paid out).
 */
import { DueCalendar, FINAL_PAY_WORKING_DAYS, addWorkingDays } from '../hr/staff-checklist';
import { earningsSplit } from './payroll-rules';

export type SettlementLineKind = 'earning' | 'deduction' | 'recovery';

export interface SettlementLine {
  key: string;
  label: string;
  kind: SettlementLineKind;
  /** Whole paise, never negative; the kind says which way it counts. */
  paise: number;
  /** A short plain explanation (days, years). Never a person's private detail. */
  detail: string | null;
}

/** The company's gratuity and leave-pay rules (SettlementSetting). */
export const DEFAULT_GRATUITY_QUALIFYING_YEARS = 5;
/** Notice pay is the monthly gross over 30 calendar days (owner rule, 10 Dec 2026). */
export const NOTICE_PAY_DIVISOR_DAYS = 30;
/** The most "other recovery" lines on one settlement. */
export const MAX_OTHER_RECOVERIES = 5;

export type NoticeOutcome = 'served' | 'shortened' | 'pay_in_lieu';
export const NOTICE_OUTCOMES: readonly NoticeOutcome[] = ['served', 'shortened', 'pay_in_lieu'];

/** a x b / c rounded to the nearest paisa, all whole numbers. */
function mulDivRound(a: number, b: number, c: number): number {
  if (c <= 0) return 0;
  return Math.round((a * b) / c);
}

function assertPaise(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a whole number of paise, never negative`);
  return value;
}

const DAY_MS = 24 * 3600 * 1000;

function utcDay(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Whole days from one yyyy-mm-dd to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcDay(to).getTime() - utcDay(from).getTime()) / DAY_MS);
}

/**
 * Completed years of service: from the joining day up to and including the last working day (the leaving
 * day is a day of service, so joining on 1 Jan 2021 and leaving on 31 Dec 2025 is 5 full years).
 */
export function completedYears(joinedDay: string, lastWorkingDay: string): number {
  const joined = utcDay(joinedDay);
  const end = new Date(utcDay(lastWorkingDay).getTime() + DAY_MS);
  let years = end.getUTCFullYear() - joined.getUTCFullYear();
  const anniversary = new Date(Date.UTC(joined.getUTCFullYear() + years, joined.getUTCMonth(), joined.getUTCDate()));
  if (anniversary.getTime() > end.getTime()) years -= 1;
  return Math.max(0, years);
}

/** Notice days not served: the notice owed less the calendar days between resigning and the last working day. */
export function noticeShortfallDays(noticeDays: number, resignedOn: string | null, lastWorkingDay: string): number {
  if (!resignedOn) return 0;
  return Math.max(0, noticeDays - Math.max(0, daysBetween(resignedOn, lastWorkingDay)));
}

/** The date final wages are due: 2 working days after the last working day (weekly days off and holidays do not count). */
export function finalPayDueOn(lastWorkingDay: string, cal: DueCalendar): string {
  return addWorkingDays(utcDay(lastWorkingDay), FINAL_PAY_WORKING_DAYS, cal).toISOString().slice(0, 10);
}

/** Whether the due date has passed, as of the IST day `today`. */
export function isOverdue(dueOn: string, today: string): boolean {
  return dueOn < today;
}

/** Gratuity: basic x 15 / 26 x completed years, only from the qualifying years (a year count below 1 never qualifies). */
export function gratuityPaise(monthlyPaise: number, years: number, qualifyingYears: number): number {
  if (qualifyingYears < 1 || years < qualifyingYears) return 0;
  const { basicPaise } = earningsSplit(monthlyPaise);
  return mulDivRound(basicPaise * 15, years, 26);
}

export interface SettlementInput {
  lastWorkingDay: string;
  /** The first day on staff; null when the person never started. */
  joinedDay: string | null;
  /** The monthly salary in force at the last working day (gross). */
  monthlyPaise: number;
  salaryDays: number;
  /** The pay for the month of the last working day, from the payroll rules (`PayrollService.leaverMonthPay`). */
  finalMonth: {
    month: string;
    /** That month's sheet already has the person's line: the days are not paid again here. */
    onSheet: boolean;
    earnedPaise: number;
    /**
     * Petrol allowance for that month (owner 11 Dec 2026), pro rata to the last working day. An earning line
     * of its own; never part of notice pay, leave pay or gratuity (those are worked out on the monthly pay).
     */
    petrolPaise?: number;
    paidDays: number;
    pfPaise: number;
    esiPaise: number;
    professionalTaxPaise: number;
    lwfPaise: number;
  };
  notice: { outcome: NoticeOutcome; shortfallDays: number };
  leave: { enabled: boolean; daysLeftHalves: number };
  gratuityQualifyingYears: number;
  /** What Finance enters by hand (the app keeps no incentive, bonus, advance or claim records). */
  manual: {
    incentivePaise: number;
    bonusPaise: number;
    expenseClaimsPaise: number;
    advanceRecoveryPaise: number;
    otherRecoveries: { label: string; paise: number }[];
  };
}

export interface SettlementResult {
  lines: SettlementLine[];
  earningsPaise: number;
  deductionsPaise: number;
  /** Earnings less deductions and recoveries; below zero = the person owes the company. */
  netPaise: number;
  /** The month whose pay this settlement carries, or null when that month's sheet already has it. */
  salaryMonth: string | null;
  completedYears: number;
}

export function computeSettlement(input: SettlementInput): SettlementResult {
  const monthly = assertPaise(input.monthlyPaise, 'monthlyPaise');
  const m = input.manual;
  for (const [name, value] of [['incentivePaise', m.incentivePaise], ['bonusPaise', m.bonusPaise], ['expenseClaimsPaise', m.expenseClaimsPaise], ['advanceRecoveryPaise', m.advanceRecoveryPaise]] as const) assertPaise(value, name);
  if (m.otherRecoveries.length > MAX_OTHER_RECOVERIES) throw new Error(`At most ${MAX_OTHER_RECOVERIES} other recoveries`);
  for (const r of m.otherRecoveries) assertPaise(r.paise, 'other recovery');
  const years = input.joinedDay ? completedYears(input.joinedDay, input.lastWorkingDay) : 0;
  const lines: SettlementLine[] = [];
  const fm = input.finalMonth;

  // Pay for the days on staff in the last month (or a note that the sheet already pays them).
  lines.push({
    key: 'salary_days',
    label: 'Pay for days worked in the last month',
    kind: 'earning',
    paise: fm.onSheet ? 0 : assertPaise(fm.earnedPaise, 'earnedPaise'),
    detail: fm.onSheet ? `Already on the ${fm.month} salary sheet` : `${fm.month}: ${fm.paidDays} paid days of ${input.salaryDays}`,
  });

  // Petrol for the last month (field agents), only when the month is not already on a sheet, and only when there is some.
  const petrol = fm.onSheet ? 0 : assertPaise(fm.petrolPaise ?? 0, 'petrolPaise');
  if (petrol > 0) lines.push({ key: 'petrol', label: 'Petrol allowance (last month)', kind: 'earning', paise: petrol, detail: `${fm.month}: for the days on staff` });

  // Leave pay: only when the company policy is on.
  const leavePaise = input.leave.enabled ? mulDivRound(monthly, Math.max(0, input.leave.daysLeftHalves), input.salaryDays * 2) : 0;
  lines.push({
    key: 'leave_pay',
    label: 'Unused leave',
    kind: 'earning',
    paise: leavePaise,
    detail: input.leave.enabled ? `${Math.max(0, input.leave.daysLeftHalves) / 2} days left` : 'Not paid: leave lapses every month',
  });

  const gratuity = gratuityPaise(monthly, years, input.gratuityQualifyingYears);
  lines.push({
    key: 'gratuity',
    label: 'Gratuity',
    kind: 'earning',
    paise: gratuity,
    detail: gratuity > 0 ? `${years} completed years (basic x 15 / 26 per year)` : `${years} of ${input.gratuityQualifyingYears} years needed`,
  });

  const optional: Array<[string, string, number]> = [
    ['incentive', 'Incentive due', m.incentivePaise],
    ['bonus', 'Bonus', m.bonusPaise],
    ['expense_claims', 'Expense claims', m.expenseClaimsPaise],
  ];
  for (const [key, label, paise] of optional) if (paise > 0) lines.push({ key, label, kind: 'earning', paise, detail: 'Entered by Finance' });

  // Statutory deductions: only what the payroll switches apply, and never when the sheet already took them.
  if (!fm.onSheet) {
    const statutory: Array<[string, string, number]> = [
      ['pf', 'Provident fund (PF)', fm.pfPaise],
      ['esi', 'ESI', fm.esiPaise],
      ['professional_tax', 'Professional tax', fm.professionalTaxPaise],
      ['lwf', 'Labour welfare fund (LWF)', fm.lwfPaise],
    ];
    for (const [key, label, paise] of statutory) if (paise > 0) lines.push({ key, label, kind: 'deduction', paise, detail: `On ${fm.month} pay` });
  }

  // Notice pay not served: only when the exit says "pay in lieu".
  const noticeDays = input.notice.outcome === 'pay_in_lieu' ? Math.max(0, input.notice.shortfallDays) : 0;
  const noticePaise = mulDivRound(monthly, noticeDays, NOTICE_PAY_DIVISOR_DAYS);
  if (input.notice.outcome === 'pay_in_lieu') {
    lines.push({ key: 'notice_recovery', label: 'Notice pay not served', kind: 'recovery', paise: noticePaise, detail: `${noticeDays} days not served (gross / ${NOTICE_PAY_DIVISOR_DAYS} per day)` });
  }
  if (m.advanceRecoveryPaise > 0) lines.push({ key: 'advance_recovery', label: 'Advance or loan to recover', kind: 'recovery', paise: m.advanceRecoveryPaise, detail: 'Entered by Finance' });
  m.otherRecoveries.forEach((r, i) => lines.push({ key: `other_recovery_${i + 1}`, label: r.label, kind: 'recovery', paise: r.paise, detail: 'Entered by Finance' }));

  const sum = (kinds: SettlementLineKind[]) => lines.filter((l) => kinds.includes(l.kind)).reduce((total, l) => total + l.paise, 0);
  const earningsPaise = sum(['earning']);
  const deductionsPaise = sum(['deduction', 'recovery']);
  return { lines, earningsPaise, deductionsPaise, netPaise: earningsPaise - deductionsPaise, salaryMonth: fm.onSheet ? null : fm.month, completedYears: years };
}
