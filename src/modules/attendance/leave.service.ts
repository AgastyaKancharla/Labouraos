import { Injectable } from '@nestjs/common';
import { LeaveRequest, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { PricingService, goLiveDayOf } from '../pricing/pricing.service';
import { AttendanceClock } from './attendance-clock';
import { ATTENDANCE_ROLES } from './attendance.constants';
import { dayResultFor, lateMinutesFor, monthRange } from './day-rules';
import {
  halvesToDays,
  isLeaveHalf,
  LeaveDayFields,
  LeaveHalf,
  leaveFieldsFor,
  leaveHalvesOf,
  splitPaid,
} from './leave-units';
import { WorkingDaysService } from './working-days.service';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';

export const LEAVE_KINDS = ['casual', 'emergency', 'menstrual'] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];
/** Kinds that earn a balance on the 1st of each month (LeaveAccrual). Menstrual leave earns none: each month has its own allowance. */
export type AccruedLeaveKind = 'casual' | 'emergency';

/**
 * Paid menstrual leave days a month when Settings has no value (owner decision, 11 Dec 2026).
 * 0 in Settings turns the leave off; it never carries forward.
 */
export const DEFAULT_MENSTRUAL_LEAVE_PER_MONTH = 1;

/**
 * A stored leave kind as one of the known kinds. An unknown kind is a bug, not "casual":
 * the old `=== 'emergency' ? 'emergency' : 'casual'` quietly charged a new kind to the
 * casual balance. (A day with no kind at all, from old rows, is still read as casual by
 * the callers that said so.)
 */
export function leaveKindOf(value: unknown): LeaveKind {
  if (typeof value === 'string' && (LEAVE_KINDS as readonly string[]).includes(value)) return value as LeaveKind;
  throw new Error(`Unknown leave kind "${String(value)}"`);
}

/** Menstrual leave in one calendar month, in half days (Settings: days a month, default 1). */
export interface MenstrualMonth {
  /** She declared it and Settings has it on. */
  eligible: boolean;
  declared: boolean;
  perMonth: number;
  /** What the month allows, in half days (twice the days). */
  allowedHalves: number;
  /** Paid menstrual halves already on the record that month. */
  paidHalves: number;
  /** All menstrual halves on the record that month, paid or not. */
  usedHalves: number;
  /** Days asked for and not decided yet (a menstrual request is decided at once, so normally 0). */
  pendingDays: number;
}

/** Leave fields cleared: the day carries no leave any more. */
export const NO_LEAVE = {
  leaveKind: null,
  leaveUnpaid: false,
  leaveHalf: null,
  leavePartUnpaid: false,
  leaveRequestId: null,
  otherLeaveRequestId: null,
  otherLeaveUnpaid: false,
} as const;

const DAY_MS = 24 * 3600 * 1000;

/** What became of one leave request when a day of it was cancelled because the person started work. */
export interface CancelledLeaveRequest {
  requestId: string;
  /** Who approved it: told that the day was cancelled. */
  decidedByStaffId: string | null;
  /** cancelled: it was that one day; shortened: it started or ended on it; split: it ran through it. */
  outcome: 'cancelled' | 'shortened' | 'split';
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  /** The new request holding the days after the cancelled one (split only). */
  splitRequestId: string | null;
}

/** A full day of approved leave cancelled because the person started work that day. */
export interface CancelledLeaveDay {
  dayId: string;
  /** "YYYY-MM-DD" (IST). */
  date: string;
  kind: string;
  /** What the day was taking from the balance, and how much of it was unpaid. */
  paidDays: number;
  unpaidDays: number;
  requests: CancelledLeaveRequest[];
}

/** Days, whole or half (1.5): a half day of leave uses half a day of the balance. */
export interface KindBalance {
  earned: number;
  taken: number;
  paidTaken: number;
  unpaidTaken: number;
  left: number;
}

/** This month's menstrual leave (days). Not part of the casual/emergency balance: it has no earned total and no carry-forward. */
export interface MenstrualBalance {
  eligible: boolean;
  perMonth: number;
  thisMonth: { taken: number; left: number };
}

export interface LeaveBalance {
  staffId: string;
  asOfMonth: string;
  casual: KindBalance;
  emergency: KindBalance;
  /** Only her, the CEO and HR may be shown this block (AttendanceRequestsService.balanceFor drops it for everyone else). */
  menstrual: MenstrualBalance;
}


