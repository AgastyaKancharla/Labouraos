import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AttendanceSegment, PricingPolicy } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { PricingService } from '../pricing/pricing.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { AttendanceClock } from './attendance-clock';
import { AttendanceService } from './attendance.service';
import { dayResultFor, deductibleShortfall, monthRange } from './day-rules';
import { dayTally } from './leave-units';
import { LeaveViewer, shownLeaveKind } from './leave-kind-visibility';
import { WorkingDaysService } from './working-days.service';
import { assertPayrollCanCorrect, monthOfDay } from '../finance/payroll-window';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';

import { ATTENDANCE_ROLES } from './attendance.constants';

/** Roles that mark attendance. The CEO does not (Master Guide, Attendance). Lives in attendance.constants (no import cycle with leave.service). */
export { ATTENDANCE_ROLES };

/** Day types a Team Lead or Manager may set with Change day. */
const CHANGEABLE_TO = ['full', 'half'];
/** Day types Change day may start from. Leave goes through the leave flow. */
const CHANGEABLE_FROM = ['full', 'half', 'absent'];

/** Most days one timeline request may cover. */
export const TIMELINE_MAX_DAYS = 31;

export interface TimelineSegment {
  status: string;
  startedAt: string;
  endedAt: string | null;
  source: string;
  approved: boolean | null;
}

export interface TimelineDay {
  id: string;
  date: string;
  dayType: string;
  loginAt: string | null;
  logoutAt: string | null;
  closedReason: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakSeconds: number;
  startOfDaySeconds: number;
  segments: TimelineSegment[];
}

export interface StaffTimeline {
  staff: { id: string; name: string; code: string; role: string };
  from: string;
  to: string;
  days: TimelineDay[];
}

/** A YYYY-MM-DD date as midnight UTC (how AttendanceDay.date is stored). */
function parseIsoDate(raw: string, field: string): Date {
  const value = String(raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} must look like 2026-11-29`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} is not a real date`);
  }
  return date;
}

export interface DayRow {
  id: string;
  date: string;
  dayType: string;
  loginAt: string | null;
  logoutAt: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakSeconds: number;
  breakOverSeconds: number;
  /** Short breaks taken that day (the guide allows two 15-minute breaks a day, plus lunch). */
  breakCount: number;
  /** "Resume my day" presses that day (21 Nov). */
  resumeCount: number;
  idleSeconds: number;
  /** Time in Start of day (22 Nov): unproductive, apart from breaks and idle. */
  startOfDaySeconds: number;
  shortfallSeconds: number;
  makeUpSeconds: number;
  flagged: boolean;
  closedReason: string | null;
  leaveKind: string | null;
  leaveUnpaid: boolean;
  /** "first" or "second" on a day with a half day of leave (owner decision 12 Nov); null otherwise. */
  leaveHalf: string | null;
  /** A full leave day half paid, half unpaid (the balance ran out half way). */
  leavePartUnpaid: boolean;
  /** Set when two half days of leave make this a full leave day. */
  otherLeaveRequestId: string | null;
  change: { byStaffId: string | null; at: string; reason: string | null } | null;
  /**
   * An approved leave request covers this date, but the day never became a
   * leave day (`dayType` stays `absent`) — a stray sign-in that day, even with
   * no production (the "day starts at sign-in" rule, 22 Nov), stops
   * `LeaveService.markDay` from writing `leave` on it (field QA pass, 14 Dec
   * 2026). Display only: never changes `dayType`, never read by payroll
   * (`payroll.service.ts` reads `AttendanceDay` rows directly), and does not
   * say paid or unpaid — that would need re-running the leave balance split
   * `markDay` skipped, which is a pay decision, not a display fix.
   * TODO(owner): should such a day also be reclassified for pay purposes?
   */
  approvedLeaveNotApplied: { leaveRequestId: string; kind: string } | null;
}

