import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PayrollLine, PayrollRun, PricingPolicy, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService, goLiveDayOf } from '../pricing/pricing.service';
import { AttendanceDaysService, ATTENDANCE_ROLES } from '../attendance/attendance-days.service';
import { WorkingDaysService } from '../attendance/working-days.service';
import { deductibleShortfall, isWeeklyOff } from '../attendance/day-rules';
import { dayTally } from '../attendance/leave-units';
import { NotificationService } from '../notification/notification.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { notificationLink } from '../notification/notification.constants';
import { sumPaise } from '../ceo-portal/ceo-common';
import { MonthLockService } from '../month-lock/month-lock.service';
import { assertUtrShape, assertUtrUnused, isUniqueViolation, utrUsed } from '../../common/money/utr-registry';
import { assertBankDayOpen, parsePaidOn } from './money-dates';
import { PAID_FROM, istDay, parsePaise } from './finance-rules';
import { CsvValue, rupees, toCsv } from './finance-csv';
import {
  AwayPeriod,
  STATUTORY_DEDUCTIONS,
  STATUTORY_NOTE,
  calendarDaysIn,
  canPrepareOn,
  computePay,
  holidaysOnStaff,
  isMonthKey,
  lossOfPayHalfDays,
  monthBounds,
  monthDays,
  monthLabel,
  nextMonth,
  payStartDay,
  PETROL_KIND,
  PETROL_MAX_PAISE,
  previousMonth,
  rupeesInWords,
  salaryDaysFor,
  staffWorkingDays,
} from './payroll-rules';
import { CORRECTION_LOOKBACK_MONTHS, MANUAL_NOT_NEEDED, recomputeCovers } from './payroll-window';
import { StatutoryService } from './statutory.service';
import { NO_STATUTORY, STATUTORY_KINDS, StatutoryConfig, StatutoryKind } from './statutory-rules';
import { isOwnerAccount, NOT_OWNER_ACCOUNT, OWNER_ACCOUNT_NO_ATTENDANCE } from '../staff/owner-account';

export type PayrollStatus = 'draft' | 'with_ceo' | 'returned' | 'approved' | 'paid';

/** One person's line on the salary sheet, live (draft) or frozen (prepared). */
export interface SheetRow {
  staffId: string;
  staffCode: string;
  name: string;
  role: string;
  joinedOn: string | null;
  monthlyPaise: number | null;
  salaryDays: number;
  calendarDays: number;
  workingDays: number;
  holidays: number;
  fullDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  /** Working days not on the staff (before joining, away, after leaving). */
  notEmployedDays: number;
  /** Working days on the staff with no attendance at all (not paid). */
  unmarkedDays: number;
  /** Days paid out of the 26 (halves allowed: 23.5). */
  paidDays: number;
  /** Loss of pay days from attendance (absent, unpaid leave, half days, unmarked). */
  lossOfPayDays: number;
  shortfallMinutes: number;
  basicPaise: number;
  hraPaise: number;
  specialPaise: number;
  grossPaise: number;
  /** Petrol allowance (11 Dec 2026): the monthly amount in force and what this month pays (not part of grossPaise, which is the salary). */
  petrolMonthlyPaise: number;
  petrolPaise: number;
  notEmployedPaise: number;
  lossOfPayPaise: number;
  shortfallPaise: number;
  pfPaise: number;
  esiPaise: number;
  professionalTaxPaise: number;
  lwfPaise: number;
  /** Employer contributions and the wages the returns use (not deducted from the person). */
  employerPfPaise: number;
  employerEsiPaise: number;
  employerLwfPaise: number;
  pfWagesPaise: number;
  esiWagesPaise: number;
  deductionsPaise: number;
  correctionPaise: number;
  correctionNote: string | null;
  /** A take-back larger than this month's pay (≤ 0): carried to the next sheet once approved. */
  carryForwardPaise: number;
  /** True for a line that only pays corrections to someone no longer on the staff. */
  correctionOnly: boolean;
  netPaise: number;
  line: { id: string; status: string; paidAt: string | null; utrLast4: string | null; paidFrom: string | null } | null;
}

/** One leaver's pay for the month of their last working day (`PayrollService.leaverMonthPay`). */
export interface LeaverMonthPay {
  month: string;
  /** The first day on staff, null when the person never started (nothing earned). */
  joinedDay: string | null;
  /** The monthly salary in force that month, null when none was ever set. */
  monthlyPaise: number | null;
  salaryDays: number;
  /** That month's sheet already has the person's line. */
  onSheet: boolean;
  paidDays: number;
  lossOfPayDays: number;
  earnedPaise: number;
  /** Petrol allowance for that month, pro rata to the last working day (0 when none). */
  petrolPaise: number;
  pfPaise: number;
  esiPaise: number;
  professionalTaxPaise: number;
  lwfPaise: number;
  /** Days up to the last working day whose attendance is still open (not final). */
  openDays: string[];
}

const SALARY_ROLES = ATTENDANCE_ROLES;
const ROLE_LABEL: Record<string, string> = {
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  team_lead: 'Team Lead',
  manager: 'Manager',
  finance: 'Finance',
  ceo: 'CEO',
};

interface Actor {
  id: string;
  role: string;
}

interface Person {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  createdAt: Date;
  deactivatedAt: Date | null;
  joinedOn: Date | null;
}

/** The attendance fields pay is worked out from (one row per IST day). */
interface DayLite {
  date: string;
  dayType: string;
  leaveKind: string | null;
  leaveUnpaid: boolean;
  /** A half day of leave ("first"/"second"); null on other days. */
  leaveHalf: string | null;
  /** A full leave day half paid, half unpaid. */
  leavePartUnpaid: boolean;
  /** Two half days of leave on the date: a full leave day. */
  otherLeaveRequestId: string | null;
  shortfallSeconds: number;
  makeUpSeconds: number;
}

/** A correction waiting for a sheet: stored (id) or just found by working a frozen month out again (id null). */
interface OpenCorrection {
  id: string | null;
  staffId: string;
  relatesToMonth: string;
  amountPaise: number;
  reason: string;
  source: 'recompute' | 'carry_forward' | 'manual';
  /** For a found correction: the recompute total already recorded for that person and month when it was found. */
  recordedBefore?: number;
}

/** Prepare found a waiting correction already applied on another sheet. */
export const CORRECTIONS_TAKEN = 'Someone else just prepared a salary sheet that uses the same corrections. Reload and prepare again.';

/** The largest manual correction (₹10,00,000). */
const MAX_CORRECTION_PAISE = 100_000_000;

/** Every Prepare runs under this Postgres advisory transaction lock, one at a time. */
export const PAYROLL_PREPARE_LOCK = 'laboura:payroll:prepare';

/** Another Prepare holds the lock: refused at once rather than waiting into a transaction timeout. */
export const PREPARE_BUSY = 'Someone else is preparing salaries right now. Try again in a moment.';


/** ₹1,000 or ₹1,000.50 for notes. */
const inr = (paise: number) => `₹${Math.floor(paise / 100).toLocaleString('en-IN')}${paise % 100 ? `.${String(paise % 100).padStart(2, '0')}` : ''}`;

const PERSON_SELECT = { id: true, code: true, name: true, role: true, status: true, createdAt: true, deactivatedAt: true, joinedOn: true } as const;

/** Everything about one person's month that pay is worked out from. */
interface PersonMonth {
  joinedDay: string;
  employed: string[];
  notEmployed: number;
  /** Public holidays (not on a weekly off) while on the staff: paid days. */
  holidaysOnStaff: number;
  /** Public holidays (not on a weekly off) while not on the staff: the month was not whole. */
  holidaysOffStaff: number;
  unmarked: string[];
  open: string[];
  absent: number;
  unpaidLeave: number;
  half: number;
  full: number;
  paidLeave: number;
  shortfallMinutes: number;
}