/** "YYYY-MM" of an IST calendar date stored at UTC midnight. */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function nextMonth(month: string): string {
  const [year, m] = month.split('-').map((part) => Number(part));
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/** "YYYY-MM-DD" of an instant in IST. */
function istDayOf(at: Date): string {
  const parts = getCalendarPartsInTimezone(at);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/**
 * The first month that earns paid leave (Master Guide, decided 11 Nov): none in
 * the month someone joins, even on the 1st; the first leaves come on the 1st of
 * the following month. With a go-live date in Settings (owner decision 12 Nov)
 * accrual starts from the later of joining and go-live: the first 1st of a month
 * on or after go-live, if that is later.
 */
export function firstAccrualMonth(joiningDay: string, goLiveDay?: string | null): string {
  const fromJoining = nextMonth(joiningDay.slice(0, 7));
  if (!goLiveDay) return fromJoining;
  const fromGoLive = goLiveDay.endsWith('-01') ? goLiveDay.slice(0, 7) : nextMonth(goLiveDay.slice(0, 7));
  return fromGoLive > fromJoining ? fromGoLive : fromJoining;
}

/**
 * Leave balances and the leave days written on the attendance record.
 * Earned: `casualLeavePerMonth` and `emergencyLeavePerMonth` on the 1st of
 * each month (one LeaveAccrual row per month), carried forward with no limit.
 * Taken: leave days on the attendance record. Left: earned minus paid days.
 */
@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly clock: AttendanceClock,
    private readonly workingDays: WorkingDaysService,
  ) {}

  todayIst(): Date {
    const parts = getCalendarPartsInTimezone(this.clock.now());
    return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  }

  /**
   * The day someone joined (IST "YYYY-MM-DD"): the joining date the CEO
   * entered; else their first login (first attendance login or first session,
   * as payroll counts it); else the day the account was created.
   */
  async joiningDay(staff: { id: string; joinedOn: Date | null; createdAt: Date }): Promise<string> {
    if (staff.joinedOn) return staff.joinedOn.toISOString().slice(0, 10);
    const [firstDay, firstSession] = await Promise.all([
      this.prisma.attendanceDay.findFirst({
        where: { staffId: staff.id, loginAt: { not: null } },
        orderBy: { loginAt: 'asc' },
        select: { loginAt: true },
      }),
      this.prisma.staffSession.findFirst({
        where: { staffId: staff.id },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
    ]);
    const logins = [firstDay?.loginAt, firstSession?.createdAt].filter((d): d is Date => Boolean(d));
    if (logins.length) return istDayOf(new Date(Math.min(...logins.map((d) => d.getTime()))));
    return istDayOf(staff.createdAt);
  }

  /**
   * Writes the month's accrual for every month whose 1st has come since the
   * person joined (joining date, else first login, else account created), or
   * since the go-live date in Settings when that is later. No
   * leave is earned in the joining month, even for someone joining on the 1st
   * (Master Guide, decided 11 Nov): the first accrual is on the 1st of the
   * following month. A row for a month before that (written from an older
   * rule, or before the joining date or go-live was set) is never deleted: the
   * balance simply does not count it, so a wrong date entered by mistake and
   * corrected later brings the leave back. Safe to run again: one row per person per month.
   */
  async ensureAccrued(staffId: string): Promise<number> {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, role: true, status: true, createdAt: true, joinedOn: true, isOwnerAccount: true },
    });
    if (!staff || !ATTENDANCE_ROLES.includes(staff.role) || staff.status !== 'active' || staff.isOwnerAccount) return 0;
    const policy = await this.pricing.current();
    let month = firstAccrualMonth(await this.joiningDay(staff), goLiveDayOf(policy));
    const current = monthOf(this.todayIst());
    const existing = new Set(
      (
        await this.prisma.leaveAccrual.findMany({
          where: { staffId },
          select: { month: true },
        })
      ).map((row) => row.month),
    );
    const missing: string[] = [];
    for (let guard = 0; month <= current && guard < 600; guard += 1) {
      if (!existing.has(month)) missing.push(month);
      month = nextMonth(month);
    }
    if (!missing.length) return 0;
    // ON CONFLICT DO NOTHING: two requests accruing for the same person at once (two approvals,
    // a balance read) never trip the one-row-per-month constraint.
    const { count } = await this.prisma.leaveAccrual.createMany({
      data: missing.map((m) => ({ staffId, month: m, casual: policy.casualLeavePerMonth, emergency: policy.emergencyLeavePerMonth })),
      skipDuplicates: true,
    });
    if (count > 0) await this.payFromNewBalance(staffId, missing[0]);
    return count;
  }

  /**
   * 3 Dec (Agastya: "take a corporate approach"): leave approved before the month's balance
   * arrived was marked unpaid. Once that month's leave is credited, approved leave dated in
   * that month or later (or running into it) is worked out again, so it is paid while the
   * balance lasts.
   */
  private async payFromNewBalance(staffId: string, firstNewMonth: string): Promise<void> {
    const from = new Date(`${firstNewMonth}-01T00:00:00.000Z`);
    const requests = await this.prisma.leaveRequest.findMany({
      // A request that runs into the credited month counts too (Codex on #253).
      where: { staffId, status: 'approved', unpaidDays: { gt: 0 }, toDate: { gte: from } },
      orderBy: { fromDate: 'asc' },
      select: { id: true },
    });
    for (const request of requests) await this.reallocate(request.id);
  }

  /** Nightly: accrues for everyone who marks attendance. */
  async accrueAll(): Promise<{ written: number }> {
    const people = await this.prisma.staff.findMany({
      // Owner accounts earn no leave: they have no attendance (owner decision 14 Nov).
      where: { role: { in: ATTENDANCE_ROLES }, status: 'active', ...NOT_OWNER_ACCOUNT },
      select: { id: true },
    });
    let written = 0;
    for (const person of people) {
      written += await this.ensureAccrued(person.id);
    }
    return { written };
  }

  /** The first month that earns leave for a person (later of joining and go-live), or null for someone who earns none. */
  async firstEarningMonth(staffId: string): Promise<string | null> {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, createdAt: true, joinedOn: true },
    });
    if (!staff) return null;
    return firstAccrualMonth(await this.joiningDay(staff), goLiveDayOf(await this.pricing.current()));
  }

  /** Paid leave earned so far (from the first earning month), in half days. */
  private async earnedHalves(staffId: string, kind: AccruedLeaveKind): Promise<number> {
    await this.ensureAccrued(staffId);
    const first = await this.firstEarningMonth(staffId);
    // Rows before the first earning month stay in the table but never count.
    const accruals = (await this.prisma.leaveAccrual.findMany({ where: { staffId } })).filter((row) => !first || row.month >= first);
    return 2 * accruals.reduce((sum, row) => sum + (kind === 'casual' ? row.casual : row.emergency), 0);
  }

  /** What one calendar month allows of menstrual leave, in half days (Settings, default 1 day). */
  private async menstrualAllowanceHalves(): Promise<number> {
    const policy = await this.pricing.current();
    return 2 * (policy.menstrualLeavePerMonth ?? DEFAULT_MENSTRUAL_LEAVE_PER_MONTH);
  }

  /** Attendance days carrying leave: full leave days and days with a half day of leave. */
  private leaveRowsWhere(staffId: string): Prisma.AttendanceDayWhereInput {
    return { staffId, OR: [{ dayType: 'leave' }, { leaveHalf: { not: null } }, { otherLeaveRequestId: { not: null } }] };
  }

  /** The month's menstrual leave: what is allowed, what is on the record, what she declared. */
  async menstrualMonth(staffId: string, month: string): Promise<MenstrualMonth> {
    const range = monthRange(month);
    const [profile, policy] = await Promise.all([
      this.prisma.staffProfile.findUnique({ where: { staffId }, select: { menstrualLeaveDeclaredAt: true } }),
      this.pricing.current(),
    ]);
    const perMonth = policy.menstrualLeavePerMonth ?? DEFAULT_MENSTRUAL_LEAVE_PER_MONTH;
    const declared = Boolean(profile?.menstrualLeaveDeclaredAt);
    let paidHalves = 0;
    let usedHalves = 0;
    let pendingDays = 0;
    if (range) {
      const rows = await this.prisma.attendanceDay.findMany({
        where: { ...this.leaveRowsWhere(staffId), leaveKind: 'menstrual', date: { gte: range.from, lte: range.to } },
        select: { dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true },
      });
      for (const row of rows) {
        const halves = leaveHalvesOf(row);
        paidHalves += halves.paid;
        usedHalves += halves.total;
      }
      const pending = await this.prisma.leaveRequest.findMany({
        where: { staffId, kind: 'menstrual', status: 'pending', fromDate: { lte: range.to }, toDate: { gte: range.from } },
        select: { days: true },
      });
      pendingDays = pending.reduce((sum, row) => sum + row.days, 0);
    }
    return {
      eligible: declared && perMonth > 0,
      declared,
      perMonth,
      allowedHalves: 2 * perMonth,
      paidHalves,
      usedHalves,
      pendingDays,
    };
  }

  /**
   * Balances in days, counted in halves (owner decision 12 Nov): a half day of
   * leave uses half a day of the balance, so "left" can be 1.5.
   */
  async balance(staffId: string): Promise<LeaveBalance> {
    const [casualEarned, emergencyEarned] = [await this.earnedHalves(staffId, 'casual'), await this.earnedHalves(staffId, 'emergency')];
    const leaveDays = await this.prisma.attendanceDay.findMany({
      where: this.leaveRowsWhere(staffId),
      select: { dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true },
    });
    const build = (kind: AccruedLeaveKind, earnedHalves: number): KindBalance => {
      let paid = 0;
      let unpaid = 0;
      for (const row of leaveDays) {
        if ((row.leaveKind ?? 'casual') !== kind) continue;
        const halves = leaveHalvesOf(row);
        paid += halves.paid;
        unpaid += halves.unpaid;
      }
      return {
        earned: halvesToDays(earnedHalves),
        taken: halvesToDays(paid + unpaid),
        paidTaken: halvesToDays(paid),
        unpaidTaken: halvesToDays(unpaid),
        left: halvesToDays(Math.max(0, earnedHalves - paid)),
      };
    };
    const asOfMonth = monthOf(this.todayIst());
    const menstrual = await this.menstrualMonth(staffId, asOfMonth);
    const takenHalves = menstrual.usedHalves + menstrual.pendingDays * 2;
    return {
      staffId,
      asOfMonth,
      casual: build('casual', casualEarned),
      emergency: build('emergency', emergencyEarned),
      menstrual: {
        eligible: menstrual.eligible,
        perMonth: menstrual.perMonth,
        thisMonth: { taken: halvesToDays(takenHalves), left: halvesToDays(Math.max(0, menstrual.allowedHalves - takenHalves)) },
      },
    };
  }

  /** Whole days from..to, weekly days off and holidays left out. */
  async leaveDates(from: Date, to: Date): Promise<Date[]> {
    return (await this.workingDays.calendar(from, to)).workingDates;
  }

  /** Leave days a request asks for (or a part of it): ½ for a half day, else the working days in the range. */
  async requestDays(request: { fromDate: Date; toDate: Date; half?: string | null }): Promise<{ dates: Date[]; days: number }> {
    const dates = await this.leaveDates(request.fromDate, request.toDate);
    const perDay = isLeaveHalf(request.half) ? 1 : 2;
    return { dates, days: halvesToDays(dates.length * perDay) };
  }

  /** Casual days on leave in a month (approved), and in pending requests; half days count ½. */
  async casualDaysInMonth(
    staffId: string,
    month: string,
    excludeRequestId?: string,
  ): Promise<{ taken: number; pending: number }> {
    const range = monthRange(month);
    if (!range) return { taken: 0, pending: 0 };
    const rows = await this.prisma.attendanceDay.findMany({
      where: {
        ...this.leaveRowsWhere(staffId),
        leaveKind: 'casual',
        date: { gte: range.from, lte: range.to },
      },
      select: { dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true },
    });
    const takenHalves = rows.reduce((sum, row) => sum + leaveHalvesOf(row).total, 0);
    const pendingRequests = await this.prisma.leaveRequest.findMany({
      where: {
        staffId,
        kind: 'casual',
        status: 'pending',
        fromDate: { lte: range.to },
        toDate: { gte: range.from },
        ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      },
    });
    let pendingHalves = 0;
    for (const request of pendingRequests) {
      const dates = await this.leaveDates(request.fromDate, request.toDate);
      pendingHalves += dates.filter((date) => monthOf(date) === month).length * (isLeaveHalf(request.half) ? 1 : 2);
    }
    return { taken: halvesToDays(takenHalves), pending: halvesToDays(pendingHalves) };
  }

  /**
   * The date of a pending or approved leave request of the person that a new
   * request would cover again, or null. A full day clashes with any leave on
   * the date; a half day with a full day or the same half. The other half of a
   * date is free, as long as it is the same kind of leave (one date carries one
   * kind): the two halves then make a full leave day.
   */
  async findOverlap(
    staffId: string,
    dates: Date[],
    half: LeaveHalf | null,
    kind: string,
    excludeRequestId?: string,
  ): Promise<{ date: string; reason: 'covered' | 'other_kind' } | null> {
    if (!dates.length) return null;
    const first = dates[0];
    const last = dates[dates.length - 1];
    const others = await this.prisma.leaveRequest.findMany({
      where: {
        staffId,
        status: { in: ['pending', 'approved'] },
        fromDate: { lte: last },
        toDate: { gte: first },
        ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      },
    });
    for (const date of dates) {
      for (const other of others) {
        // An approval of part of the dates covers only those dates.
        const from = other.status === 'approved' && other.approvedFromDate ? other.approvedFromDate : other.fromDate;
        const to = other.status === 'approved' && other.approvedToDate ? other.approvedToDate : other.toDate;
        if (date.getTime() < from.getTime() || date.getTime() > to.getTime()) continue;
        const otherHalf = isLeaveHalf(other.half) ? other.half : null;
        const label = date.toISOString().slice(0, 10);
        if (!half || !otherHalf || otherHalf === half) return { date: label, reason: 'covered' };
        if (other.kind !== kind) return { date: label, reason: 'other_kind' };
      }
    }
    return null;
  }

  /**
   * Runs `work` in a transaction under the person's leave lock (a Postgres
   * advisory transaction lock, as payroll and payments use): two approvals for
   * the same person never read the same balance or write the same day at once.
   */
  /** The same lock for callers outside this service (a request's count-and-reserve step); the lock ends with the transaction. */
  async withLeaveLock<T>(staffId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.underLeaveLock(staffId, work);
  }

  private async underLeaveLock<T>(staffId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`leave:${staffId}`}))`);
        return work(tx);
      },
      { timeout: 30_000, maxWait: 30_000 },
    );
  }

  /**
   * Earned paid leave in halves, and paid halves already used, read inside the lock. Menstrual leave
   * has no earned total: the paid balance is that calendar month's allowance only, never carried forward.
   */
  private async paidLeftHalves(tx: Prisma.TransactionClient, staffId: string, kind: LeaveKind, date: Date): Promise<number> {
    const month = kind === 'menstrual' ? monthRange(monthOf(date)) : null;
    const earned = kind === 'menstrual' ? await this.menstrualAllowanceHalves() : await this.earnedHalves(staffId, kind);
    const rows = await tx.attendanceDay.findMany({
      where: { ...this.leaveRowsWhere(staffId), leaveKind: kind, ...(month ? { date: { gte: month.from, lte: month.to } } : {}) },
      select: { dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true },
    });
    return Math.max(0, earned - rows.reduce((sum, row) => sum + leaveHalvesOf(row).paid, 0));
  }

  /**
   * Marks one date of an approved request as leave, inside the lock.
   * - a full day: not on a day worked, nor on a day already carrying leave;
   * - a half day: also on a day worked (the other half is a working half day);
   *   on a day whose other half is already a half day of leave of the same
   *   kind, the two make one full leave day (`otherLeaveRequestId`).
   * Returns the half days it wrote (0 when nothing was written).
   */
  private async markDay(
    tx: Prisma.TransactionClient,
    request: LeaveRequest,
    date: Date,
    paidLeft: number,
  ): Promise<{ written: number; paid: number; dayId: string | null; partner?: string | null }> {
    const half = isLeaveHalf(request.half) ? request.half : null;
    const existing = await tx.attendanceDay.findUnique({
      where: { staffId_date: { staffId: request.staffId, date } },
    });
    const carried = existing ? leaveHalvesOf(existing) : { total: 0, paid: 0, unpaid: 0 };
    if (
      half &&
      existing &&
      carried.total === 1 &&
      existing.leaveHalf &&
      existing.leaveHalf !== half &&
      existing.leaveKind === request.kind &&
      existing.leaveRequestId !== request.id &&
      !existing.otherLeaveRequestId
    ) {
      // Together the two halves are a full leave day, exactly like a full-day leave: on a day
      // the person logged in, nothing is written (a full-day leave never covers a day worked).
      if (existing.loginAt) return { written: 0, paid: 0, dayId: null };
      // One full leave day of the two requests. Each keeps the paid/unpaid split it was
      // approved with (otherLeaveUnpaid says whose half is the unpaid one). The leave replaces
      // any Team Lead change on the day.
      const paid = Math.min(1, paidLeft);
      await tx.attendanceDay.update({
        where: { id: existing.id },
        data: {
          dayType: 'leave',
          closedReason: null,
          dayTypeChangedAt: null,
          dayTypeChangedById: null,
          dayTypeChangeReason: null,
          otherLeaveRequestId: request.id,
          ...this.joinedFields(carried.paid, paid),
        },
      });
      return { written: 1, paid, dayId: null, partner: existing.leaveRequestId };
    }
    if (carried.total > 0) return { written: 0, paid: 0, dayId: null };
    if (!half && existing?.loginAt) return { written: 0, paid: 0, dayId: null };
    const unit: 1 | 2 = half ? 1 : 2;
    const paid = Math.min(unit, paidLeft);
    const worked = Boolean(half && existing?.loginAt);
    const data = {
      ...(worked ? {} : { dayType: 'leave', closedReason: null }),
      leaveKind: request.kind,
      leaveRequestId: request.id,
      otherLeaveRequestId: null,
      ...leaveFieldsFor(unit, paid, half),
    };
    if (existing) {
      await tx.attendanceDay.update({ where: { id: existing.id }, data });
      return { written: unit, paid, dayId: worked ? existing.id : null };
    }
    await tx.attendanceDay.create({ data: { staffId: request.staffId, date, ...data } });
    return { written: unit, paid, dayId: null };
  }

  /**
   * Writes the leave days of an approved request. Days the person worked are
   * left alone. The first days up to the paid balance are paid; the rest are
   * unpaid leave (nothing is ever blocked). Counted in half days: a full day
   * with only half a day of balance left is half paid, half unpaid.
   *
   * A half day of leave marks its one date even when the person has logged in
   * that day (the other half is a working half day): a closed day is worked
   * out again with half the production needed, and lateness counts from the
   * middle of the shift when the first half is on leave. Runs in a transaction
   * under the person's leave lock, so the balance read and the days written
   * can't interleave with another approval.
   */
  async applyApproval(request: LeaveRequest): Promise<{ paidDays: number; unpaidDays: number }> {
    const kind = leaveKindOf(request.kind);
    const dates = await this.leaveDates(request.fromDate, request.toDate);
    await this.ensureAccrued(request.staffId);
    const { totals, worked } = await this.underLeaveLock(request.staffId, async (tx) => {
      let left = await this.paidLeftHalves(tx, request.staffId, kind, dates[0] ?? request.fromDate);
      const worked: string[] = [];
      const partners = new Set<string>();
      for (const date of dates) {
        const result = await this.markDay(tx, request, date, left);
        left -= result.paid;
        if (result.dayId) worked.push(result.dayId);
        if (result.partner) partners.add(result.partner);
      }
      // Both requests of a joined day get totals that match the day (shareOf).
      for (const partner of partners) await this.writeTotals(tx, partner);
      return { totals: await this.totalsOf(tx, request.id), worked };
    });
    for (const dayId of worked) await this.reclassifyWorkedDay(dayId);
    return totals;
  }

  /**
   * Marks one date of an approved request as (unpaid) leave again after a
   * holiday on it was removed; the caller works the request's split out again
   * with `reallocate`. Merges with the other half like an approval.
   */
  async markHolidayRemoved(request: LeaveRequest, date: Date): Promise<void> {
    const result = await this.underLeaveLock(request.staffId, (tx) => this.markDay(tx, request, date, 0));
    if (result.dayId) await this.reclassifyWorkedDay(result.dayId);
  }

  /** Leave fields of a joined day from each request's paid half (0 or 1). */
  private joinedFields(firstPaid: number, secondPaid: number) {
    return { ...leaveFieldsFor(2, firstPaid + secondPaid, null), otherLeaveUnpaid: secondPaid === 0 };
  }

  /** The half days of a leave day that belong to a request, and how many of those are paid. */
  private shareOf(
    row: { dayType: string; leaveKind: string | null; leaveUnpaid: boolean; leaveHalf: string | null; leavePartUnpaid: boolean; leaveRequestId: string | null; otherLeaveRequestId: string | null; otherLeaveUnpaid: boolean },
    requestId: string,
  ): { halves: number; paid: number } {
    const all = leaveHalvesOf(row);
    if (!row.otherLeaveRequestId) return row.leaveRequestId === requestId ? { halves: all.total, paid: all.paid } : { halves: 0, paid: 0 };
    // Two half days on one date: each request keeps its own half's split (otherLeaveUnpaid
    // says whose half is unpaid when one of them is). A joined day logged in carries no leave.
    if (all.total === 0) return { halves: 0, paid: 0 };
    const firstPaid = row.leaveUnpaid ? 0 : row.leavePartUnpaid && !row.otherLeaveUnpaid ? 0 : 1;
    const secondPaid = row.leaveUnpaid ? 0 : row.leavePartUnpaid && row.otherLeaveUnpaid ? 0 : 1;
    if (row.leaveRequestId === requestId) return { halves: 1, paid: firstPaid };
    if (row.otherLeaveRequestId === requestId) return { halves: 1, paid: secondPaid };
    return { halves: 0, paid: 0 };
  }

  /** A request's paid and unpaid days, from the attendance days it covers (shareOf). */
  private async totalsOf(tx: Prisma.TransactionClient, requestId: string): Promise<{ paidDays: number; unpaidDays: number }> {
    const rows = await tx.attendanceDay.findMany({ where: { OR: [{ leaveRequestId: requestId }, { otherLeaveRequestId: requestId }] } });
    let paid = 0;
    let halves = 0;
    for (const row of rows) {
      const share = this.shareOf(row, requestId);
      paid += share.paid;
      halves += share.halves;
    }
    return { paidDays: halvesToDays(paid), unpaidDays: halvesToDays(halves - paid) };
  }

  /** Writes a request's paid and unpaid days from the days it covers. */
  private async writeTotals(tx: Prisma.TransactionClient, requestId: string): Promise<void> {
    await tx.leaveRequest.update({ where: { id: requestId }, data: await this.totalsOf(tx, requestId) });
  }

  /**
   * Works out again which leave days of a request are paid, after its days
   * changed (a holiday added or removed). Days in date order are paid while
   * the balance, not counting this request, lasts; the rest are unpaid.
   */
  async reallocate(requestId: string): Promise<{ paidDays: number; unpaidDays: number }> {
    const request = await this.prisma.leaveRequest.findUniqueOrThrow({ where: { id: requestId } });
    const kind = leaveKindOf(request.kind);
    // Menstrual leave: this calendar month's allowance only, and only this month's days count against it.
    const month = kind === 'menstrual' ? monthRange(monthOf(request.fromDate)) : null;
    const earned = kind === 'menstrual' ? await this.menstrualAllowanceHalves() : await this.earnedHalves(request.staffId, kind);
    const result = await this.underLeaveLock(request.staffId, async (tx) => {
      const all = await tx.attendanceDay.findMany({
        where: { ...this.leaveRowsWhere(request.staffId), leaveKind: request.kind, ...(month ? { date: { gte: month.from, lte: month.to } } : {}) },
        orderBy: { date: 'asc' },
      });
      const mine = all.filter((row) => this.shareOf(row, requestId).halves > 0);
      // Paid elsewhere: every other leave day, and the other request's half of a shared day.
      let paidElsewhere = 0;
      for (const row of all) {
        const halves = leaveHalvesOf(row);
        paidElsewhere += halves.paid - this.shareOf(row, requestId).paid;
      }
      const units = mine.map((row) => this.shareOf(row, requestId).halves);
      const split = splitPaid(Math.max(0, earned - paidElsewhere), units);
      for (const [index, row] of mine.entries()) {
        const myPaid = split.perDay[index].paid;
        let fields: { leaveUnpaid: boolean; leavePartUnpaid: boolean; otherLeaveUnpaid?: boolean };
        if (row.otherLeaveRequestId) {
          // This request's half is worked out again; the other request keeps its split.
          const iAmFirst = row.leaveRequestId === requestId;
          const theirs = this.shareOf(row, iAmFirst ? row.otherLeaveRequestId : (row.leaveRequestId ?? '')).paid;
          fields = iAmFirst ? this.joinedFields(myPaid, theirs) : this.joinedFields(theirs, myPaid);
        } else {
          fields = leaveFieldsFor(units[index] as 1 | 2, myPaid, isLeaveHalf(row.leaveHalf) ? row.leaveHalf : null);
        }
        if (
          row.leaveUnpaid !== fields.leaveUnpaid ||
          row.leavePartUnpaid !== fields.leavePartUnpaid ||
          (fields.otherLeaveUnpaid !== undefined && row.otherLeaveUnpaid !== fields.otherLeaveUnpaid)
        ) {
          await tx.attendanceDay.update({
            where: { id: row.id },
            data: { leaveUnpaid: fields.leaveUnpaid, leavePartUnpaid: fields.leavePartUnpaid, ...(fields.otherLeaveUnpaid !== undefined ? { otherLeaveUnpaid: fields.otherLeaveUnpaid } : {}) },
          });
        }
      }
      // Totals from the days, for this request and the other request of any joined day.
      for (const row of mine) {
        const partner = row.otherLeaveRequestId ? (row.leaveRequestId === requestId ? row.otherLeaveRequestId : row.leaveRequestId) : null;
        if (partner) await this.writeTotals(tx, partner);
      }
      await this.writeTotals(tx, requestId);
      return this.totalsOf(tx, requestId);
    });
    return result;
  }

  /**
   * Takes the leave days of a request off the record (an approval overturned).
   * A past day goes back to absent; a future day is removed. A half day of
   * leave on a day the person worked keeps the day and loses the leave: it is
   * worked out again as a normal day (lateness too). A full day made of two
   * half days goes back to the other request's half day.
   */
  async undoApproval(request: LeaveRequest): Promise<void> {
    const today = this.todayIst();
    const { reclassify, others } = await this.underLeaveLock(request.staffId, async (tx) => {
      const rows = await tx.attendanceDay.findMany({
        where: {
          OR: [
            { leaveRequestId: request.id, OR: [{ dayType: 'leave', loginAt: null }, { leaveHalf: { not: null } }, { otherLeaveRequestId: { not: null } }] },
            { otherLeaveRequestId: request.id },
          ],
        },
      });
      const reclassify: string[] = [];
      const others = new Set<string>();
      for (const row of rows) {
        if (row.otherLeaveRequestId) {
          // Back to the other request's half day (paid or not is worked out again below).
          const remaining = row.leaveRequestId === request.id ? row.otherLeaveRequestId : row.leaveRequestId;
          const remainingRequest = remaining ? await tx.leaveRequest.findUnique({ where: { id: remaining } }) : null;
          const half = remainingRequest && isLeaveHalf(remainingRequest.half) ? remainingRequest.half : null;
          if (!remainingRequest || !half) {
            await tx.attendanceDay.update({ where: { id: row.id }, data: NO_LEAVE });
            continue;
          }
          // The other request keeps the split it was approved with (a day logged in carried no
          // leave, so its half is worked out again below).
          const keptPaid = row.loginAt ? 1 : this.shareOf(row, remainingRequest.id).paid;
          await tx.attendanceDay.update({
            where: { id: row.id },
            data: {
              // A day still logged in goes back to open; a closed one is worked out again below.
              ...(row.loginAt && !row.logoutAt ? { dayType: 'open' } : {}),
              leaveRequestId: remainingRequest.id,
              otherLeaveRequestId: null,
              otherLeaveUnpaid: false,
              leaveKind: remainingRequest.kind,
              ...leaveFieldsFor(1, keptPaid, half),
            },
          });
          if (row.loginAt) {
            others.add(remainingRequest.id);
            reclassify.push(row.id);
          } else {
            await this.writeTotals(tx, remainingRequest.id);
          }
        } else if (row.loginAt) {
          await tx.attendanceDay.update({ where: { id: row.id }, data: NO_LEAVE });
          reclassify.push(row.id);
        } else if (row.date.getTime() < today.getTime()) {
          await tx.attendanceDay.update({
            where: { id: row.id },
            data: { dayType: 'absent', closedReason: 'no_login', ...NO_LEAVE },
          });
        } else {
          await tx.attendanceDay.delete({ where: { id: row.id } });
        }
      }
      return { reclassify, others };
    });
    for (const dayId of reclassify) await this.reclassifyWorkedDay(dayId);
    for (const id of others) await this.reallocate(id);
  }

  /**
   * Today's leave when it is a full day of approved leave (one full-day request, or two half
   * days joined) not yet logged in, else null. A half day of leave is not returned: the
   * person works the other half and keeps the leave (owner decision 12 Nov).
   */
  async fullLeaveDayOn(staffId: string, date: Date): Promise<{ dayId: string; requestIds: string[] } | null> {
    const day = await this.prisma.attendanceDay.findUnique({ where: { staffId_date: { staffId, date } } });
    return this.fullLeaveOf(day);
  }

  private fullLeaveOf(
    day: { id: string; loginAt: Date | null; leaveRequestId: string | null; otherLeaveRequestId: string | null } & LeaveDayFields | null,
  ): { dayId: string; requestIds: string[] } | null {
    if (!day || day.loginAt || !day.leaveRequestId || day.leaveHalf) return null;
    if (leaveHalvesOf(day).total !== 2) return null;
    return { dayId: day.id, requestIds: [day.leaveRequestId, day.otherLeaveRequestId].filter((id): id is string => Boolean(id)) };
  }

  /**
   * 3 Dec test round (Agastya: "take a corporate approach"): someone on a full day of
   * approved leave who confirms they are starting work. Only that day of the leave is
   * cancelled, under the person's leave lock:
   * - the day carries no leave any more (it is then opened by the login);
   * - each request covering it loses that date: a request of that one day is cancelled,
   *   one starting or ending on it is shortened, and one running through it is split in
   *   two (the days after it move to a new approved request with the same decision);
   * - every request's paid and unpaid days are worked out again from its days, so the day
   *   goes back to the balance, and approved leave still unpaid from that month on is paid
   *   from it while it lasts (as when a month's leave is credited, payFromNewBalance).
   * Returns null when the day is not a full day of approved leave (nothing changes).
   *
   * `record` runs inside the same transaction with what changed (the audit row, Codex on
   * #264): if it fails, nothing is cancelled.
   */
  async cancelDayForWork(
    staffId: string,
    date: Date,
    record?: (tx: Prisma.TransactionClient, cancelled: CancelledLeaveDay) => Promise<void>,
  ): Promise<CancelledLeaveDay | null> {
    await this.ensureAccrued(staffId);
    const result = await this.underLeaveLock(staffId, async (tx) => {
      const day = await tx.attendanceDay.findUnique({ where: { staffId_date: { staffId, date } } });
      const full = this.fullLeaveOf(day);
      if (!day || !full) return null;
      const halves = leaveHalvesOf(day);
      await tx.attendanceDay.update({
        where: { id: day.id },
        data: {
          dayType: 'open',
          closedReason: null,
          leaveKind: null,
          leaveUnpaid: false,
          leaveHalf: null,
          leavePartUnpaid: false,
          leaveRequestId: null,
          otherLeaveRequestId: null,
          otherLeaveUnpaid: false,
        },
      });
      const requests: CancelledLeaveRequest[] = [];
      for (const requestId of full.requestIds) {
        const request = await tx.leaveRequest.findUnique({ where: { id: requestId } });
        if (!request || request.status !== 'approved') continue;
        requests.push(await this.removeDateFromRequest(tx, request, date));
      }
      for (const change of requests) {
        if (change.outcome !== 'cancelled') await this.writeTotals(tx, change.requestId);
        if (change.splitRequestId) await this.writeTotals(tx, change.splitRequestId);
      }
      const cancelled: CancelledLeaveDay = {
        dayId: day.id,
        date: date.toISOString().slice(0, 10),
        kind: day.leaveKind ?? 'casual',
        paidDays: halvesToDays(halves.paid),
        unpaidDays: halvesToDays(halves.unpaid),
        requests,
      };
      if (record) await record(tx, cancelled);
      return cancelled;
    });
    // The day is back in the balance of its month: approved leave from that month on that
    // was unpaid is paid from it while it lasts.
    if (result && result.paidDays > 0) await this.payFromNewBalance(staffId, monthOf(date));
    return result;
  }

  /** Takes one date out of an approved request (cancel, shorten or split), inside the lock. */
  private async removeDateFromRequest(
    tx: Prisma.TransactionClient,
    request: LeaveRequest,
    date: Date,
  ): Promise<CancelledLeaveRequest> {
    const label = (d: Date) => d.toISOString().slice(0, 10);
    // A part approval covers only its approved dates (MG-Req-Vikram).
    const part = Boolean(request.approvedFromDate && request.approvedToDate);
    const from = part ? (request.approvedFromDate as Date) : request.fromDate;
    const to = part ? (request.approvedToDate as Date) : request.toDate;
    const before = { status: request.status, fromDate: label(from), toDate: label(to), paidDays: request.paidDays, unpaidDays: request.unpaidDays };
    const earlier = date.getTime() > from.getTime() ? await this.leaveDates(from, new Date(date.getTime() - DAY_MS)) : [];
    const later = date.getTime() < to.getTime() ? await this.leaveDates(new Date(date.getTime() + DAY_MS), to) : [];
    if (!earlier.length && !later.length) {
      // Its only leave day: the request is cancelled.
      await tx.leaveRequest.update({ where: { id: request.id }, data: { status: 'cancelled', paidDays: 0, unpaidDays: 0 } });
      return { requestId: request.id, decidedByStaffId: request.decidedByStaffId, outcome: 'cancelled', before, after: { status: 'cancelled' }, splitRequestId: null };
    }
    const keep = earlier.length ? earlier : later;
    const keepFrom = keep[0];
    const keepTo = keep[keep.length - 1];
    if (part) {
      await tx.leaveRequest.update({
        where: { id: request.id },
        data: { approvedFromDate: keepFrom, approvedToDate: keepTo, approvedDays: keep.length },
      });
    } else {
      await tx.leaveRequest.update({
        where: { id: request.id },
        data: { fromDate: keepFrom, toDate: keepTo, days: keep.length },
      });
    }
    if (!earlier.length || !later.length) {
      return {
        requestId: request.id,
        decidedByStaffId: request.decidedByStaffId,
        outcome: 'shortened',
        before,
        after: { status: request.status, fromDate: label(keepFrom), toDate: label(keepTo) },
        splitRequestId: null,
      };
    }
    // Days on both sides: the days after the cancelled one become a request of their own,
    // approved with the same decision.
    const laterFrom = later[0];
    const laterTo = later[later.length - 1];
    const split = await tx.leaveRequest.create({
      data: {
        staffId: request.staffId,
        kind: request.kind,
        fromDate: laterFrom,
        toDate: laterTo,
        half: request.half,
        days: later.length,
        reason: request.reason,
        status: 'approved',
        routedToRole: request.routedToRole,
        routedToStaffId: request.routedToStaffId,
        routeReason: request.routeReason,
        forwardedAt: request.forwardedAt,
        forwardedByStaffId: request.forwardedByStaffId,
        forwardNote: request.forwardNote,
        decidedAt: request.decidedAt,
        decidedByStaffId: request.decidedByStaffId,
        decidedByRole: request.decidedByRole,
        decisionReason: request.decisionReason,
        sentBackAt: request.sentBackAt,
        sentBackByStaffId: request.sentBackByStaffId,
        sentBackNote: request.sentBackNote,
        overturnedAt: request.overturnedAt,
        overturnedByStaffId: request.overturnedByStaffId,
        overturnReason: request.overturnReason,
        createdAt: request.createdAt,
      },
    });
    // Both references move (a day joined from two half days points at a request either way).
    await tx.attendanceDay.updateMany({
      where: { staffId: request.staffId, leaveRequestId: request.id, date: { gt: date } },
      data: { leaveRequestId: split.id },
    });
    await tx.attendanceDay.updateMany({
      where: { staffId: request.staffId, otherLeaveRequestId: request.id, date: { gt: date } },
      data: { otherLeaveRequestId: split.id },
    });
    return {
      requestId: request.id,
      decidedByStaffId: request.decidedByStaffId,
      outcome: 'split',
      before,
      after: { status: request.status, fromDate: label(keepFrom), toDate: label(keepTo), splitFromDate: label(laterFrom), splitToDate: label(laterTo) },
      splitRequestId: split.id,
    };
  }

  /**
   * A working day gets its day type and lateness again, after its half day of
   * leave was added or taken away (half the production is needed on a half
   * day of leave; lateness counts from mid-shift when the first half is on
   * leave). A closed day a Team Lead or Manager changed keeps their change,
   * as in AttendanceService.recalculateDay; an open day only gets its lateness.
   */
  async reclassifyWorkedDay(dayId: string): Promise<void> {
    const day = await this.prisma.attendanceDay.findUnique({ where: { id: dayId } });
    if (!day?.loginAt) return;
    const policy = await this.pricing.current();
    const leaveHalf = day.leaveHalf && day.leaveKind ? day.leaveHalf : null;
    const lateMinutes = lateMinutesFor(day.loginAt, policy, leaveHalf);
    if (!day.logoutAt) {
      await this.prisma.attendanceDay.update({ where: { id: dayId }, data: { lateMinutes } });
      return;
    }
    // A Team Lead's full/half change stays; a day left "leave" after one half of a joined
    // day was overturned is classified again from its production (never stuck open).
    const result = dayResultFor(day, day.productionSeconds, policy, await this.workingDays.isNonWorking(day.date));
    await this.prisma.attendanceDay.update({ where: { id: dayId }, data: { lateMinutes, ...result } });
  }
}