/** Day counts are whole or half days since half-day leave (owner decision 12 Nov). */
export interface MonthSummary {
  staff: { id: string; code: string; name: string; role: string };
  month: string;
  fullDays: number;
  halfDays: number;
  absentDays: number;
  offDaysWorked: number;
  /** `other` is a paid leave kind that is not named (menstrual leave): shown to everyone as "Paid leave". */
  paidLeaveDays: { casual: number; emergency: number; other: number; total: number };
  unpaidLeaveDays: number;
  lateLogins: { count: number; days: Array<{ date: string; minutes: number }> };
  productionSeconds: number;
  breakSeconds: number;
  breakOverSeconds: number;
  idleSeconds: number;
  /** Time in Start of day (22 Nov): unproductive. */
  startOfDaySeconds: number;
  shortfallSeconds: number;
  makeUpSeconds: number;
  deductibleShortfallSeconds: number;
  /** Working days in the month: weekly days off and holidays left out. */
  workingDays: number;
  /** Public holidays in the month (paid days off, never absent). */
  holidays: Array<{ date: string; name: string }>;
  days: DayRow[];
}

interface Actor {
  id: string;
  role: string;
}

@Injectable()
export class AttendanceDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly scope: ReportingScopeService,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
    private readonly clock: AttendanceClock,
    private readonly workingDays: WorkingDaysService,
  ) {}

  /**
   * Who may see a person's attendance: the person; their Team Lead; a
   * Manager over them; Finance and the CEO for everyone.
   */
  async canSee(actor: Actor, staffId: string): Promise<boolean> {
    if (actor.id === staffId) return true;
    if (actor.role === 'ceo' || actor.role === 'finance') return true;
    if (actor.role === 'team_lead' || actor.role === 'manager') {
      return this.scope.personIsUnder(actor.id, staffId);
    }
    return false;
  }

  /**
   * Reopen a closed day (decided 21 Nov): the person's Team Lead, a Manager
   * over them or the CEO opens today's ended day again — after a Log out by
   * mistake, or a day closed by hand — with a reason, audited. The person
   * carries on as Available from now; the time in between is not counted.
   * Only today's day: an earlier day is put right with a correction.
   */
  async reopenDay(actor: Actor, dayId: string, body: { reason?: string }): Promise<{ reopened: true; dayId: string }> {
    const reason = String(body?.reason ?? '').trim();
    if (!reason) throw new BadRequestException('A reason is required to reopen a day');
    const day = await this.prisma.attendanceDay.findUnique({ where: { id: dayId } });
    if (!day) throw new NotFoundException('Attendance day not found');
    if (day.staffId === actor.id) throw new ForbiddenException('You cannot reopen your own day: press Resume my day');
    if (!(await this.canManage(actor, day.staffId))) {
      throw new ForbiddenException("Only the person's Team Lead, a Manager over them or the CEO can reopen a day");
    }
    const now = this.clock.now();
    if (day.date.getTime() !== this.attendance.istDate(now).getTime()) {
      throw new BadRequestException('Only today can be reopened: put an earlier day right with a correction');
    }
    if (!day.loginAt) throw new BadRequestException('The person has not logged in today');
    if (!day.logoutAt) throw new BadRequestException('The day is still open');
    await this.attendance.reopen(day, day.staffId, now, { action: 'attendance.day_reopened', actorId: actor.id, reason });
    return { reopened: true, dayId: day.id };
  }

  /**
   * "Log out" a person (owner, 19 Dec 2026): their Team Lead, a Manager over them or the CEO ends the person's open
   * day now (as their own Log out) and signs them out of every device. Never oneself. Audited with the reason.
   */
  async logOutPerson(actor: Actor, staffId: string, body: { reason?: unknown }): Promise<{ loggedOut: true; sessionsEnded: number }> {
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (actor.id === staffId) throw new ForbiddenException('Use Log out for yourself');
    if (!(await this.canManage(actor, staffId))) throw new NotFoundException('Not a person in your team');
    const now = this.clock.now();
    const ended = await this.attendance.endDayBySenior(staffId, now);
    if (!ended) throw new BadRequestException('This person has no open day today');
    const sessions = await this.prisma.staffSession.updateMany({ where: { staffId, revokedAt: null }, data: { revokedAt: now, endedReason: 'logged_out_by_senior' } });
    const person = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { code: true } });
    await this.audit.log({
      actorId: actor.id,
      action: 'attendance.logged_out_by_senior',
      entityType: 'staff',
      entityCode: person?.code ?? staffId,
      after: { loggedOutAt: now.toISOString(), sessionsEnded: sessions.count },
      changedFields: ['logoutAt'],
      reason: reason || null,
    });
    return { loggedOut: true, sessionsEnded: sessions.count };
  }

  /**
   * Who may act on a person's attendance (Change day, corrections): their
   * Team Lead, a Manager over them, or the CEO. Never the person themselves.
   */
  async canManage(actor: Actor, staffId: string): Promise<boolean> {
    if (actor.id === staffId) return false;
    if (actor.role === 'ceo') return true;
    if (actor.role === 'team_lead' || actor.role === 'manager') {
      return this.scope.personIsUnder(actor.id, staffId);
    }
    return false;
  }

  async changeDayType(
    actor: Actor,
    dayId: string,
    body: { dayType?: string; reason?: string },
  ): Promise<DayRow> {
    const dayType = String(body?.dayType ?? '');
    const reason = String(body?.reason ?? '').trim();
    if (!CHANGEABLE_TO.includes(dayType)) {
      throw new BadRequestException('A day can be changed to a full day or a half day');
    }
    if (!reason) {
      throw new BadRequestException('A reason is required to change a day');
    }
    const day = await this.prisma.attendanceDay.findUnique({
      where: { id: dayId },
      include: { staff: { select: { id: true, code: true } } },
    });
    if (!day) throw new NotFoundException('Attendance day not found');
    if (day.staffId === actor.id) {
      throw new ForbiddenException('You cannot change your own day');
    }
    if (!(await this.canManage(actor, day.staffId))) {
      throw new ForbiddenException(
        "Only the person's Team Lead, a Manager over them or the CEO can change a day",
      );
    }
    if (day.dayType === 'open') {
      throw new BadRequestException('The day is still open');
    }
    if (!CHANGEABLE_FROM.includes(day.dayType)) {
      throw new BadRequestException('Only a full, half or absent day can be changed');
    }
    await assertPayrollCanCorrect(this.prisma, [monthOfDay(day.date)], 'This day change');
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const makeUp =
      dayType === 'full'
        ? dayResultFor({ ...day, dayTypeChangedAt: null }, day.productionSeconds, policy, false).makeUpSeconds
        : 0;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.attendanceDay.update({
        where: { id: day.id },
        data: {
          dayType,
          shortfallSeconds: 0,
          makeUpSeconds: makeUp,
          dayTypeChangedById: actor.id,
          dayTypeChangedAt: now,
          dayTypeChangeReason: reason,
        },
        include: { segments: true },
      });
      await recordStatusChange(tx, {
        subjectType: 'attendance_day',
        subjectId: day.id,
        fromStatus: day.dayType,
        toStatus: dayType,
        changedByStaffId: actor.id,
        reason,
        changedAt: now,
      });
      return row;
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'attendance.day_changed',
      entityType: 'attendance_day',
      entityCode: day.staff.code,
      before: {
        date: this.label(day.date),
        dayType: day.dayType,
        shortfallSeconds: day.shortfallSeconds,
      },
      after: { date: this.label(day.date), dayType, shortfallSeconds: 0 },
      reason,
    });
    return this.maskRow(this.dayRow(updated, policy), actor, day.staffId);
  }

  /** History of Change day for one day, newest first. */
  async dayHistory(actor: Actor, dayId: string) {
    const day = await this.prisma.attendanceDay.findUnique({ where: { id: dayId } });
    if (!day) throw new NotFoundException('Attendance day not found');
    if (!(await this.canSee(actor, day.staffId))) {
      throw new ForbiddenException('You cannot see this attendance');
    }
    const rows = await this.prisma.statusHistory.findMany({
      where: { subjectType: 'attendance_day', subjectId: dayId },
      orderBy: { changedAt: 'desc' },
    });
    return rows.map((row) => ({
      from: row.fromStatus,
      to: row.toStatus,
      reason: row.reason,
      changedByStaffId: row.changedByStaffId,
      changedAt: row.changedAt.toISOString(),
    }));
  }

  /**
   * Day timeline (owner decision 29 Nov): every status a person was in, with
   * its start and end, day by day, for their Team Lead, a Manager over them or
   * the CEO (canSee; finance is refused at the route). Newest day first, at
   * most TIMELINE_MAX_DAYS days per request.
   */
  async timeline(actor: Actor, staffId: string, fromRaw: string, toRaw: string): Promise<StaffTimeline> {
    const from = parseIsoDate(fromRaw, 'from');
    const to = parseIsoDate(toRaw, 'to');
    if (from > to) throw new BadRequestException('from must be on or before to');
    const spanDays = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
    if (spanDays > TIMELINE_MAX_DAYS) throw new BadRequestException(`Pick at most ${TIMELINE_MAX_DAYS} days`);
    if (!(await this.canSee(actor, staffId))) {
      throw new ForbiddenException('You cannot see this attendance');
    }
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, name: true, code: true, role: true } });
    if (!staff) throw new NotFoundException('Staff member not found');
    const days = await this.prisma.attendanceDay.findMany({
      where: { staffId, date: { gte: from, lte: to } },
      include: { segments: { orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }] } },
      orderBy: { date: 'desc' },
    });
    return {
      staff,
      from: fromRaw,
      to: toRaw,
      days: days.map((day) => ({
        id: day.id,
        date: day.date.toISOString().slice(0, 10),
        dayType: day.dayType,
        loginAt: day.loginAt?.toISOString() ?? null,
        logoutAt: day.logoutAt?.toISOString() ?? null,
        closedReason: day.closedReason,
        lateMinutes: day.lateMinutes,
        productionSeconds: day.productionSeconds,
        breakSeconds: day.breakSeconds,
        startOfDaySeconds: day.startOfDaySeconds,
        segments: day.segments.map((segment) => ({
          status: segment.status,
          startedAt: segment.startedAt.toISOString(),
          endedAt: segment.endedAt?.toISOString() ?? null,
          source: segment.source,
          approved: segment.status === 'system_problem' ? Boolean(segment.approvedAt) : null,
        })),
      })),
    };
  }

  async monthSummary(actor: Actor, staffId: string, month: string): Promise<MonthSummary> {
    if (!(await this.canSee(actor, staffId))) {
      throw new ForbiddenException('You cannot see this attendance');
    }
    return this.summaryFor(staffId, month, actor);
  }

  /** The month summary without an access check. Callers check access first. */
  async summaryFor(staffId: string, month: string, viewer?: LeaveViewer | null): Promise<MonthSummary> {
    const range = monthRange(month);
    if (!range) throw new BadRequestException('month must look like 2026-11');
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, code: true, name: true, role: true },
    });
    if (!staff) throw new NotFoundException('Staff account not found');
    // The tally reads the true kind; only the days that go out are masked for the viewer.
    const rows = await this.rawRowsBetween(staffId, range.from, range.to);
    const summary: MonthSummary = {
      staff,
      month,
      fullDays: 0,
      halfDays: 0,
      absentDays: 0,
      offDaysWorked: 0,
      paidLeaveDays: { casual: 0, emergency: 0, other: 0, total: 0 },
      unpaidLeaveDays: 0,
      lateLogins: { count: 0, days: [] },
      productionSeconds: 0,
      breakSeconds: 0,
      breakOverSeconds: 0,
      idleSeconds: 0,
      startOfDaySeconds: 0,
      shortfallSeconds: 0,
      makeUpSeconds: 0,
      deductibleShortfallSeconds: 0,
      workingDays: 0,
      holidays: [],
      days: rows.map((row) => this.maskRow(row, viewer, staffId)),
    };
    const todayKey = this.label(this.attendance.istDate(this.clock.now()));
    for (const row of rows) {
      if (row.dayType === 'off') summary.offDaysWorked += 1;
      if (row.dayType !== 'open') {
        // Whole and half days: a half day of leave is half leave and a working half
        // (absent only once the day has passed).
        const tally = dayTally(row, row.date < todayKey);
        summary.fullDays += tally.fullHalves / 2;
        summary.halfDays += tally.halfDays;
        summary.absentDays += tally.absentHalves / 2;
        summary.unpaidLeaveDays += tally.unpaidLeaveHalves / 2;
        summary.paidLeaveDays.emergency += tally.emergencyPaidHalves / 2;
        summary.paidLeaveDays.other += tally.menstrualPaidHalves / 2;
        summary.paidLeaveDays.casual += (tally.paidLeaveHalves - tally.emergencyPaidHalves - tally.menstrualPaidHalves) / 2;
      }
      if (row.lateMinutes > 0) {
        summary.lateLogins.days.push({ date: row.date, minutes: row.lateMinutes });
      }
      summary.productionSeconds += row.productionSeconds;
      summary.breakSeconds += row.breakSeconds;
      summary.breakOverSeconds += row.breakOverSeconds;
      summary.idleSeconds += row.idleSeconds;
      summary.startOfDaySeconds += row.startOfDaySeconds;
      if (row.dayType !== 'open') {
        summary.shortfallSeconds += row.shortfallSeconds;
        summary.makeUpSeconds += row.makeUpSeconds;
      }
    }
    summary.paidLeaveDays.total =
      summary.paidLeaveDays.casual + summary.paidLeaveDays.emergency + summary.paidLeaveDays.other;
    summary.lateLogins.count = summary.lateLogins.days.length;
    summary.deductibleShortfallSeconds = deductibleShortfall(
      summary.shortfallSeconds,
      summary.makeUpSeconds,
    );
    const calendar = await this.workingDays.calendar(range.from, range.to);
    summary.workingDays = calendar.workingDates.length;
    summary.holidays = calendar.holidays.map((holiday) => ({
      date: this.label(holiday.date),
      name: holiday.name,
    }));
    return summary;
  }

  /**
   * Day rows for one person between two IST dates (inclusive), oldest first. The leave kind is
   * masked for the viewer (menstrual leave shows as "paid_other" unless she, the CEO or HR
   * looks); with no viewer it is always masked.
   */
  async rowsBetween(staffId: string, from: Date, to: Date, viewer?: LeaveViewer | null): Promise<DayRow[]> {
    return (await this.rawRowsBetween(staffId, from, to)).map((row) => this.maskRow(row, viewer, staffId));
  }

  /** A day row with its leave kind as this viewer may see it (leave-kind-visibility.ts). */
  maskRow(row: DayRow, viewer: LeaveViewer | null | undefined, ownerId: string): DayRow {
    const leaveKind = shownLeaveKind(row.leaveKind, viewer, ownerId);
    const unapplied = row.approvedLeaveNotApplied;
    const maskedUnappliedKind = unapplied ? shownLeaveKind(unapplied.kind, viewer, ownerId) : null;
    const approvedLeaveNotApplied =
      unapplied && maskedUnappliedKind !== unapplied.kind ? { ...unapplied, kind: maskedUnappliedKind as string } : unapplied;
    if (leaveKind === row.leaveKind && approvedLeaveNotApplied === row.approvedLeaveNotApplied) return row;
    return { ...row, leaveKind, approvedLeaveNotApplied };
  }

  /** Day rows with the true leave kind: for the tally and nothing that leaves the server. */
  private async rawRowsBetween(staffId: string, from: Date, to: Date): Promise<DayRow[]> {
    const policy = await this.pricing.current();
    const days = await this.prisma.attendanceDay.findMany({
      where: { staffId, date: { gte: from, lte: to } },
      include: { segments: true },
      orderBy: { date: 'asc' },
    });
    const unapplied = days.some((day) => day.dayType === 'absent')
      ? await this.approvedLeaveNotAppliedByDate(staffId, from, to)
      : new Map<string, { leaveRequestId: string; kind: string }>();
    return days.map((day) => this.dayRow(day, policy, day.dayType === 'absent' ? unapplied.get(this.label(day.date)) ?? null : null));
  }

  /**
   * Approved leave requests that cover a date in [from, to] for this staff member, keyed by
   * date label — used only to flag an `absent` day an approved leave should have covered
   * (`DayRow.approvedLeaveNotApplied`, field QA pass, 14 Dec 2026). A date already written as
   * `leave` is not looked up again (the `some('absent')` check above skips the query
   * entirely when nothing in range is `absent`).
   */
  private async approvedLeaveNotAppliedByDate(
    staffId: string,
    from: Date,
    to: Date,
  ): Promise<Map<string, { leaveRequestId: string; kind: string }>> {
    const requests = await this.prisma.leaveRequest.findMany({
      where: { staffId, status: 'approved', fromDate: { lte: to }, toDate: { gte: from } },
      select: { id: true, kind: true, fromDate: true, toDate: true, approvedFromDate: true, approvedToDate: true },
    });
    const byDate = new Map<string, { leaveRequestId: string; kind: string }>();
    const DAY_MS = 24 * 3600 * 1000;
    for (const request of requests) {
      const start = new Date(Math.max((request.approvedFromDate ?? request.fromDate).getTime(), from.getTime()));
      const end = new Date(Math.min((request.approvedToDate ?? request.toDate).getTime(), to.getTime()));
      for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
        byDate.set(this.label(new Date(t)), { leaveRequestId: request.id, kind: request.kind });
      }
    }
    return byDate;
  }

  /**
   * Marks `absent` for everyone who marks attendance and has no day on that
   * date: no login and no approved leave. Weekly days off and holidays are skipped, and so
   * are dates before the account was created or before the joining date the CEO
   * entered. Dates before the go-live date in Settings are never marked: those days
   * are handled outside the app (owner decision 12 Nov). Runs nightly for yesterday.
   */
  async markAbsentDays(
    date?: Date,
    staffIds?: string[],
  ): Promise<{ date: string; marked: number }> {
    const target = date ?? this.yesterday();
    const label = this.label(target);
    if (await this.workingDays.isNonWorking(target)) {
      return { date: label, marked: 0 };
    }
    const goLive = (await this.pricing.current()).goLiveDate;
    if (goLive && target.getTime() < goLive.getTime()) {
      return { date: label, marked: 0 };
    }
    const endOfDate = new Date(target.getTime() + 24 * 3600 * 1000 - 5.5 * 3600 * 1000);
    const people = await this.prisma.staff.findMany({
      where: {
        role: { in: ATTENDANCE_ROLES },
        status: 'active',
        // Owner accounts are never marked absent: they have no attendance (owner decision 14 Nov).
        ...NOT_OWNER_ACCOUNT,
        createdAt: { lt: endOfDate },
        OR: [{ joinedOn: null }, { joinedOn: { lte: target } }],
        ...(staffIds ? { id: { in: staffIds } } : {}),
      },
      select: { id: true },
    });
    let marked = 0;
    for (const person of people) {
      const existing = await this.prisma.attendanceDay.findUnique({
        where: { staffId_date: { staffId: person.id, date: target } },
        select: { id: true },
      });
      if (existing) continue;
      await this.prisma.attendanceDay.create({
        data: {
          staffId: person.id,
          date: target,
          dayType: 'absent',
          closedReason: 'no_login',
        },
      });
      marked += 1;
    }
    return { date: label, marked };
  }

  /** The last `count` IST dates before today, oldest first (yesterday last). */
  recentDays(count: number): Date[] {
    const yesterday = this.yesterday();
    return Array.from({ length: count }, (_, i) => new Date(yesterday.getTime() - (count - 1 - i) * 24 * 3600 * 1000));
  }

  private yesterday(): Date {
    const today = this.attendance.istDate(this.clock.now());
    return new Date(today.getTime() - 24 * 3600 * 1000);
  }

  private dayRow(
    day: {
      id: string;
      date: Date;
      dayType: string;
      loginAt: Date | null;
      logoutAt: Date | null;
      lateMinutes: number;
      productionSeconds: number;
      breakSeconds: number;
      idleSeconds: number;
      startOfDaySeconds?: number;
      shortfallSeconds: number;
      makeUpSeconds: number;
      flagged: boolean;
      closedReason: string | null;
      leaveKind: string | null;
      leaveUnpaid: boolean;
      leaveHalf: string | null;
      leavePartUnpaid: boolean;
      otherLeaveRequestId: string | null;
      dayTypeChangedById: string | null;
      dayTypeChangedAt: Date | null;
      dayTypeChangeReason: string | null;
      resumeCount?: number;
      segments: AttendanceSegment[];
    },
    policy: PricingPolicy,
    approvedLeaveNotApplied: { leaveRequestId: string; kind: string } | null = null,
  ): DayRow {
    return {
      id: day.id,
      date: this.label(day.date),
      dayType: day.dayType,
      loginAt: day.loginAt?.toISOString() ?? null,
      logoutAt: day.logoutAt?.toISOString() ?? null,
      lateMinutes: day.lateMinutes,
      productionSeconds: day.productionSeconds,
      breakSeconds: day.breakSeconds,
      breakOverSeconds: this.breakOverSeconds(day.segments, policy, day.logoutAt),
      breakCount: day.segments.filter((segment) => segment.status === 'short_break').length,
      resumeCount: day.resumeCount ?? 0,
      idleSeconds: day.idleSeconds,
      startOfDaySeconds: day.startOfDaySeconds ?? 0,
      shortfallSeconds: day.dayType === 'open' ? 0 : day.shortfallSeconds,
      makeUpSeconds: day.dayType === 'open' ? 0 : day.makeUpSeconds,
      flagged: day.flagged,
      closedReason: day.closedReason,
      leaveKind: day.leaveKind,
      leaveUnpaid: day.leaveUnpaid,
      leaveHalf: day.leaveKind ? day.leaveHalf : null,
      leavePartUnpaid: day.leavePartUnpaid,
      otherLeaveRequestId: day.otherLeaveRequestId,
      approvedLeaveNotApplied,
      change: day.dayTypeChangedAt
        ? {
            byStaffId: day.dayTypeChangedById,
            at: day.dayTypeChangedAt.toISOString(),
            reason: day.dayTypeChangeReason,
          }
        : null,
    };
  }

  /** Break time past the allowance, break by break (15 min short, 30 min lunch). */
  breakOverSeconds(
    segments: AttendanceSegment[],
    policy: PricingPolicy,
    dayEnd: Date | null,
  ): number {
    const now = dayEnd ?? this.clock.now();
    let over = 0;
    for (const segment of segments) {
      if (segment.status !== 'short_break' && segment.status !== 'lunch') continue;
      const end = segment.endedAt ?? now;
      const seconds = Math.max(0, Math.floor((end.getTime() - segment.startedAt.getTime()) / 1000));
      const allowance =
        (segment.status === 'lunch' ? policy.lunchMinutes : policy.shortBreakMinutes) * 60;
      over += Math.max(0, seconds - allowance);
    }
    return over;
  }

  private label(date: Date): string {
    return date.toISOString().slice(0, 10);
  }
}