/**
 * Payroll from attendance (Phase 22 Part B, specs/phase-22.md). CEO and
 * Finance only — Managers never see anyone else's salary. Only the CEO sets
 * salaries. Finance prepares the month's sheet once the month is over and its
 * attendance is final; the CEO approves exactly the total he saw (or sends it
 * back); Finance pays each person and records the UTR; each person then
 * downloads their own payslip. Every write is audit-logged.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly days: AttendanceDaysService,
    private readonly workingDays: WorkingDaysService,
    private readonly locks: MonthLockService,
    private readonly notifications: NotificationService,
    private readonly sources: NotificationSourcesService,
    private readonly statutory: StatutoryService,
  ) {}

  private month(value: unknown): string {
    if (!isMonthKey(value)) throw new BadRequestException('month must look like 2026-10');
    return value;
  }

  // ---------------------------------------------------------------- salaries

  /** The salary in force for each person in a month: the latest row on or before it. */
  private async salariesFor(staffIds: string[], month: string): Promise<Map<string, number>> {
    if (!staffIds.length) return new Map();
    const rows = await this.prisma.staffSalary.findMany({
      where: { staffId: { in: staffIds }, effectiveFromMonth: { lte: month } },
      orderBy: [{ effectiveFromMonth: 'asc' }, { createdAt: 'asc' }],
    });
    const out = new Map<string, number>();
    for (const row of rows) out.set(row.staffId, row.monthlyPaise);
    return out;
  }

  /** The petrol allowance in force for each person in a month: the latest row on or before it (0 = stopped or none). */
  private async allowancesFor(staffIds: string[], month: string): Promise<Map<string, number>> {
    if (!staffIds.length) return new Map();
    const rows = await this.prisma.staffAllowance.findMany({
      where: { staffId: { in: staffIds }, kind: PETROL_KIND, effectiveFromMonth: { lte: month } },
      orderBy: [{ effectiveFromMonth: 'asc' }, { createdAt: 'asc' }],
    });
    const out = new Map<string, number>();
    for (const row of rows) out.set(row.staffId, row.monthlyPaise);
    return out;
  }

  /** Everyone who is paid a salary, with their current salary and its history (CEO and Finance read it). */
  async staffSalaries(now = new Date()) {
    const month = istDay(now).slice(0, 7);
    const people = await this.prisma.staff.findMany({
      // Owner accounts are paid no salary (owner decision 14 Nov).
      where: { role: { in: SALARY_ROLES }, status: { in: ['active', 'pending_invite'] }, ...NOT_OWNER_ACCOUNT },
      select: { id: true, code: true, name: true, role: true, createdAt: true, joinedOn: true },
      orderBy: { code: 'asc' },
    });
    const history = await this.prisma.staffSalary.findMany({
      where: { staffId: { in: people.map((p) => p.id) } },
      orderBy: [{ effectiveFromMonth: 'desc' }, { createdAt: 'desc' }],
    });
    const petrolHistory = await this.prisma.staffAllowance.findMany({
      where: { staffId: { in: people.map((p) => p.id) }, kind: PETROL_KIND },
      orderBy: [{ effectiveFromMonth: 'desc' }, { createdAt: 'desc' }],
    });
    const setters = await this.names([...history.map((h) => h.setByStaffId), ...petrolHistory.map((h) => h.setByStaffId)]);
    return {
      month,
      rows: people.map((p) => {
        const mine = history.filter((h) => h.staffId === p.id);
        const current = mine.find((h) => h.effectiveFromMonth <= month) ?? null;
        const upcoming = mine.find((h) => h.effectiveFromMonth > month) ?? null;
        const minePetrol = petrolHistory.filter((h) => h.staffId === p.id);
        const petrolCurrent = minePetrol.find((h) => h.effectiveFromMonth <= month) ?? null;
        const petrolUpcoming = minePetrol.find((h) => h.effectiveFromMonth > month) ?? null;
        return {
          staffId: p.id,
          staffCode: p.code,
          name: p.name,
          role: p.role,
          joinedAt: p.createdAt.toISOString(),
          joinedOn: p.joinedOn ? p.joinedOn.toISOString().slice(0, 10) : null,
          monthlyPaise: current?.monthlyPaise ?? null,
          effectiveFromMonth: current?.effectiveFromMonth ?? null,
          upcoming: upcoming ? { monthlyPaise: upcoming.monthlyPaise, effectiveFromMonth: upcoming.effectiveFromMonth } : null,
          history: mine.map((h) => ({ monthlyPaise: h.monthlyPaise, effectiveFromMonth: h.effectiveFromMonth, note: h.note, setBy: setters.get(h.setByStaffId) ?? null, setAt: h.createdAt.toISOString() })),
          // Petrol allowance (11 Dec 2026): only field agents have one; the CEO sets it, Finance reads it.
          petrolAllowed: p.role === 'field_agent',
          petrolMonthlyPaise: petrolCurrent?.monthlyPaise ?? 0,
          petrolEffectiveFromMonth: petrolCurrent?.effectiveFromMonth ?? null,
          petrolUpcoming: petrolUpcoming ? { monthlyPaise: petrolUpcoming.monthlyPaise, effectiveFromMonth: petrolUpcoming.effectiveFromMonth } : null,
          petrolHistory: minePetrol.map((h) => ({ monthlyPaise: h.monthlyPaise, effectiveFromMonth: h.effectiveFromMonth, note: h.note, setBy: setters.get(h.setByStaffId) ?? null, setAt: h.createdAt.toISOString() })),
        };
      }),
    };
  }

  /** Only the CEO sets or changes a salary (owner decision 11 Nov), from a month onwards. */
  async setSalary(staffId: string, input: { monthlyPaise?: unknown; effectiveFromMonth?: unknown; note?: unknown }, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO sets or changes salaries');
    return this.writeSalary(staffId, input, actor);
  }

  /**
   * A new joiner's first salary (owner decision 12 Dec 2026): the CEO or HR, and only while the person has no salary row
   * at all. HR can never change an existing employee's pay; that stays `setSalary`, CEO only. Same whole-rupee,
   * month-lock and approved-run checks as `setSalary`; the audit row names the real actor.
   */
  async setStartingSalary(staffId: string, input: { monthlyPaise?: unknown; effectiveFromMonth?: unknown; note?: unknown }, actor: Actor) {
    if (actor.role !== 'ceo' && actor.role !== 'hr') throw new ForbiddenException('Only the CEO or HR sets a joiner\'s starting salary');
    const existing = await this.prisma.staffSalary.findFirst({ where: { staffId }, select: { id: true } });
    if (existing) throw new ConflictException('This person already has a salary. Only the CEO changes it, on the pay screen');
    return this.writeSalary(staffId, input, actor);
  }

  private async writeSalary(staffId: string, input: { monthlyPaise?: unknown; effectiveFromMonth?: unknown; note?: unknown }, actor: Actor) {
    const effectiveFromMonth = this.month(input.effectiveFromMonth);
    let monthlyPaise: number;
    try {
      monthlyPaise = parsePaise(input.monthlyPaise, 'monthlyPaise');
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (monthlyPaise % 100 !== 0) throw new BadRequestException('A monthly salary is a whole number of rupees');
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 200) : null;
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, role: true, isOwnerAccount: true } });
    if (!staff || !SALARY_ROLES.includes(staff.role)) throw new NotFoundException('No staff member on the salary sheet with that id');
    if (isOwnerAccount(staff)) throw new BadRequestException(OWNER_ACCOUNT_NO_ATTENDANCE);
    await this.locks.assertOpen(effectiveFromMonth, 'salaries from that month');
    const frozen = await this.prisma.payrollRun.findFirst({
      where: { month: { gte: effectiveFromMonth }, status: { in: ['approved', 'paid'] }, lines: { some: { staffId } } },
      select: { month: true },
    });
    if (frozen) {
      throw new BadRequestException(`${monthLabel(frozen.month)} pay is already approved by the CEO. Set the new salary from ${monthLabel(nextMonth(frozen.month))}.`);
    }
    const before = (await this.salariesFor([staffId], effectiveFromMonth)).get(staffId) ?? null;
    const row = await this.prisma.staffSalary.create({ data: { staffId, monthlyPaise, effectiveFromMonth, note, setByStaffId: actor.id } });
    await this.audit.log({
      actorId: actor.id,
      action: 'staff_salary.set',
      entityType: 'StaffSalary',
      entityCode: staff.code,
      before: { monthlyPaise: before },
      after: { monthlyPaise, effectiveFromMonth },
      changedFields: ['monthlyPaise', 'effectiveFromMonth'],
      reason: note ?? undefined,
    });
    return row;
  }

  /**
   * Only the CEO sets a field agent's petrol allowance (owner decision 11 Dec 2026), from a month onwards: a fixed
   * monthly amount in whole rupees (0 stops it). Same locks as a salary: a closed month, or a month already approved
   * for this person, cannot be changed. Every change is a new row; the history is kept.
   */
  async setAllowance(staffId: string, input: { monthlyPaise?: unknown; effectiveFromMonth?: unknown; note?: unknown }, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO sets or changes the petrol allowance');
    const effectiveFromMonth = this.month(input.effectiveFromMonth);
    let monthlyPaise: number;
    try {
      monthlyPaise = parsePaise(input.monthlyPaise, 'monthlyPaise');
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (monthlyPaise % 100 !== 0) throw new BadRequestException('The petrol allowance is a whole number of rupees');
    if (monthlyPaise > PETROL_MAX_PAISE) throw new BadRequestException(`The petrol allowance is at most ₹${(PETROL_MAX_PAISE / 100).toLocaleString('en-IN')} a month`);
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 200) : null;
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, role: true, isOwnerAccount: true } });
    if (!staff || !SALARY_ROLES.includes(staff.role)) throw new NotFoundException('No staff member on the salary sheet with that id');
    if (isOwnerAccount(staff)) throw new BadRequestException(OWNER_ACCOUNT_NO_ATTENDANCE);
    if (staff.role !== 'field_agent') throw new BadRequestException('The petrol allowance is only for field agents');
    await this.locks.assertOpen(effectiveFromMonth, 'the petrol allowance from that month');
    const frozen = await this.prisma.payrollRun.findFirst({
      where: { month: { gte: effectiveFromMonth }, status: { in: ['approved', 'paid'] }, lines: { some: { staffId } } },
      select: { month: true },
    });
    if (frozen) {
      throw new BadRequestException(`${monthLabel(frozen.month)} pay is already approved by the CEO. Set the petrol allowance from ${monthLabel(nextMonth(frozen.month))}.`);
    }
    const before = (await this.allowancesFor([staffId], effectiveFromMonth)).get(staffId) ?? null;
    const row = await this.prisma.staffAllowance.create({ data: { staffId, kind: PETROL_KIND, monthlyPaise, effectiveFromMonth, note, setByStaffId: actor.id } });
    await this.audit.log({
      actorId: actor.id,
      action: 'staff_allowance.set',
      entityType: 'StaffAllowance',
      entityCode: staff.code,
      before: { monthlyPaise: before },
      after: { monthlyPaise, effectiveFromMonth },
      changedFields: ['monthlyPaise', 'effectiveFromMonth'],
      reason: note ?? undefined,
    });
    return row;
  }

  // ------------------------------------------------------- manual corrections

  /**
   * The CEO adds a manual pay correction (only the CEO sets pay): + pays back,
   * − takes back, for an earlier month, with a reason. It waits as a
   * PayrollCorrection (source manual) and the next prepared sheet picks it up
   * like any other. Only for a person and month the recompute does not cover
   * (beyond the 12-month window, or no line with pay on that month's frozen
   * sheet, e.g. a joining date moved back), so nothing is ever paid twice.
   */
  async addCorrection(input: { staffId?: unknown; relatesToMonth?: unknown; amountPaise?: unknown; reason?: unknown }, actor: Actor, now = new Date()) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO adds a pay correction');
    const relatesToMonth = this.month(input.relatesToMonth);
    if (relatesToMonth >= istDay(now).slice(0, 7)) throw new BadRequestException('A correction is for an earlier month: this month is still worked out from attendance');
    const amountPaise = input.amountPaise;
    if (typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise === 0) {
      throw new BadRequestException('amountPaise is a whole number of paise: + to pay back, − to take back, never 0');
    }
    if (Math.abs(amountPaise) > MAX_CORRECTION_PAISE) throw new BadRequestException('A correction is at most ₹10,00,000');
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 300) : '';
    if (!reason) throw new BadRequestException('Write the reason for the correction');
    const staffId = typeof input.staffId === 'string' ? input.staffId : '';
    const staff = staffId ? await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, name: true, role: true, isOwnerAccount: true } }) : null;
    if (!staff || !SALARY_ROLES.includes(staff.role)) throw new NotFoundException('No staff member on the salary sheet with that id');
    // Owner accounts get no salary of any kind (owner decision 14 Nov).
    if (isOwnerAccount(staff)) throw new BadRequestException(OWNER_ACCOUNT_NO_ATTENDANCE);
    // Only for what payroll can't see by itself (a month beyond the window, or a month whose sheet
    // has no line for the person): anything else the recompute already pays, so it would be paid twice.
    if (await recomputeCovers(this.prisma, staff.id, relatesToMonth)) throw new BadRequestException(MANUAL_NOT_NEEDED);
    const row = await this.prisma.payrollCorrection.create({ data: { staffId: staff.id, relatesToMonth, amountPaise, reason, source: 'manual', createdByStaffId: actor.id } });
    await this.audit.log({
      actorId: actor.id,
      action: 'payroll.correction_added',
      entityType: 'PayrollCorrection',
      entityCode: staff.code,
      after: { relatesToMonth, amountPaise, source: 'manual' },
      changedFields: ['amountPaise'],
      reason,
    });
    return (await this.correctionViews([row]))[0];
  }

  /** Corrections waiting for the next sheet, or already applied on one (CEO and Finance), newest first. */
  async corrections(statusValue: unknown) {
    const status = statusValue === undefined || statusValue === '' || statusValue === 'waiting' ? 'waiting' : statusValue === 'applied' ? 'applied' : null;
    if (!status) throw new BadRequestException('status is waiting or applied');
    const rows = await this.prisma.payrollCorrection.findMany({
      where: { appliedRunId: status === 'waiting' ? null : { not: null } },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
    return { status, rows: await this.correctionViews(rows) };
  }

  private async correctionViews(rows: Array<{ id: string; staffId: string; relatesToMonth: string; amountPaise: number; reason: string; source: string; appliedMonth: string | null; createdByStaffId: string | null; createdAt: Date }>) {
    const people = rows.length ? await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.staffId))] } }, select: { id: true, code: true, name: true } }) : [];
    const creators = await this.names(rows.map((r) => r.createdByStaffId));
    return rows.map((r) => {
      const person = people.find((p) => p.id === r.staffId);
      return {
        id: r.id,
        staffId: r.staffId,
        staffCode: person?.code ?? null,
        name: person?.name ?? null,
        relatesToMonth: r.relatesToMonth,
        amountPaise: r.amountPaise,
        reason: r.reason,
        source: r.source,
        createdBy: r.createdByStaffId ? (creators.get(r.createdByStaffId) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
        appliedMonth: r.appliedMonth,
      };
    });
  }

  // ------------------------------------------------------------- the sheet

  /** Joining day: the date the CEO entered, else the first login. Null = never started. */
  private async joinedDays(people: Person[]): Promise<Map<string, string>> {
    const ids = people.filter((p) => !p.joinedOn).map((p) => p.id);
    const [firstDays, firstSessions] = ids.length
      ? await Promise.all([
          this.prisma.attendanceDay.groupBy({ by: ['staffId'], where: { staffId: { in: ids }, loginAt: { not: null } }, _min: { loginAt: true } }),
          this.prisma.staffSession.groupBy({ by: ['staffId'], where: { staffId: { in: ids } }, _min: { createdAt: true } }),
        ])
      : [[], []];
    const out = new Map<string, string>();
    for (const p of people) {
      if (p.joinedOn) {
        out.set(p.id, p.joinedOn.toISOString().slice(0, 10));
        continue;
      }
      const candidates = [firstDays.find((g) => g.staffId === p.id)?._min.loginAt, firstSessions.find((g) => g.staffId === p.id)?._min.createdAt].filter((d): d is Date => Boolean(d));
      if (candidates.length) out.set(p.id, istDay(new Date(Math.min(...candidates.map((d) => d.getTime())))));
    }
    return out;
  }

  /** Periods away (deactivated), as IST days. A deactivated account with no recorded period is away from its leaving day. */
  private async awayPeriods(people: Person[]): Promise<Map<string, AwayPeriod[]>> {
    const rows = people.length ? await this.prisma.staffAwayPeriod.findMany({ where: { staffId: { in: people.map((p) => p.id) } } }) : [];
    const out = new Map<string, AwayPeriod[]>();
    for (const p of people) {
      const mine = rows.filter((r) => r.staffId === p.id).map((r) => ({ leftDay: istDay(r.leftAt), returnedDay: r.returnedAt ? istDay(r.returnedAt) : null }));
      if (p.status === 'deactivated' && p.deactivatedAt && !mine.some((m) => m.returnedDay === null)) mine.push({ leftDay: istDay(p.deactivatedAt), returnedDay: null });
      out.set(p.id, mine);
    }
    return out;
  }

  /**
   * Everyone who could be on a month's sheet (attendance roles, invite
   * accepted or not). BUG-FIN-06: a new joiner is a login HR or the CEO
   * already created (`Staff` only exists from `create-login` onward), so a
   * `pending_invite` account (not yet signed in for the first time) is a
   * real person who may already be owed pay — never filtered out here just
   * because they have no attendance yet. `draft()` below already copes with
   * nothing to show for the days before they signed in (unmarked, so no pay
   * for those days) without needing them excluded as a row entirely.
   */
  private async candidates(month: string): Promise<Person[]> {
    const { to } = monthBounds(month);
    return this.prisma.staff.findMany({
      // Owner accounts are never on the salary sheet (owner decision 14 Nov).
      where: { role: { in: SALARY_ROLES }, ...NOT_OWNER_ACCOUNT, OR: [{ joinedOn: { lte: new Date(`${monthDays(month).last}T00:00:00.000Z`) } }, { joinedOn: null, createdAt: { lte: to } }] },
      select: PERSON_SELECT,
      orderBy: { code: 'asc' },
    });
  }

  /**
   * The month's working days. Today's Settings by default; given weekly offs
   * (the live draft passes today's, a frozen month those kept on its sheet)
   * they are used instead, so a later Settings change never looks like a
   * correction. Holidays are today's list (a holiday added or removed later
   * is a real correction).
   */
  private async workingDayKeys(month: string, weeklyOffDays?: number[]): Promise<{ working: string[]; holidays: number; holidayDays: string[] }> {
    if (!weeklyOffDays) {
      const calendar = await this.workingDays.calendar(new Date(`${monthDays(month).first}T00:00:00.000Z`), new Date(`${monthDays(month).last}T00:00:00.000Z`));
      const holidayDays = calendar.holidays.map((h) => h.date.toISOString().slice(0, 10));
      return { working: calendar.workingDates.map((d) => d.toISOString().slice(0, 10)), holidays: holidayDays.length, holidayDays };
    }
    const from = new Date(`${monthDays(month).first}T00:00:00.000Z`);
    const to = new Date(`${monthDays(month).last}T00:00:00.000Z`);
    const holidays = new Set((await this.prisma.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } })).map((h) => h.date.getTime()));
    const working: string[] = [];
    const holidayDays: string[] = [];
    for (let at = from.getTime(); at <= to.getTime(); at += 24 * 3600_000) {
      const date = new Date(at);
      if (isWeeklyOff(date, weeklyOffDays)) continue;
      if (holidays.has(at)) holidayDays.push(date.toISOString().slice(0, 10));
      else working.push(date.toISOString().slice(0, 10));
    }
    return { working, holidays: holidayDays.length, holidayDays };
  }

  /**
   * The weekly offs and full-day minutes a sheet was worked out with: kept on
   * the sheet at Prepare; for a sheet prepared before they were kept, the
   * Settings version in force when it was prepared.
   */
  private async rulesOf(run: PayrollRun): Promise<{ weeklyOffDays: number[]; fullDayMinutes: number }> {
    if (run.fullDayMinutes !== null) return { weeklyOffDays: run.weeklyOffDays, fullDayMinutes: Math.max(1, run.fullDayMinutes) };
    const policy = await this.policyAt(run.preparedAt);
    return { weeklyOffDays: policy.weeklyOffDays, fullDayMinutes: Math.max(1, Math.round(policy.productionHoursFullDay * 60)) };
  }

  /** The Settings a sheet was worked out with: the version in force when it was prepared. */
  private async policyAt(at: Date): Promise<PricingPolicy> {
    return (await this.prisma.pricingPolicy.findFirst({ where: { effectiveFrom: { lte: at } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] })) ?? this.pricing.current();
  }

  /** Attendance of several people for a month, in one query. */
  private async attendanceFor(staffIds: string[], month: string): Promise<Map<string, DayLite[]>> {
    const out = new Map<string, DayLite[]>(staffIds.map((id) => [id, []]));
    if (!staffIds.length) return out;
    const rows = await this.prisma.attendanceDay.findMany({
      where: { staffId: { in: staffIds }, date: { gte: new Date(`${monthDays(month).first}T00:00:00.000Z`), lte: new Date(`${monthDays(month).last}T00:00:00.000Z`) } },
      select: { staffId: true, date: true, dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true, shortfallSeconds: true, makeUpSeconds: true },
    });
    for (const r of rows) out.get(r.staffId)?.push({ date: r.date.toISOString().slice(0, 10), dayType: r.dayType, leaveKind: r.leaveKind, leaveUnpaid: r.leaveUnpaid, leaveHalf: r.leaveHalf, leavePartUnpaid: r.leavePartUnpaid, otherLeaveRequestId: r.otherLeaveRequestId, shortfallSeconds: r.shortfallSeconds, makeUpSeconds: r.makeUpSeconds });
    return out;
  }

  /**
   * One person's month from attendance: working days on the staff, and on
   * those days absent, unpaid leave, half days and days with no attendance at
   * all (not paid). Days on weekly offs and holidays never cost pay. `upTo`
   * leaves out days not yet over (a live draft of the running month).
   */
  private personMonth(days: DayLite[], joinedDay: string, away: AwayPeriod[], working: string[], holidayDays: string[], upTo: string, goLiveDay: string | null): PersonMonth {
    // Counted from the later of joining and go-live: days before go-live are not on staff (never absent).
    const startDay = payStartDay(joinedDay, goLiveDay);
    const byDay = new Map(days.filter((d) => d.date >= startDay).map((d) => [d.date, d]));
    const closed = days.filter((d) => d.dayType !== 'open' && d.date >= startDay);
    const shortfallSeconds = deductibleShortfall(sumPaise(closed.map((d) => d.shortfallSeconds)), sumPaise(closed.map((d) => d.makeUpSeconds)));
    const { employed, notEmployed } = staffWorkingDays(working, startDay, away);
    const onStaffHolidays = holidaysOnStaff(holidayDays, startDay, away);
    const m: PersonMonth = { joinedDay, employed, notEmployed, holidaysOnStaff: onStaffHolidays, holidaysOffStaff: holidayDays.length - onStaffHolidays, unmarked: [], open: [], absent: 0, unpaidLeave: 0, half: 0, full: 0, paidLeave: 0, shortfallMinutes: Math.floor(shortfallSeconds / 60) };
    for (const day of employed) {
      if (day > upTo) continue;
      const row = byDay.get(day);
      if (!row) m.unmarked.push(day);
      else if (row.dayType === 'open') m.open.push(day);
      else {
        // Whole and half days (owner decision 12 Nov: half-day leave). A half
        // day of leave is half leave (paid, or unpaid = half a day's loss of
        // pay) and a working half (worked, or absent = half a day's loss of pay).
        const tally = dayTally(row);
        m.full += tally.fullHalves / 2;
        m.half += tally.halfDays;
        m.absent += tally.absentHalves / 2;
        m.paidLeave += tally.paidLeaveHalves / 2;
        m.unpaidLeave += tally.unpaidLeaveHalves / 2;
      }
    }
    return m;
  }

  private rowFor(person: Person, month: string, monthly: number | null, pm: PersonMonth, salaryDays: number, fullDayMinutes: number, working: string[], holidays: number, correction: { paise: number; note: string | null }, statutory: StatutoryConfig = NO_STATUTORY, petrol: { monthlyPaise: number; inStatutoryWages: boolean } = { monthlyPaise: 0, inStatutoryWages: false }): SheetRow {
    const lopHalf = lossOfPayHalfDays({ absentDays: pm.absent, unpaidLeaveDays: pm.unpaidLeave, halfDays: pm.half, unmarkedDays: pm.unmarked.length });
    const pay = computePay({
      monthlyPaise: monthly ?? 0,
      salaryDays,
      employedWorkingDays: pm.employed.length,
      notEmployedWorkingDays: pm.notEmployed,
      holidaysOnStaff: pm.holidaysOnStaff,
      holidaysOffStaff: pm.holidaysOffStaff,
      lossOfPayHalfDays: lopHalf,
      shortfallMinutes: pm.shortfallMinutes,
      fullDayMinutes,
      correctionPaise: correction.paise,
      month,
      statutory,
      petrolMonthlyPaise: petrol.monthlyPaise,
      petrolInStatutoryWages: petrol.inStatutoryWages,
    });
    return {
      staffId: person.id,
      staffCode: person.code,
      name: person.name,
      role: person.role,
      joinedOn: pm.joinedDay,
      monthlyPaise: monthly,
      salaryDays,
      calendarDays: calendarDaysIn(month),
      workingDays: working.length,
      holidays,
      fullDays: pm.full,
      halfDays: pm.half,
      paidLeaveDays: pm.paidLeave,
      unpaidLeaveDays: pm.unpaidLeave,
      absentDays: pm.absent,
      notEmployedDays: pm.notEmployed,
      unmarkedDays: pm.unmarked.length,
      paidDays: pay.paidHalfDays / 2,
      lossOfPayDays: pay.lossOfPayHalfDays / 2,
      shortfallMinutes: pm.shortfallMinutes,
      basicPaise: pay.basicPaise,
      hraPaise: pay.hraPaise,
      specialPaise: pay.specialPaise,
      grossPaise: pay.grossPaise,
      petrolMonthlyPaise: petrol.monthlyPaise,
      petrolPaise: pay.petrolPaise,
      notEmployedPaise: pay.notEmployedPaise,
      lossOfPayPaise: pay.lossOfPayPaise,
      shortfallPaise: pay.shortfallPaise,
      pfPaise: pay.pfPaise,
      esiPaise: pay.esiPaise,
      professionalTaxPaise: pay.professionalTaxPaise,
      lwfPaise: pay.lwfPaise,
      employerPfPaise: pay.employerPfPaise,
      employerEsiPaise: pay.employerEsiPaise,
      employerLwfPaise: pay.employerLwfPaise,
      pfWagesPaise: pay.pfWagesPaise,
      esiWagesPaise: pay.esiWagesPaise,
      deductionsPaise: pay.deductionsPaise,
      correctionPaise: pay.correctionPaise,
      correctionNote: correction.note,
      carryForwardPaise: pay.carryForwardPaise,
      correctionOnly: false,
      netPaise: pay.netPaise,
      line: null,
    };
  }

  /**
   * Corrections waiting for a sheet of `month` (owner decisions 11 Nov,
   * re-check 12 Nov): every stored correction not yet applied, whatever month
   * it relates to — also those on a sheet the CEO sent back, or on this
   * month's own sheet while it is worked out again. `runIds` are the sheets
   * they may be taken from (besides none): Prepare claims a row only if it is
   * still on one of them, so two sheets prepared at once never share one.
   */
  private async storedCorrections(month: string, ownRunId: string | null): Promise<{ rows: OpenCorrection[]; runIds: string[] }> {
    const returned = (await this.prisma.payrollRun.findMany({ where: { status: 'returned' }, select: { id: true } })).map((r) => r.id);
    const runIds = [...new Set([...returned, ...(ownRunId ? [ownRunId] : [])])];
    const rows = await this.prisma.payrollCorrection.findMany({
      where: { relatesToMonth: { lt: month }, OR: [{ appliedRunId: null }, ...(runIds.length ? [{ appliedRunId: { in: runIds } }] : [])] },
      orderBy: [{ relatesToMonth: 'asc' }, { createdAt: 'asc' }],
    });
    return {
      rows: rows.map((r) => ({ id: r.id, staffId: r.staffId, relatesToMonth: r.relatesToMonth, amountPaise: r.amountPaise, reason: r.reason, source: r.source === 'carry_forward' || r.source === 'manual' ? r.source : 'recompute' })),
      runIds,
    };
  }

  /**
   * Works out again every approved month of the last year from today's
   * holidays and attendance, with that sheet's own frozen salary days and the
   * weekly offs and full-day minutes kept on it at Prepare (so a Settings
   * change, even a back-dated version, never looks like a correction), and returns what is owed either way that is not
   * already recorded. The approved sheet itself never changes.
   */
  private async foundCorrections(month: string): Promise<OpenCorrection[]> {
    let earliest = month;
    for (let i = 0; i < CORRECTION_LOOKBACK_MONTHS; i += 1) earliest = previousMonth(earliest);
    const runs = await this.prisma.payrollRun.findMany({ where: { month: { lt: month, gte: earliest }, status: { in: ['approved', 'paid'] } }, include: { lines: true }, orderBy: { month: 'asc' } });
    const lines = runs.flatMap((r) => r.lines.filter((l) => l.monthlyPaise > 0));
    if (!lines.length) return [];
    const staffIds = [...new Set(lines.map((l) => l.staffId))];
    const people = await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: PERSON_SELECT });
    const [joined, away] = await Promise.all([this.joinedDays(people), this.awayPeriods(people)]);
    const recorded = await this.prisma.payrollCorrection.groupBy({
      by: ['staffId', 'relatesToMonth'],
      where: { source: 'recompute', staffId: { in: staffIds }, relatesToMonth: { in: runs.map((r) => r.month) } },
      _sum: { amountPaise: true },
    });
    const already = (staffId: string, m: string) => recorded.find((g) => g.staffId === staffId && g.relatesToMonth === m)?._sum.amountPaise ?? 0;
    const out: OpenCorrection[] = [];
    for (const run of runs) {
      const { weeklyOffDays, fullDayMinutes } = await this.rulesOf(run);
      const { working, holidayDays } = await this.workingDayKeys(run.month, weeklyOffDays);
      const mine = run.lines.filter((l) => l.monthlyPaise > 0);
      const attendance = await this.attendanceFor(mine.map((l) => l.staffId), run.month);
      for (const line of mine) {
        const joinedDay = joined.get(line.staffId);
        if (!joinedDay) continue;
        // The go-live date the sheet was prepared with (kept on it), never today's: a later
        // Settings change can never rewrite a paid month.
        const pm = this.personMonth(attendance.get(line.staffId) ?? [], joinedDay, away.get(line.staffId) ?? [], working, holidayDays, monthDays(run.month).last, run.goLiveDay ?? null);
        const again = computePay({
          monthlyPaise: line.monthlyPaise,
          salaryDays: line.salaryDays,
          employedWorkingDays: pm.employed.length,
          notEmployedWorkingDays: pm.notEmployed,
          holidaysOnStaff: pm.holidaysOnStaff,
          holidaysOffStaff: pm.holidaysOffStaff,
          lossOfPayHalfDays: lossOfPayHalfDays({ absentDays: pm.absent, unpaidLeaveDays: pm.unpaidLeave, halfDays: pm.half, unmarkedDays: pm.unmarked.length }),
          shortfallMinutes: pm.shortfallMinutes,
          fullDayMinutes,
          // Petrol is frozen on the line: only a change in the days on staff (a joining date moved) can change it,
          // never an absence, so an attendance change alone never makes a petrol correction.
          petrolMonthlyPaise: line.petrolMonthlyPaise ?? 0,
        });
        const frozen = line.notEmployedPaise + line.lossOfPayPaise + line.shortfallPaise;
        const now = again.notEmployedPaise + again.lossOfPayPaise + again.shortfallPaise;
        const amountPaise = frozen - now - already(line.staffId, run.month) + (again.petrolPaise - (line.petrolPaise ?? 0));
        if (amountPaise === 0) continue;
        out.push({
          id: null,
          staffId: line.staffId,
          relatesToMonth: run.month,
          amountPaise,
          source: 'recompute',
          reason: `${monthLabel(run.month)}: a holiday or attendance changed after that month's pay was approved`,
          recordedBefore: already(line.staffId, run.month),
        });
      }
    }
    return out;
  }

  private correctionNote(list: OpenCorrection[]): string | null {
    if (!list.length) return null;
    return list
      .map(
        (c) =>
          `${c.amountPaise > 0 ? 'Paid back' : 'Taken back'} ${inr(Math.abs(c.amountPaise))} for ${monthLabel(c.relatesToMonth)}${
            c.source === 'carry_forward' ? ' (carried forward: larger than that month\'s pay)' : c.source === 'manual' ? ` (manual correction: ${c.reason})` : ' (a holiday or attendance changed after it was approved)'
          }`,
      )
      .join('; ')
      .slice(0, 1000);
  }

  /** A line that only pays what is owed to someone no longer on the staff, so it goes through Finance like any salary. */
  private correctionOnlyRow(person: Person, month: string, working: string[], holidays: number, salaryDays: number, paise: number, note: string | null): SheetRow {
    return {
      staffId: person.id,
      staffCode: person.code,
      name: person.name,
      role: person.role,
      joinedOn: person.joinedOn ? person.joinedOn.toISOString().slice(0, 10) : null,
      monthlyPaise: 0,
      salaryDays,
      calendarDays: calendarDaysIn(month),
      workingDays: working.length,
      holidays,
      fullDays: 0,
      halfDays: 0,
      paidLeaveDays: 0,
      unpaidLeaveDays: 0,
      absentDays: 0,
      notEmployedDays: working.length,
      unmarkedDays: 0,
      paidDays: 0,
      lossOfPayDays: 0,
      shortfallMinutes: 0,
      basicPaise: 0,
      hraPaise: 0,
      specialPaise: 0,
      grossPaise: 0,
      petrolMonthlyPaise: 0,
      petrolPaise: 0,
      notEmployedPaise: 0,
      lossOfPayPaise: 0,
      shortfallPaise: 0,
      pfPaise: 0,
      esiPaise: 0,
      professionalTaxPaise: 0,
      lwfPaise: 0,
      employerPfPaise: 0,
      employerEsiPaise: 0,
      employerLwfPaise: 0,
      pfWagesPaise: 0,
      esiWagesPaise: 0,
      deductionsPaise: 0,
      correctionPaise: paise,
      correctionNote: note ? `No longer on the staff. ${note}` : 'No longer on the staff',
      carryForwardPaise: 0,
      correctionOnly: true,
      netPaise: paise,
      line: null,
    };
  }

  /** Works out the month's sheet from attendance, the salaries in force and the corrections waiting. */
  async draft(
    month: string,
    now = new Date(),
    ownRunId: string | null = null,
  ): Promise<{
    rows: SheetRow[];
    missingSalary: { staffId: string; staffCode: string; name: string }[];
    openDays: { name: string; days: string[] }[];
    salaryDays: number;
    corrections: OpenCorrection[];
    correctionRunIds: string[];
    rules: { weeklyOffDays: number[]; fullDayMinutes: number; goLiveDay: string | null };
    /** The statutory deductions in force for the month (kinds switched on with numbers set). */
    statutoryApplied: StatutoryKind[];
    /** Petrol counts in PF and ESI wages (the CEO's switch, today). */
    petrolInStatutoryWages: boolean;
  }> {
    const policy = await this.pricing.current();
    const salaryDays = salaryDaysFor(policy.payrollSalaryDays);
    const fullDayMinutes = Math.max(1, Math.round(policy.productionHoursFullDay * 60));
    const weeklyOffDays = [...policy.weeklyOffDays];
    const { working, holidays, holidayDays } = await this.workingDayKeys(month, weeklyOffDays);
    const statutoryConfig = await this.statutory.configFor(month);
    const petrolInWages = await this.statutory.petrolInWages();
    const yesterday = istDay(new Date(now.getTime() - 24 * 3600_000));
    const upTo = monthDays(month).last < yesterday ? monthDays(month).last : yesterday;
    // A leaver whose final settlement already carries this month's pay is left off the sheet (HR wave 4):
    // the settlement pays those days, so the sheet never pays them a second time.
    const settledElsewhere = await this.settlementCarries(month);
    const people = (await this.candidates(month)).filter((p) => !settledElsewhere.has(p.id));
    const [joined, away] = await Promise.all([this.joinedDays(people), this.awayPeriods(people)]);
    const salaries = await this.salariesFor(people.map((p) => p.id), month);
    const petrols = await this.allowancesFor(people.map((p) => p.id), month);
    const attendance = await this.attendanceFor(people.map((p) => p.id), month);
    const stored = await this.storedCorrections(month, ownRunId);
    const corrections = [...stored.rows, ...(await this.foundCorrections(month))];
    const correctionsOf = (staffId: string) => corrections.filter((c) => c.staffId === staffId);
    const rows: SheetRow[] = [];
    const missingSalary: { staffId: string; staffCode: string; name: string }[] = [];
    const openDays: { name: string; days: string[] }[] = [];
    for (const person of people) {
      const joinedDay = joined.get(person.id);
      if (!joinedDay) continue;
      const pm = this.personMonth(attendance.get(person.id) ?? [], joinedDay, away.get(person.id) ?? [], working, holidayDays, upTo, goLiveDayOf(policy));
      if (pm.employed.length === 0) continue;
      const monthly = salaries.get(person.id) ?? null;
      if (monthly === null) missingSalary.push({ staffId: person.id, staffCode: person.code, name: person.name });
      if (pm.open.length) openDays.push({ name: `${person.name} (${person.code})`, days: pm.open });
      const mine = correctionsOf(person.id);
      rows.push(this.rowFor(person, month, monthly, pm, salaryDays, fullDayMinutes, working, holidays, { paise: sumPaise(mine.map((c) => c.amountPaise)), note: this.correctionNote(mine) }, statutoryConfig, { monthlyPaise: petrols.get(person.id) ?? 0, inStatutoryWages: petrolInWages }));
    }
    // People no longer on the staff who are owed money: a line of its own.
    const onSheet = new Set(rows.map((r) => r.staffId));
    const owedIds = [...new Set(corrections.filter((c) => !onSheet.has(c.staffId)).map((c) => c.staffId))].filter((id) => sumPaise(correctionsOf(id).map((c) => c.amountPaise)) > 0);
    if (owedIds.length) {
      const leavers = await this.prisma.staff.findMany({ where: { id: { in: owedIds } }, select: PERSON_SELECT, orderBy: { code: 'asc' } });
      for (const person of leavers) {
        const mine = correctionsOf(person.id);
        rows.push(this.correctionOnlyRow(person, month, working, holidays, salaryDays, sumPaise(mine.map((c) => c.amountPaise)), this.correctionNote(mine)));
      }
    }
    rows.sort((a, b) => a.staffCode.localeCompare(b.staffCode));
    return { rows, missingSalary, openDays, salaryDays, corrections, correctionRunIds: stored.runIds, rules: { weeklyOffDays, fullDayMinutes, goLiveDay: goLiveDayOf(policy) }, statutoryApplied: STATUTORY_KINDS.filter((k) => statutoryConfig[k] !== null), petrolInStatutoryWages: petrolInWages };
  }

  /** People whose final settlement carries the pay of this month (HR wave 4): they are not on the month's sheet. */
  private async settlementCarries(month: string): Promise<Set<string>> {
    const rows = await this.prisma.staffSettlement.findMany({ where: { salaryMonth: month }, select: { staffId: true } });
    return new Set(rows.map((r) => r.staffId));
  }

  /**
   * One leaver's pay for the month of their last working day, worked out exactly as the salary sheet works it
   * out (same days, same loss of pay, same statutory switches) with the person counted as on the staff up to and
   * including the last working day, whether or not the account has been closed yet. Used by the final
   * settlement (HR wave 4); it writes nothing. `onSheet` says that month's sheet already has the person's line,
   * so the settlement must not pay those days again.
   */
  async leaverMonthPay(staffId: string, lastDay: string, now: Date): Promise<LeaverMonthPay> {
    const month = lastDay.slice(0, 7);
    const person = await this.prisma.staff.findUnique({ where: { id: staffId }, select: PERSON_SELECT });
    if (!person) throw new NotFoundException('Staff member not found');
    const policy = await this.pricing.current();
    const salaryDays = salaryDaysFor(policy.payrollSalaryDays);
    const fullDayMinutes = Math.max(1, Math.round(policy.productionHoursFullDay * 60));
    const { working, holidays, holidayDays } = await this.workingDayKeys(month, [...policy.weeklyOffDays]);
    const statutoryConfig = await this.statutory.configFor(month);
    const petrolInWages = await this.statutory.petrolInWages();
    const petrolMonthly = (await this.allowancesFor([person.id], month)).get(person.id) ?? 0;
    const monthly = (await this.salariesFor([person.id], month)).get(person.id) ?? null;
    const onSheet = Boolean(await this.prisma.payrollLine.findFirst({ where: { staffId: person.id, run: { month } }, select: { id: true } }));
    const [joined, away] = await Promise.all([this.joinedDays([person]), this.awayPeriods([person])]);
    const joinedDay = joined.get(person.id) ?? null;
    const base = { month, joinedDay, monthlyPaise: monthly, salaryDays, onSheet, paidDays: 0, lossOfPayDays: 0, earnedPaise: 0, petrolPaise: 0, pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, lwfPaise: 0, openDays: [] as string[] };
    if (!joinedDay || monthly === null) return base;
    // The days after the last working day are away, whatever the account says (it may still be open).
    const awayFromLastDay: AwayPeriod[] = [...(away.get(person.id) ?? []), { leftDay: lastDay, returnedDay: null }];
    const attendance = await this.attendanceFor([person.id], month);
    const yesterday = istDay(new Date(now.getTime() - 24 * 3600_000));
    const upTo = lastDay < yesterday ? lastDay : yesterday;
    const pm = this.personMonth(attendance.get(person.id) ?? [], joinedDay, awayFromLastDay, working, holidayDays, upTo, goLiveDayOf(policy));
    if (pm.employed.length === 0) return { ...base, joinedDay, openDays: pm.open };
    const row = this.rowFor(person, month, monthly, pm, salaryDays, fullDayMinutes, working, holidays, { paise: 0, note: null }, statutoryConfig, { monthlyPaise: petrolMonthly, inStatutoryWages: petrolInWages });
    return {
      ...base,
      paidDays: row.paidDays,
      lossOfPayDays: row.lossOfPayDays,
      // What the days on staff earned after loss of pay and shortfall (statutory lines come off this).
      earnedPaise: Math.max(0, row.grossPaise - row.notEmployedPaise - row.lossOfPayPaise - row.shortfallPaise),
      petrolPaise: row.petrolPaise,
      pfPaise: row.pfPaise,
      esiPaise: row.esiPaise,
      professionalTaxPaise: row.professionalTaxPaise,
      lwfPaise: row.lwfPaise,
      openDays: pm.open,
    };
  }

  private rowFromLine(line: PayrollLine): SheetRow {
    return {
      staffId: line.staffId,
      staffCode: line.staffCode,
      name: line.name,
      role: line.role,
      joinedOn: null,
      monthlyPaise: line.monthlyPaise,
      salaryDays: line.salaryDays,
      calendarDays: line.calendarDays,
      workingDays: line.workingDays,
      holidays: line.holidays,
      fullDays: line.fullDays,
      halfDays: line.halfDays,
      paidLeaveDays: line.paidLeaveDays,
      unpaidLeaveDays: line.unpaidLeaveDays,
      absentDays: line.absentDays,
      notEmployedDays: line.notEmployedDays,
      unmarkedDays: line.unmarkedDays,
      paidDays: line.paidHalfDays / 2,
      lossOfPayDays: line.lossOfPayHalfDays / 2,
      shortfallMinutes: line.shortfallMinutes,
      basicPaise: line.basicPaise,
      hraPaise: line.hraPaise,
      specialPaise: line.specialPaise,
      grossPaise: line.grossPaise,
      petrolMonthlyPaise: line.petrolMonthlyPaise ?? 0,
      petrolPaise: line.petrolPaise ?? 0,
      notEmployedPaise: line.notEmployedPaise,
      lossOfPayPaise: line.lossOfPayPaise,
      shortfallPaise: line.shortfallPaise,
      pfPaise: line.pfPaise,
      esiPaise: line.esiPaise,
      professionalTaxPaise: line.professionalTaxPaise,
      lwfPaise: line.lwfPaise,
      employerPfPaise: line.employerPfPaise,
      employerEsiPaise: line.employerEsiPaise,
      employerLwfPaise: line.employerLwfPaise,
      pfWagesPaise: line.pfWagesPaise,
      esiWagesPaise: line.esiWagesPaise,
      deductionsPaise: line.deductionsPaise,
      correctionPaise: line.correctionPaise,
      correctionNote: line.correctionNote,
      carryForwardPaise: line.carryForwardPaise,
      correctionOnly: line.monthlyPaise === 0 && line.correctionPaise !== 0,
      netPaise: line.netPaise,
      line: { id: line.id, status: line.status, paidAt: line.paidAt?.toISOString() ?? null, utrLast4: line.utr ? line.utr.slice(-4) : null, paidFrom: line.paidFrom },
    };
  }

  /**
   * The sheet's statutory block: one line per deduction with the month's total, whether it is being
   * deducted (switched on with numbers in force when the sheet was prepared), and the employer's
   * shares for the CA's returns. Nothing switched on = zero lines with "Added after company registration".
   */
  private statutorySummary(rows: SheetRow[], applied: readonly string[]) {
    const total = (pick: (r: SheetRow) => number) => sumPaise(rows.map(pick));
    const paise: Record<string, number> = { pf: total((r) => r.pfPaise), esi: total((r) => r.esiPaise), professional_tax: total((r) => r.professionalTaxPaise), lwf: total((r) => r.lwfPaise) };
    const appliedKey = (key: string) => applied.includes(key === 'professional_tax' ? 'pt' : key);
    return {
      lines: STATUTORY_DEDUCTIONS.map((d) => ({ ...d, paise: paise[d.key], deducting: appliedKey(d.key) })),
      employer: { pfPaise: total((r) => r.employerPfPaise), esiPaise: total((r) => r.employerEsiPaise), lwfPaise: total((r) => r.employerLwfPaise) },
      note: applied.length ? 'Statutory lines follow the numbers the CA confirmed (Settings).' : STATUTORY_NOTE,
    };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const clean = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!clean.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: clean } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async loadRun(month: string): Promise<(PayrollRun & { lines: PayrollLine[] }) | null> {
    return this.prisma.payrollRun.findUnique({ where: { month }, include: { lines: { orderBy: { staffCode: 'asc' } } } });
  }

  /** The month's salary sheet (FN-Salaries): the prepared sheet, or the live draft from attendance. */
  async sheet(monthValue: unknown, now = new Date()) {
    const month = this.month(monthValue);
    const run = await this.loadRun(month);
    const frozen = run && run.status !== 'returned';
    const live = frozen ? null : await this.draft(month, now, run?.id ?? null);
    const rows = frozen ? run.lines.map((l) => this.rowFromLine(l)) : live!.rows;
    const status: PayrollStatus = run ? (run.status as PayrollStatus) : 'draft';
    const who = await this.names([run?.preparedByStaffId, run?.approvedByStaffId, run?.returnedByStaffId]);
    const paid = rows.filter((r) => r.line?.status === 'paid');
    const closed = await this.locks.isClosed(month);
    return {
      month,
      label: monthLabel(month),
      status,
      closed,
      salaryDays: rows[0]?.salaryDays ?? live?.salaryDays ?? salaryDaysFor((await this.pricing.current()).payrollSalaryDays),
      calendarDays: calendarDaysIn(month),
      prepareFrom: `${nextMonth(month)}-01`,
      canPrepare: canPrepareOn(month, now) && !closed && (status === 'draft' || status === 'returned' || status === 'with_ceo'),
      payDay: `${nextMonth(month)}-01`,
      run: run
        ? {
            preparedBy: who.get(run.preparedByStaffId) ?? null,
            preparedAt: run.preparedAt.toISOString(),
            approvedBy: run.approvedByStaffId ? (who.get(run.approvedByStaffId) ?? null) : null,
            approvedAt: run.approvedAt?.toISOString() ?? null,
            returnedBy: run.returnedByStaffId ? (who.get(run.returnedByStaffId) ?? null) : null,
            returnedAt: run.returnedAt?.toISOString() ?? null,
            returnedReason: run.returnedReason,
            paidAt: run.paidAt?.toISOString() ?? null,
            netPaise: run.netPaise,
          }
        : null,
      totals: {
        people: rows.length,
        grossPaise: sumPaise(rows.map((r) => r.grossPaise)),
        petrolPaise: sumPaise(rows.map((r) => r.petrolPaise)),
        deductionsPaise: sumPaise(rows.map((r) => r.deductionsPaise)),
        lossOfPayAndShortfallPaise: sumPaise(rows.map((r) => r.notEmployedPaise + r.lossOfPayPaise + r.shortfallPaise)),
        correctionsPaise: sumPaise(rows.map((r) => r.correctionPaise)),
        carryForwardPaise: sumPaise(rows.map((r) => r.carryForwardPaise)),
        netPaise: sumPaise(rows.map((r) => r.netPaise)),
        paidCount: paid.length,
        paidPaise: sumPaise(paid.map((r) => r.netPaise)),
        unpaidCount: frozen ? rows.length - paid.length : rows.length,
      },
      missingSalary: live?.missingSalary ?? [],
      openDays: live?.openDays ?? [],
      statutory: this.statutorySummary(rows, frozen ? (run?.statutoryApplied ?? []) : (live?.statutoryApplied ?? [])),
      // Whether petrol counted in PF and ESI wages on this sheet (a prepared sheet keeps what it was prepared with).
      petrolInStatutoryWages: frozen ? (run?.petrolInStatutoryWages ?? false) : (live?.petrolInStatutoryWages ?? false),
      rows,
    };
  }

  /**
   * Marks every working day of the month with no attendance as absent, for
   * everyone on the staff that day, so the sheet works from final attendance.
   */
  private async markMonthAbsences(month: string): Promise<void> {
    const { working } = await this.workingDayKeys(month);
    const people = (await this.candidates(month)).filter((p) => p.status === 'active');
    const [joined, away] = await Promise.all([this.joinedDays(people), this.awayPeriods(people)]);
    const goLiveDay = await this.pricing.goLiveDay();
    for (const day of working) {
      const ids = people.filter((p) => {
        const j = joined.get(p.id);
        // Days before go-live are handled outside the app: never marked absent.
        return j && staffWorkingDays([day], payStartDay(j, goLiveDay), away.get(p.id) ?? []).employed.length === 1;
      }).map((p) => p.id);
      if (ids.length) await this.days.markAbsentDays(new Date(`${day}T00:00:00.000Z`), ids);
    }
  }

  /** Finance (or the CEO) freezes the month's sheet, once the month is over, and sends the total to the CEO. */
  async prepare(monthValue: unknown, actor: Actor, now = new Date()) {
    const month = this.month(monthValue);
    if (!canPrepareOn(month, now)) throw new BadRequestException(`${monthLabel(month)} pay can be worked out from ${nextMonth(month)}-01, once every day of the month is over.`);
    await this.locks.assertOpen(month, 'its salary sheet');
    const existing = await this.prisma.payrollRun.findUnique({ where: { month } });
    if (existing && (existing.status === 'approved' || existing.status === 'paid')) {
      throw new ConflictException(`${monthLabel(month)} pay is already approved by the CEO.`);
    }
    await this.markMonthAbsences(month);
    const { rows, missingSalary, openDays, corrections, correctionRunIds, rules, statutoryApplied, petrolInStatutoryWages } = await this.draft(month, now, existing?.id ?? null);
    if (openDays.length) {
      throw new BadRequestException(`Some days are still open, so attendance is not final: ${openDays.map((o) => `${o.name} on ${o.days.join(', ')}`).join('; ')}. Close those days first.`);
    }
    if (missingSalary.length) {
      throw new BadRequestException(`The CEO sets a monthly salary first for ${missingSalary.map((m) => `${m.name} (${m.staffCode})`).join(', ')}.`);
    }
    if (!rows.length) throw new BadRequestException(`Nobody was on the staff in ${monthLabel(month)}.`);
    const totals = { people: rows.length, grossPaise: sumPaise(rows.map((r) => r.grossPaise)), deductionsPaise: sumPaise(rows.map((r) => r.deductionsPaise)), netPaise: sumPaise(rows.map((r) => r.netPaise)) };
    // The Settings this sheet was worked out with, kept on it for later recomputes.
    const snapshot = { weeklyOffDays: rules.weeklyOffDays, fullDayMinutes: rules.fullDayMinutes, goLiveDay: rules.goLiveDay, statutoryApplied, petrolInStatutoryWages };
    const lineData = (runId: string): Prisma.PayrollLineCreateManyInput[] =>
      rows.map((r) => ({
        runId,
        staffId: r.staffId,
        staffCode: r.staffCode,
        name: r.name,
        role: r.role,
        monthlyPaise: r.monthlyPaise ?? 0,
        salaryDays: r.salaryDays,
        calendarDays: r.calendarDays,
        workingDays: r.workingDays,
        holidays: r.holidays,
        fullDays: r.fullDays,
        halfDays: r.halfDays,
        paidLeaveDays: r.paidLeaveDays,
        unpaidLeaveDays: r.unpaidLeaveDays,
        absentDays: r.absentDays,
        notEmployedDays: r.notEmployedDays,
        unmarkedDays: r.unmarkedDays,
        lossOfPayHalfDays: Math.round(r.lossOfPayDays * 2),
        paidHalfDays: Math.round(r.paidDays * 2),
        shortfallMinutes: r.shortfallMinutes,
        basicPaise: r.basicPaise,
        hraPaise: r.hraPaise,
        specialPaise: r.specialPaise,
        grossPaise: r.grossPaise,
        petrolMonthlyPaise: r.petrolMonthlyPaise,
        petrolPaise: r.petrolPaise,
        notEmployedPaise: r.notEmployedPaise,
        lossOfPayPaise: r.lossOfPayPaise,
        shortfallPaise: r.shortfallPaise,
        pfPaise: r.pfPaise,
        esiPaise: r.esiPaise,
        professionalTaxPaise: r.professionalTaxPaise,
        lwfPaise: r.lwfPaise,
        employerPfPaise: r.employerPfPaise,
        employerEsiPaise: r.employerEsiPaise,
        employerLwfPaise: r.employerLwfPaise,
        pfWagesPaise: r.pfWagesPaise,
        esiWagesPaise: r.esiWagesPaise,
        deductionsPaise: r.deductionsPaise,
        correctionPaise: r.correctionPaise,
        correctionNote: r.correctionNote,
        carryForwardPaise: r.carryForwardPaise,
        netPaise: r.netPaise,
      }));
    // Corrections go on the sheet of the person they belong to; a leaver who
    // owes money (net take-back) keeps theirs waiting, never forgotten.
    const onSheet = new Set(rows.map((r) => r.staffId));
    const used = corrections.filter((c) => onSheet.has(c.staffId));
    const waiting = corrections.filter((c) => !onSheet.has(c.staffId));
    try {
      await this.prisma.$transaction(async (tx) => {
        // One Prepare at a time: a second one is refused at once (never a transaction-timeout 500).
        const [lock] = await tx.$queryRaw<{ locked: boolean }[]>(Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${PAYROLL_PREPARE_LOCK})) AS locked`);
        if (!lock?.locked) throw new ConflictException(PREPARE_BUSY);
        // Under the lock: which of the sheets the waiting rows were read from are still sent back
        // (a sheet prepared again meanwhile keeps its rows, so they can no longer be taken from it).
        const otherRunIds = correctionRunIds.filter((id) => id !== existing?.id);
        const stillReturned = otherRunIds.length ? (await tx.payrollRun.findMany({ where: { id: { in: otherRunIds }, status: 'returned' }, select: { id: true } })).map((r) => r.id) : [];
        // A correction found by working a frozen month out again is inserted only if no other sheet
        // recorded one for that person and month since it was found (else it would be paid twice).
        const found = corrections.filter((c) => !c.id);
        if (found.length) {
          const recordedNow = await tx.payrollCorrection.groupBy({
            by: ['staffId', 'relatesToMonth'],
            where: { source: 'recompute', OR: found.map((c) => ({ staffId: c.staffId, relatesToMonth: c.relatesToMonth })) },
            _sum: { amountPaise: true },
          });
          const changed = found.some((c) => (recordedNow.find((g) => g.staffId === c.staffId && g.relatesToMonth === c.relatesToMonth)?._sum.amountPaise ?? 0) !== (c.recordedBefore ?? 0));
          if (changed) throw new ConflictException(CORRECTIONS_TAKEN);
        }
        let runId: string;
        if (existing) {
          const claimed = await tx.payrollRun.updateMany({
            where: { id: existing.id, status: { in: ['with_ceo', 'returned'] }, preparedAt: existing.preparedAt },
            data: { status: 'with_ceo', ...totals, ...snapshot, preparedByStaffId: actor.id, preparedAt: now, returnedAt: null, returnedByStaffId: null, returnedReason: null },
          });
          if (claimed.count !== 1) throw new ConflictException('The sheet changed meanwhile; reload');
          runId = existing.id;
          await tx.payrollLine.deleteMany({ where: { runId } });
          await tx.payrollLine.createMany({ data: lineData(runId) });
        } else {
          runId = (await tx.payrollRun.create({ data: { month, status: 'with_ceo', ...totals, ...snapshot, preparedByStaffId: actor.id, preparedAt: now } })).id;
          await tx.payrollLine.createMany({ data: lineData(runId) });
        }
        // Worked out again: release what this sheet held, then apply what it holds now.
        await tx.payrollCorrection.updateMany({ where: { appliedRunId: runId }, data: { appliedRunId: null, appliedMonth: null } });
        // Claim each waiting row only if it is still where it was read (waiting, or on a sheet it may be
        // taken from): a row another sheet claimed meanwhile would otherwise land on two sheets.
        const usedIds = used.map((c) => c.id).filter((id): id is string => Boolean(id));
        if (usedIds.length) {
          const claimable = [...new Set([runId, ...stillReturned])];
          const claimedRows = await tx.payrollCorrection.updateMany({
            where: { id: { in: usedIds }, OR: [{ appliedRunId: null }, { appliedRunId: { in: claimable } }] },
            data: { appliedRunId: runId, appliedMonth: month },
          });
          if (claimedRows.count !== usedIds.length) throw new ConflictException(CORRECTIONS_TAKEN);
        }
        const toInsert = [...used.filter((c) => !c.id).map((c) => ({ c, applied: true })), ...waiting.filter((c) => !c.id).map((c) => ({ c, applied: false }))];
        if (toInsert.length) {
          await tx.payrollCorrection.createMany({
            data: toInsert.map(({ c, applied }) => ({
              staffId: c.staffId,
              relatesToMonth: c.relatesToMonth,
              amountPaise: c.amountPaise,
              reason: c.reason,
              source: c.source,
              appliedRunId: applied ? runId : null,
              appliedMonth: applied ? month : null,
            })),
          });
        }
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('The sheet changed meanwhile; reload');
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'payroll.prepared',
      entityType: 'PayrollRun',
      entityCode: month,
      before: existing ? { status: existing.status, netPaise: existing.netPaise } : undefined,
      after: { status: 'with_ceo', ...totals },
      changedFields: ['status', 'netPaise'],
    });
    await this.syncBells(now);
    return this.sheet(month, now);
  }

  /**
   * The CEO approves exactly the total he saw: the request carries the net
   * total and the time the sheet was prepared, and a sheet prepared again
   * since is refused.
   */
  async approve(monthValue: unknown, expected: { netPaise?: unknown; preparedAt?: unknown }, actor: Actor, now = new Date()) {
    const month = this.month(monthValue);
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO approves the salary total');
    const netPaise = typeof expected.netPaise === 'number' && Number.isSafeInteger(expected.netPaise) ? expected.netPaise : null;
    const preparedAt = typeof expected.preparedAt === 'string' ? new Date(expected.preparedAt) : null;
    if (netPaise === null || !preparedAt || Number.isNaN(preparedAt.getTime())) {
      throw new BadRequestException('Approve the total you saw: send netPaise and preparedAt from the sheet');
    }
    await this.locks.assertOpen(month, 'its salary sheet');
    const run = await this.prisma.payrollRun.findUnique({ where: { month } });
    if (!run) throw new NotFoundException(`${monthLabel(month)} pay has not been prepared yet`);
    if (run.status !== 'with_ceo') throw new BadRequestException(`${monthLabel(month)} pay is ${run.status.replace('_', ' ')}, so there is nothing to approve`);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payrollRun.updateMany({
        where: { id: run.id, status: 'with_ceo', netPaise, preparedAt },
        data: { status: 'approved', approvedByStaffId: actor.id, approvedAt: now },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(`${monthLabel(month)} pay changed after you opened it (Finance prepared it again). Reload and check the new total.`);
      }
      // A take-back larger than someone's pay this month goes on the next sheet.
      const carried = await tx.payrollLine.findMany({ where: { runId: run.id, carryForwardPaise: { lt: 0 } }, select: { staffId: true, carryForwardPaise: true } });
      if (carried.length) {
        await tx.payrollCorrection.createMany({
          data: carried.map((l) => ({
            staffId: l.staffId,
            relatesToMonth: month,
            amountPaise: l.carryForwardPaise,
            reason: `Taken back on the next sheet: larger than ${monthLabel(month)} pay`,
            source: 'carry_forward',
            createdByRunId: run.id,
          })),
        });
      }
    });
    const approved = await this.prisma.payrollRun.findUniqueOrThrow({ where: { id: run.id } });
    await this.audit.log({
      actorId: actor.id,
      action: 'payroll.approved',
      entityType: 'PayrollRun',
      entityCode: month,
      before: { status: 'with_ceo' },
      after: { status: approved.status, netPaise: approved.netPaise, people: approved.people, preparedAt: approved.preparedAt.toISOString() },
      changedFields: ['status'],
    });
    await this.syncBells(now);
    return this.sheet(month, now);
  }

  /** The CEO sends the sheet back to Finance with a reason. */
  async sendBack(monthValue: unknown, reasonValue: unknown, actor: Actor, now = new Date()) {
    const month = this.month(monthValue);
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO sends the salary sheet back');
    const reason = typeof reasonValue === 'string' ? reasonValue.trim().slice(0, 300) : '';
    if (!reason) throw new BadRequestException('Write what Finance should check');
    await this.locks.assertOpen(month, 'its salary sheet');
    const run = await this.prisma.payrollRun.findUnique({ where: { month } });
    if (!run) throw new NotFoundException(`${monthLabel(month)} pay has not been prepared yet`);
    const claimed = await this.prisma.payrollRun.updateMany({ where: { id: run.id, status: 'with_ceo' }, data: { status: 'returned', returnedByStaffId: actor.id, returnedAt: now, returnedReason: reason } });
    if (claimed.count !== 1) throw new BadRequestException(`${monthLabel(month)} pay is ${run.status.replace('_', ' ')}, so it can't be sent back`);
    await this.audit.log({ actorId: actor.id, action: 'payroll.sent_back', entityType: 'PayrollRun', entityCode: month, before: { status: run.status }, after: { status: 'returned' }, changedFields: ['status'], reason });
    await this.syncBells(now);
    return this.sheet(month, now);
  }

  /**
   * Finance pays one person and records the UTR. The payment is dated today:
   * if today's bank day is already closed it is refused (the closed day would
   * no longer agree with the bank), like a closed month. The run is marked
   * paid in the same transaction as the last line.
   */
  async payLine(monthValue: unknown, lineId: string, input: { utr?: unknown; paidFrom?: unknown; paidOn?: unknown }, actor: Actor, now = new Date()) {
    const month = this.month(monthValue);
    // 5 Dec 2026: "Paid on" (default today, IST): the salary is booked on the day it left the bank.
    const paidAt = parsePaidOn(input.paidOn, now);
    await this.locks.assertOpen(month, 'its salary payments');
    await this.locks.assertOpenOn(paidAt, 'its salary payments');
    const run = await this.prisma.payrollRun.findUnique({ where: { month } });
    if (!run) throw new NotFoundException(`${monthLabel(month)} pay has not been prepared yet`);
    if (run.status !== 'approved') {
      throw new BadRequestException(run.status === 'paid' ? `${monthLabel(month)} pay is already paid` : `The CEO approves ${monthLabel(month)}'s total before anyone is paid`);
    }
    const line = await this.prisma.payrollLine.findFirst({ where: { id: lineId, runId: run.id } });
    if (!line) throw new NotFoundException('That person is not on this salary sheet');
    if (line.status === 'paid') throw new ConflictException(`${line.name} is already paid`);
    const paidFrom = typeof input.paidFrom === 'string' && (PAID_FROM as readonly string[]).includes(input.paidFrom) ? input.paidFrom : 'bank_transfer';
    const typed = typeof input.utr === 'string' ? input.utr.trim() : '';
    if (line.netPaise > 0 && !typed) throw new BadRequestException('Type the UTR from the bank for this salary');
    // The same UTR shape check as every other money form (5 Dec 2026; spaces from a statement ignored).
    const utr = typed ? assertUtrShape(typed) : '';
    if (paidFrom !== 'cash' && line.netPaise > 0) await assertBankDayOpen(this.prisma, paidAt, 'a salary');
    if (utr) await assertUtrUnused(this.prisma, utr);
    let monthPaid = false;
    try {
      monthPaid = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.payrollLine.updateMany({
          where: { id: line.id, status: 'unpaid' },
          data: { status: 'paid', paidAt, paidByStaffId: actor.id, paidFrom, utr: utr || null },
        });
        if (claimed.count !== 1) throw new ConflictException(`${line.name} is already paid`);
        const left = await tx.payrollLine.count({ where: { runId: run.id, status: 'unpaid' } });
        if (left === 0) await tx.payrollRun.updateMany({ where: { id: run.id, status: 'approved' }, data: { status: 'paid', paidAt: now } });
        return left === 0;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw utrUsed(utr);
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'payroll.line_paid',
      entityType: 'PayrollLine',
      entityCode: `${month}:${line.staffCode}`,
      before: { status: 'unpaid' },
      after: { status: 'paid', netPaise: line.netPaise, paidFrom, paidAt: paidAt.toISOString() },
      changedFields: ['status', 'paidAt', 'utr', 'paidFrom'],
    });
    await this.payslipBell(line, month, now);
    await this.syncBells(now);
    return { paid: true, monthPaid, line: this.rowFromLine(await this.prisma.payrollLine.findUniqueOrThrow({ where: { id: line.id } })) };
  }

  /** "Send payslips again": every paid person's bell says their payslip is ready. */
  async resendPayslips(monthValue: unknown, actor: Actor, now = new Date()) {
    const month = this.month(monthValue);
    const run = await this.loadRun(month);
    if (!run) throw new NotFoundException(`${monthLabel(month)} pay has not been prepared yet`);
    const paid = run.lines.filter((l) => l.status === 'paid');
    if (!paid.length) throw new BadRequestException('Nobody has been paid for this month yet, so there are no payslips to send');
    for (const line of paid) {
      await this.notifications.clear({ kind: 'payslip_ready', subjectType: 'payroll_line', subjectId: line.id }, { byStaffId: actor.id, reason: 'sent_again' }, now);
      await this.payslipBell(line, month, now);
    }
    await this.audit.log({ actorId: actor.id, action: 'payroll.payslips_sent', entityType: 'PayrollRun', entityCode: month, after: { people: paid.length } });
    return { sent: paid.length };
  }

  private async payslipBell(line: PayrollLine, month: string, now: Date) {
    await this.sources.safely('payslip', async () => {
      const staff = await this.prisma.staff.findUnique({ where: { id: line.staffId }, select: { id: true, role: true, status: true } });
      if (!staff || staff.status !== 'active') return;
      await this.notifications.open(
        {
          recipientStaffId: staff.id,
          kind: 'payslip_ready',
          title: `Your ${monthLabel(month)} payslip is ready`,
          body: 'Open it to see or download it',
          link: notificationLink(staff.role, 'payslip_ready'),
          subjectType: 'payroll_line',
          subjectId: line.id,
        },
        now,
      );
    });
  }

  private async syncBells(now: Date) {
    await this.sources.safely('payroll', () => this.sources.syncPayroll(now));
  }

  // -------------------------------------------------------------- payslips

  private async payslipFromLine(line: PayrollLine & { run: PayrollRun }) {
    const policy = await this.pricing.current();
    const staff = await this.prisma.staff.findUnique({
      where: { id: line.staffId },
      select: { createdAt: true, joinedOn: true, teamLead: { select: { name: true } }, reportsTo: { select: { name: true } } },
    });
    const applied = line.run.statutoryApplied;
    const statutory = [
      { key: 'pf', applies: 'pf', label: 'Provident fund (PF)', paise: line.pfPaise },
      { key: 'esi', applies: 'esi', label: 'ESI', paise: line.esiPaise },
      { key: 'professional_tax', applies: 'pt', label: 'Professional tax', paise: line.professionalTaxPaise },
      { key: 'lwf', applies: 'lwf', label: 'Labour welfare fund (LWF)', paise: line.lwfPaise },
    ];
    const employer = [
      { key: 'employer_pf', label: 'Employer PF, EDLI and admin', paise: line.employerPfPaise },
      { key: 'employer_esi', label: 'Employer ESI', paise: line.employerEsiPaise },
      { key: 'employer_lwf', label: 'Employer LWF', paise: line.employerLwfPaise },
    ].filter((e) => e.paise > 0);
    return {
      month: line.run.month,
      label: monthLabel(line.run.month),
      status: line.status,
      paidOn: line.paidAt?.toISOString() ?? null,
      company: { name: policy.companyLegalName, address: policy.companyAddress, city: 'Bengaluru' },
      employee: {
        name: line.name,
        code: line.staffCode,
        designation: ROLE_LABEL[line.role] ?? line.role,
        reportsTo: staff?.teamLead?.name ?? staff?.reportsTo?.name ?? null,
        joinedOn: staff?.joinedOn ? staff.joinedOn.toISOString().slice(0, 10) : (staff?.createdAt.toISOString() ?? null),
        paymentRefLast4: line.utr ? line.utr.slice(-4) : null,
        paidFrom: line.paidFrom,
      },
      days: {
        salaryDays: line.salaryDays,
        calendarDays: line.calendarDays,
        paidDays: line.paidHalfDays / 2,
        lossOfPayDays: line.lossOfPayHalfDays / 2,
        notEmployedDays: line.notEmployedDays,
        unmarkedDays: line.unmarkedDays,
        fullDays: line.fullDays,
        halfDays: line.halfDays,
        paidLeaveDays: line.paidLeaveDays,
        unpaidLeaveDays: line.unpaidLeaveDays,
        absentDays: line.absentDays,
        holidays: line.holidays,
        shortfallMinutes: line.shortfallMinutes,
      },
      earnings: [
        { key: 'basic', label: 'Basic', paise: line.basicPaise },
        { key: 'hra', label: 'House rent allowance', paise: line.hraPaise },
        { key: 'special', label: 'Special allowance', paise: line.specialPaise },
        // Petrol allowance (11 Dec 2026): only when the person was paid one this month.
        ...((line.petrolPaise ?? 0) > 0 ? [{ key: 'petrol', label: 'Petrol allowance', paise: line.petrolPaise ?? 0 }] : []),
      ],
      // Gross pay = the salary plus petrol, so gross − deductions + correction = net.
      grossPaise: line.grossPaise + (line.petrolPaise ?? 0),
      deductions: [
        // A deduction switched on for the month shows its own amount (₹0 when it does not apply to this person);
        // one that was not switched on says it starts after company registration.
        ...statutory.map(({ applies, ...s }) => ({ ...s, note: s.paise === 0 && !applied.includes(applies) ? STATUTORY_NOTE : null })),
        ...(line.notEmployedPaise ? [{ key: 'not_on_staff', label: 'Working days not on the staff', paise: line.notEmployedPaise, note: null }] : []),
        { key: 'loss_of_pay', label: 'Loss of pay', paise: line.lossOfPayPaise, note: null },
        { key: 'shortfall', label: 'Shortfall not made up', paise: line.shortfallPaise, note: null },
      ],
      deductionsPaise: line.deductionsPaise,
      employerContributions: employer,
      correction: line.correctionPaise ? { paise: line.correctionPaise, note: line.correctionNote } : null,
      carryForwardPaise: line.carryForwardPaise,
      netPaise: line.netPaise,
      netInWords: rupeesInWords(line.netPaise),
      note: applied.length
        ? 'Prepared from attendance and approved leave, checked and released by Finance. Statutory deductions are as confirmed by the company\'s CA; employer contributions are paid by the company and are not taken from your pay.'
        : 'Prepared from attendance and approved leave, checked and released by Finance. PF, ESI and professional tax start once the company registration is complete.',
    };
  }

  /** Finance or the CEO opens anyone's payslip for a prepared month. */
  async payslipFor(monthValue: unknown, staffId: string) {
    const month = this.month(monthValue);
    const line = await this.prisma.payrollLine.findFirst({ where: { staffId, run: { month } }, include: { run: true } });
    if (!line) throw new NotFoundException('No payslip for that person and month');
    return this.payslipFromLine(line);
  }

  /** The person's own payslips: only months where they have been paid (released by Finance). */
  async myPayslips(staffId: string) {
    const lines = await this.prisma.payrollLine.findMany({ where: { staffId, status: 'paid' }, include: { run: { select: { month: true } } }, orderBy: { run: { month: 'desc' } } });
    return { months: lines.map((l) => ({ month: l.run.month, label: monthLabel(l.run.month), paidOn: l.paidAt?.toISOString() ?? null })) };
  }

  async myPayslip(staffId: string, monthValue: unknown) {
    const month = this.month(monthValue);
    const line = await this.prisma.payrollLine.findFirst({ where: { staffId, status: 'paid', run: { month } }, include: { run: true } });
    if (!line) throw new NotFoundException(`Your ${monthLabel(month)} payslip is not released yet`);
    return this.payslipFromLine(line);
  }

  // ----------------------------------------------------------- downloads

  /** The salary sheet for the CA: pay, deductions and payments. */
  async sheetCsv(monthValue: unknown, now = new Date()): Promise<{ filename: string; csv: string }> {
    const sheet = await this.sheet(monthValue, now);
    const header = [
      'Month', 'Staff code', 'Name', 'Role', 'Salary days', 'Paid days', 'Loss of pay days', 'Working days not on staff', 'Unmarked working days', 'Full days', 'Half days', 'Paid leave', 'Unpaid leave', 'Absent', 'Holidays',
      'Shortfall not made up (minutes)', 'Monthly pay (Rs)', 'Basic (Rs)', 'HRA (Rs)', 'Special allowance (Rs)', 'Petrol a month (Rs)', 'Petrol paid (Rs)', 'Not on staff (Rs)', 'Loss of pay (Rs)', 'Shortfall (Rs)', 'PF (Rs)', 'ESI (Rs)', 'Professional tax (Rs)', 'LWF (Rs)', 'Employer PF (Rs)', 'Employer ESI (Rs)', 'Employer LWF (Rs)',
      'Deductions (Rs)', 'Correction (Rs)', 'Correction note', 'Carried to next sheet (Rs)', 'Net pay (Rs)', 'Status', 'Paid on', 'Payment reference',
    ];
    const rows: CsvValue[][] = sheet.rows.map((r) => [
      sheet.month, r.staffCode, r.name, ROLE_LABEL[r.role] ?? r.role, r.salaryDays, r.paidDays, r.lossOfPayDays, r.notEmployedDays, r.unmarkedDays, r.fullDays, r.halfDays, r.paidLeaveDays, r.unpaidLeaveDays, r.absentDays, r.holidays,
      r.shortfallMinutes, rupees(r.monthlyPaise), rupees(r.basicPaise), rupees(r.hraPaise), rupees(r.specialPaise), rupees(r.petrolMonthlyPaise), rupees(r.petrolPaise), rupees(r.notEmployedPaise), rupees(r.lossOfPayPaise), rupees(r.shortfallPaise), rupees(r.pfPaise), rupees(r.esiPaise), rupees(r.professionalTaxPaise), rupees(r.lwfPaise), rupees(r.employerPfPaise), rupees(r.employerEsiPaise), rupees(r.employerLwfPaise),
      rupees(r.deductionsPaise), rupees(r.correctionPaise), r.correctionNote ?? '', rupees(r.carryForwardPaise), rupees(r.netPaise), r.line?.status === 'paid' ? 'Paid' : sheet.status === 'draft' ? 'Draft' : 'Not paid', r.line?.paidAt ? istDay(new Date(r.line.paidAt)) : '', r.line?.utrLast4 ? `****${r.line.utrLast4}` : '',
    ]);
    const total: CsvValue[] = header.map(() => '');
    total[0] = sheet.month;
    total[1] = 'TOTAL';
    total[header.indexOf('Petrol paid (Rs)')] = rupees(sheet.totals.petrolPaise);
    total[header.indexOf('Deductions (Rs)')] = rupees(sheet.totals.deductionsPaise);
    total[header.indexOf('Correction (Rs)')] = rupees(sheet.totals.correctionsPaise);
    total[header.indexOf('Carried to next sheet (Rs)')] = rupees(sheet.totals.carryForwardPaise);
    total[header.indexOf('Net pay (Rs)')] = rupees(sheet.totals.netPaise);
    // NB-17 (5 Dec 2026): the same plain words as the people rows ("Draft", not "draft").
    const SHEET_STATUS: Record<string, string> = { draft: 'Draft', with_ceo: 'With the CEO', returned: 'Sent back', approved: 'Approved', paid: 'Paid' };
    total[header.indexOf('Status')] = SHEET_STATUS[sheet.status] ?? sheet.status;
    rows.push(total);
    return { filename: `salary-sheet-${sheet.month}.csv`, csv: toCsv(header, rows) };
  }

  // -------------------------------------------------------- for P&L, books

  /** Salaries for P&L: approved or paid months whose last day falls in the period (earned pay and any petrol allowance before the employee's statutory deductions, plus the employer's PF, ESI and LWF shares). */
  async salariesInRange(from: Date, to: Date): Promise<{ totalPaise: number; months: { month: string; status: string; costPaise: number }[]; pendingMonths: string[] }> {
    const runs = await this.prisma.payrollRun.findMany({ select: { month: true, status: true, netPaise: true, lines: { select: { netPaise: true, pfPaise: true, esiPaise: true, professionalTaxPaise: true, lwfPaise: true, employerPfPaise: true, employerEsiPaise: true, employerLwfPaise: true } } } });
    const months: { month: string; status: string; costPaise: number }[] = [];
    const pendingMonths: string[] = [];
    for (const run of runs) {
      const lastMs = monthBounds(run.month).to.getTime();
      if (lastMs < from.getTime() || lastMs > to.getTime()) continue;
      if (run.status === 'approved' || run.status === 'paid') {
        months.push({ month: run.month, status: run.status, costPaise: sumPaise(run.lines.map((l) => l.netPaise + l.pfPaise + l.esiPaise + l.professionalTaxPaise + l.lwfPaise + l.employerPfPaise + l.employerEsiPaise + l.employerLwfPaise)) });
      } else {
        pendingMonths.push(run.month);
      }
    }
    months.sort((a, b) => a.month.localeCompare(b.month));
    return { totalPaise: sumPaise(months.map((m) => m.costPaise)), months, pendingMonths };
  }
}
