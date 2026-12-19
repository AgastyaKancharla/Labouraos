import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { AttendanceDay, AttendanceSegment, Prisma, PricingPolicy } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { NotificationService } from '../notification/notification.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { AttendanceClock } from './attendance-clock';
import {
  AFTER_CALL_HOLD_GRACE_MS,
  AFTER_CALL_HOLD_MAX_MS,
  AFTER_CALL_NOTES_MS,
  BREAK_STATUSES,
  IDLE_PROMPT_MINUTES,
  IDLE_STATUS,
  PRESENCE_TIMEOUT_MINUTES,
  PRODUCTION_STATUSES,
  START_OF_DAY_STATUS,
  isStaffPickedStatus,
  startsDayAtSignIn,
} from './attendance.constants';
import { AuditService } from '../../common/audit/audit.service';
import { shiftFor, shiftStartOnDate as shiftStartOn, withShift, type StaffShift } from './staff-shift';

export { shiftStartOnDate as shiftStartOn } from './staff-shift';
import { dayResultFor, lateMinutesFor, productionTargetSeconds } from './day-rules';
import { WorkingDaysService } from './working-days.service';
import { leaveHalvesOf } from './leave-units';
import { isOwnerAccount } from '../staff/owner-account';
import { codedError } from '../../common/http/coded-error';
import { LeaveService, type CancelledLeaveDay } from './leave.service';
import { istDateLabel } from '../notification/notification-sources.service';

const AGENT_ROLES = ['call_agent', 'field_agent'];

/** Starting work on a day of approved leave without confirming it (3 Dec test round). */
export const ON_APPROVED_LEAVE_MESSAGE =
  "You're on approved leave today. If you start work, today's leave is cancelled and the day goes back to your leave balance.";

/** On call with no open call record behind it ends after this grace (the end webhook is late or never comes). */
export const CALL_STATUS_GRACE_MS = 2 * 60 * 1000;
/** "Resume my day" waits this long after Log out (no Log out / Resume loops). */
export const RESUME_COOLDOWN_MS = 2 * 60 * 1000;
/** On call never lasts longer than this, even with a call record still open. */
export const CALL_STATUS_MAX_MS = 2 * 60 * 60 * 1000;

/**
 * When an Available person becomes Idle (decided 21 Nov), whichever comes first:
 * - away: no sign of an open, visible console or Laboura Field (any heartbeat)
 *   for PRESENCE_TIMEOUT_MINUTES (+ the prompt minute);
 * - quiet: no click, key, call or saved work for the "Still there?" setting
 *   (idleAfterMinutes, 30 by default) and no answer in the prompt minute.
 * Both count from the start of the current Available period at the earliest,
 * so a call (On call → After-call notes → Available) starts them again.
 */
export function idleDeadline(
  day: { lastHeartbeatAt: Date | null; lastActiveAt: Date | null },
  availableSince: Date,
  stillThereMinutes: number,
): Date {
  const since = availableSince.getTime();
  const seen = Math.max(day.lastHeartbeatAt?.getTime() ?? since, since);
  const active = Math.max(day.lastActiveAt?.getTime() ?? day.lastHeartbeatAt?.getTime() ?? since, since);
  const awayAt = seen + (PRESENCE_TIMEOUT_MINUTES + IDLE_PROMPT_MINUTES) * 60_000;
  const quietAt = active + (stillThereMinutes + IDLE_PROMPT_MINUTES) * 60_000;
  return new Date(Math.min(awayAt, quietAt));
}

/** Meetings, training and one-to-ones: production, shown apart on the attendance screen. */
const MEETING_STATUSES = ['team_meeting', 'training', 'one_to_one'];

/** One status period of today, oldest first (the "Today so far" timeline). */
export interface TodaySegment {
  status: string;
  startedAt: string;
  endedAt: string | null;
  /** Who set it: staff, phone_system, check_in, idle_detector, correction. */
  source: string;
  /** System problem only: whether a Team Lead approved it (it counts as production only then). */
  approved: boolean | null;
}

/** The attendance settings the screen needs to show allowances and ask "Still there?". */
export interface TodayPolicy {
  productionHoursFullDay: number;
  lateGraceMinutes: number;
  shortBreakMinutes: number;
  lunchMinutes: number;
  /** "Still there?" after this many minutes Available with no call and no click (CEO setting, 30 by default). */
  idleAfterMinutes: number;
  idlePromptMinutes: number;
  /** A console or Laboura Field not open and visible for this long counts as away (Idle). */
  presenceMinutes: number;
}

export interface TodayView {
  date: string;
  status: string | null;
  loginAt: string | null;
  logoutAt: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakSeconds: number;
  idleSeconds: number;
  /** Time in Start of day (decided 22 Nov): unproductive, shown apart from breaks and idle. */
  startOfDaySeconds?: number;
  /**
   * Field agents: false while today's day has no saved location (it opened at
   * sign-in without one); Laboura Field then saves it with POST /attendance/login.
   */
  locationSaved?: boolean;
  /** The day opens at sign-in in Start of day for this person (call and field agents, Team Leads, Managers; 22 Nov). */
  startsAtSignIn?: boolean;
  /**
   * Not started yet and today is a full day of approved leave (3 Dec test round): the day
   * does not open at sign-in; the screen warns that starting work cancels today's leave, and
   * POST /attendance/login with `cancelTodaysLeave: true` starts it (refused without it:
   * ON_APPROVED_LEAVE). A half day of leave is never this: the other half is worked.
   */
  onApprovedLeave?: boolean;
  shortfallSeconds: number;
  /** The person's own shift (decided 21 Nov), or the company shift when they have none. */
  clocks: { shiftStart: string; shiftEnd: string; now: string };
  /** True when shiftStart / shiftEnd are the person's own shift, false for the company shift. */
  ownShift: boolean;
  /**
   * The day ended with Log out today: the person may press "Resume my day"
   * (decided 21 Nov, recorded). False before login, while open, after the
   * night clean-up and on an owner account (it simply logs in again).
   */
  canResume: boolean;
  /** "Resume my day" presses today. */
  resumeCount?: number;
  flagged: boolean;
  closedReason: string | null;
  dayType: string;
  /** "first" or "second" on a day with a half day of leave: half the production is needed. */
  leaveHalf?: string | null;
  /** When the current status started (null before login and after logout). */
  statusSince: string | null;
  shortBreakSeconds: number;
  shortBreaks: number;
  lunchSeconds: number;
  meetingSeconds: number;
  segments: TodaySegment[];
  policy: TodayPolicy;
  /**
   * Owner account (owner decision 14 Nov): no attendance is tracked. The day
   * starts by itself, never late, and only carries the live status the phone
   * system routes calls by.
   */
  ownerAccount: boolean;
}

@Injectable()
export class AttendanceService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly reviewFlags: ReviewFlagService,
    private readonly clock: AttendanceClock,
    private readonly workingDays: WorkingDaysService,
    @Optional() private readonly bells?: NotificationSourcesService,
    @Optional() private readonly live?: LiveEventsService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly notificationService?: NotificationService,
    @Optional() private readonly leave?: LeaveService,
  ) {}

  /** Once at start-up, outside tests, in the background (B11, 5 Dec). */
  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.absentForNoWork(this.clock.now()).catch((error: unknown) => {
      this.logger.warn(`Attendance 0-minute day repair failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /**
   * Closed days of this month saved as "Half day" with no production at all (before 5 Dec a
   * 0-minute day counted as a half day) now count as absent, like classifyDay. Only days nobody
   * changed by hand and with no half day of leave; only this month, which payroll has not closed.
   */
  async absentForNoWork(now: Date): Promise<number> {
    const ist = new Date(now.getTime() + 330 * 60_000);
    const monthStart = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1));
    const done = await this.prisma.attendanceDay.updateMany({
      where: { date: { gte: monthStart }, dayType: 'half', productionSeconds: 0, logoutAt: { not: null }, dayTypeChangedAt: null, leaveHalf: null },
      data: { dayType: 'absent', shortfallSeconds: 0, makeUpSeconds: 0 },
    });
    return done.count;
  }

  /** The person's own shift, or the company shift (decided 21 Nov). */
  async shiftOf(staffId: string, policy?: PricingPolicy): Promise<StaffShift> {
    const [staff, current] = await Promise.all([
      this.prisma.staff.findUnique({ where: { id: staffId }, select: { shiftStart: true, shiftEnd: true } }),
      policy ? Promise.resolve(policy) : this.pricing.current(),
    ]);
    return shiftFor(staff, current);
  }

  /**
   * Tells the person's open screens that their status changed (live channel
   * `attendance_status`), so the header menu follows the phone system, the
   * idle detector and the end of the day without waiting for its next poll.
   * Never blocks attendance.
   */
  private announce(staffId: string, status: string | null, since: Date | null): void {
    if (!this.live) return;
    try {
      this.live.publish(staffId, 'attendance_status', {
        status,
        since: since ? since.toISOString() : null,
      });
    } catch (error) {
      this.logger.warn(`Live status event failed: ${(error as Error).message}`);
    }
  }

  /** A bell never blocks attendance: failures are logged, not thrown. */
  private async bell(label: string, run: (bells: NotificationSourcesService) => Promise<unknown>) {
    if (!this.bells) return;
    try {
      await run(this.bells);
    } catch (error) {
      this.logger.warn(`Bell "${label}" failed: ${(error as Error).message}`);
    }
  }

  /**
   * Applies the automatic statuses (back from after-call notes, idle, break
   * overrun alerts) for everyone whose day is open now. The notification
   * sweep calls it, because an idle agent's own screen sends nothing.
   */
  async refreshOpenDays(): Promise<{ refreshed: number }> {
    const now = this.clock.now();
    const open = await this.prisma.attendanceDay.findMany({
      where: { date: this.istDate(now), logoutAt: null, dayType: 'open', loginAt: { not: null } },
      select: { staffId: true },
    });
    for (const day of open) {
      await this.applyAutomatic(day.staffId, now);
    }
    return { refreshed: open.length };
  }

  /**
   * POST /attendance/login (kept for compatibility, 22 Nov). For call and field
   * agents, Team Leads and Managers the day already opened at sign-in (in Start
   * of day); for them this only opens it if it is not open yet (as at sign-in)
   * and saves a field agent's location when the sign-in had none.
   */
  async login(
    staffId: string,
    body: { latitude?: number; longitude?: number; loginAt?: string; cancelTodaysLeave?: boolean },
  ): Promise<TodayView> {
    return this.startDay(staffId, body, 'button');
  }

  /**
   * The first successful sign-in of the IST day (web console or Laboura Field)
   * opens the attendance day in Start of day (Master Guide rev 206, decided
   * 22 Nov) for call agents, field agents, Team Leads and Managers. Lateness is
   * measured from this sign-in. A day already open is left alone; a day that
   * ended (Log out — Resume my day carries on — or closed by a senior or the
   * night job) is never reopened by signing in. CEO, Finance and owner accounts
   * are unchanged. Never throws: a sign-in never fails because of attendance.
   */
  async openAtSignIn(staffId: string, location: { latitude?: number; longitude?: number } = {}): Promise<boolean> {
    try {
      const staff = await this.requireStaff(staffId);
      if (!startsDayAtSignIn(staff)) return false;
      const now = this.clock.now();
      const day = await this.prisma.attendanceDay.findUnique({
        where: { staffId_date: { staffId, date: this.istDate(now) } },
        select: { loginAt: true, logoutAt: true },
      });
      if (day?.logoutAt || day?.loginAt) return false;
      // On a full day of approved leave the day does not open by itself (3 Dec test round): the
      // screen asks first, and only "Start work and cancel today's leave" opens it.
      if (await this.leave?.fullLeaveDayOn(staffId, this.istDate(now))) return false;
      await this.startDay(staffId, location, 'sign_in');
      return true;
    } catch (error) {
      this.logger.warn(`Day start at sign-in failed: ${(error as Error).message}`);
      return false;
    }
  }

  private async startDay(
    staffId: string,
    body: { latitude?: number; longitude?: number; loginAt?: string; cancelTodaysLeave?: boolean },
    via: 'button' | 'sign_in',
  ): Promise<TodayView> {
    const now = this.clock.now();
    const staff = await this.requireStaff(staffId);
    const policy = await this.pricing.current();
    const date = this.istDate(now);
    let existing = await this.prisma.attendanceDay.findUnique({
      where: { staffId_date: { staffId, date } },
    });
    const owner = isOwnerAccount(staff);
    if (!owner && this.leave && existing && !existing.loginAt && !existing.logoutAt && (await this.leave.fullLeaveDayOn(staffId, date))) {
      // 3 Dec test round (Agastya: "take a corporate approach"): starting work on a day of
      // approved leave cancels that day of the leave, and the person confirms it first. Never
      // attendance and paid leave for the same day. A half day of leave is kept (not here).
      if (body.cancelTodaysLeave !== true) {
        throw codedError(HttpStatus.CONFLICT, 'ON_APPROVED_LEAVE', ON_APPROVED_LEAVE_MESSAGE);
      }
      // The audit row is written in the same transaction as the cancellation (Codex on #264):
      // no leave is cancelled without it.
      const prepared = this.audit ? await this.audit.prepare() : null;
      const cancelled = await this.leave.cancelDayForWork(staffId, date, async (tx, change) => {
        if (!this.audit || !prepared) return;
        await this.audit.log(
          {
            actorId: staffId,
            action: 'leave.day_cancelled_by_work',
            entityType: 'leave_request',
            entityCode: staff.code,
            before: { cancelledDate: change.date, requests: change.requests.map((r) => ({ id: r.requestId, ...r.before })) },
            after: {
              cancelledDate: change.date,
              requests: change.requests.map((r) => ({ id: r.requestId, outcome: r.outcome, splitRequestId: r.splitRequestId, ...r.after })),
            },
            reason: 'Started work on a day of approved leave',
          },
          tx,
          prepared,
        );
      });
      if (cancelled) await this.bell('leave day cancelled', (bells) => this.ringLeaveDayCancelled(bells, staffId, cancelled, now));
      existing = await this.prisma.attendanceDay.findUnique({ where: { staffId_date: { staffId, date } } });
    }
    if (existing?.logoutAt) {
      // An owner account has no attendance: ending the day only stops the live
      // status, so starting again reopens it (owner decision 14 Nov).
      if (owner) return this.reopenOwnerDay(existing.id, staffId, now);
      // Log in once a day (17 Nov): the day ended with Log out (or was closed at night).
      // After Log out the same day the person presses "Resume my day" instead (decided 21 Nov).
      throw codedError(
        HttpStatus.BAD_REQUEST,
        'DAY_ALREADY_ENDED',
        existing.closedReason === 'logout'
          ? 'This day was ended with Log out: press Resume my day to carry on'
          : 'This day is already closed: log in again tomorrow',
      );
    }
    const validLocation = this.validCoordinate(body.latitude, body.longitude);
    if (existing?.loginAt) {
      // The day opened at sign-in without a location (22 Nov): Laboura Field saves it now.
      if (staff.role === 'field_agent' && existing.loginLat === null && validLocation) {
        await this.prisma.attendanceDay.update({
          where: { id: existing.id },
          data: { loginLat: body.latitude as number, loginLng: body.longitude as number },
        });
      }
      return this.today(staffId);
    }
    let loginLat: number | null = null;
    let loginLng: number | null = null;
    if (owner || via === 'sign_in') {
      // No location rule for an owner account: its day can start by itself. A location sent is kept.
      // At sign-in a field agent's location is kept when the app sent one; otherwise Laboura Field saves it next.
      if (validLocation) {
        loginLat = body.latitude as number;
        loginLng = body.longitude as number;
      }
    } else if (staff.role === 'field_agent') {
      if (!this.validCoordinate(body.latitude, body.longitude)) {
        throw new BadRequestException('Field agents save their location at login');
      }
      loginLat = body.latitude as number;
      loginLng = body.longitude as number;
    }
    // Call and field agents, Team Leads and Managers start in Start of day and pick a status (22 Nov).
    const firstStatus = startsDayAtSignIn(staff) ? START_OF_DAY_STATUS : 'available';
    // A login on a leave day (full day, or two halves joined) makes it a working day with normal
    // lateness; on a half day of leave the working half starts mid-shift when the first half is off.
    // Owner accounts are never late (owner decision 14 Nov).
    // Lateness counts from the person's own shift (decided 21 Nov).
    const shift = shiftFor(staff, policy);
    // Nobody is late on a weekly day off or a holiday: that day is make-up time (29 Nov browser test:
    // a Sunday login showed "Late 1 h 35 min").
    const offDay = await this.workingDays.isNonWorking(date);
    const lateMinutes =
      owner || offDay ? 0 : this.lateMinutes(now, withShift(policy, shift), existing?.leaveKind ? existing.leaveHalf : null);
    if (existing) {
      // A day marked absent or leave before the person logged in becomes a
      // working day. The leave fields stay so the leave flow can see them.
      await this.prisma.attendanceDay.update({
        where: { id: existing.id },
        data: {
          loginAt: now,
          loginLat,
          loginLng,
          lateMinutes,
          lastHeartbeatAt: now,
          lastActiveAt: now,
          dayType: 'open',
          closedReason: null,
          segments: {
            create: { staffId, status: firstStatus, startedAt: now, source: 'staff' },
          },
        },
      });
      this.announce(staffId, firstStatus, now);
      return this.today(staffId);
    }
    try {
      await this.createLoginDay(staffId, date, now, loginLat, loginLng, lateMinutes, firstStatus);
    } catch (error) {
      // Log in tapped twice (or from two screens) at the same moment: the other request
      // started the day, so this one simply shows it (17 Nov: Log in never errors on a double tap).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return this.today(staffId);
      throw error;
    }
    this.announce(staffId, firstStatus, now);
    return this.today(staffId);
  }

  /** Tells whoever approved the leave that a day of it was cancelled because the person started work. */
  private async ringLeaveDayCancelled(bells: NotificationSourcesService, staffId: string, cancelled: CancelledLeaveDay, now: Date) {
    const dir = await bells.directory();
    const person = dir.get(staffId);
    if (!person) return;
    const day = istDateLabel(new Date(`${cancelled.date}T00:00:00.000Z`));
    const title = `${person.name} (${person.code}) started work on ${day}`;
    const body = 'That day of their approved leave is cancelled and goes back to their leave balance.';
    for (const change of cancelled.requests) {
      const approver = change.decidedByStaffId && change.decidedByStaffId !== staffId ? dir.get(change.decidedByStaffId) : null;
      const drafts = bells.drafts(
        [approver],
        { kind: 'leave_day_cancelled', title, body, subjectType: 'leave_request', subjectId: `${change.requestId}:${cancelled.date}`, once: true },
        { id: change.requestId },
      );
      for (const draft of drafts) await this.notificationService?.open(draft, now);
    }
  }

  private async createLoginDay(
    staffId: string,
    date: Date,
    now: Date,
    loginLat: number | null,
    loginLng: number | null,
    lateMinutes: number,
    firstStatus: string,
  ): Promise<void> {
    await this.prisma.attendanceDay.create({
      data: {
        staffId,
        date,
        loginAt: now,
        loginLat,
        loginLng,
        lateMinutes,
        lastHeartbeatAt: now,
        lastActiveAt: now,
        dayType: 'open',
        segments: {
          create: {
            staffId,
            status: firstStatus,
            startedAt: now,
            source: 'staff',
          },
        },
      },
    });
  }

  /**
   * Log out ends the working day (17 Nov: the old "End my day"). Tapping it
   * again, from a second screen, or after the night job already closed the
   * day is not an error: the ended day is shown as it is.
   */
  async logout(staffId: string): Promise<TodayView> {
    const now = this.clock.now();
    const day = await this.findOpenDay(staffId, now);
    if (!day) {
      const ended = await this.prisma.attendanceDay.findUnique({
        where: { staffId_date: { staffId, date: this.istDate(now) } },
        select: { loginAt: true, logoutAt: true },
      });
      if (ended?.loginAt && ended.logoutAt) return this.today(staffId);
      throw codedError(HttpStatus.BAD_REQUEST, 'DAY_NOT_STARTED', 'Log in before logging out');
    }
    await this.finishDay(day.id, now, 'logout', false);
    return this.today(staffId);
  }

  async setStatus(staffId: string, status: string): Promise<TodayView> {
    if (!isStaffPickedStatus(status)) {
      throw new BadRequestException(
        'On call, after-call notes, on visit, travelling and idle cannot be set by hand',
      );
    }
    const now = this.clock.now();
    await this.applyAutomatic(staffId, now);
    const day = await this.openDay(staffId, now);
    await this.switchStatus(day.id, staffId, status, 'staff', now);
    return this.today(staffId);
  }

  /**
   * POST /attendance/heartbeat (decided 21 Nov). Two kinds:
   * - `presence`: the console or Laboura Field is open and visible (sent about
   *   once a minute without any input). Keeps the person present; never ends Idle.
   * - `activity` (the default, also what older apps send): a click, a key or a
   *   tap. Starts the "Still there?" clock again and brings an Idle person back.
   */
  async heartbeat(staffId: string, kind: 'presence' | 'activity' = 'activity'): Promise<TodayView> {
    const now = this.clock.now();
    await this.applyAutomatic(staffId, now);
    const day = await this.openDay(staffId, now);
    if (kind === 'activity') {
      const current = await this.openSegment(day.id);
      if (current?.status === IDLE_STATUS) {
        await this.switchStatus(day.id, staffId, 'available', 'staff', now);
      }
    }
    if (kind === 'activity') {
      await this.prisma.attendanceDay.update({ where: { id: day.id }, data: { lastHeartbeatAt: now, lastActiveAt: now } });
    } else {
      await this.prisma.attendanceDay.update({ where: { id: day.id }, data: { lastHeartbeatAt: now } });
    }
    return this.today(staffId);
  }

  /**
   * Saved work counts as activity (decided 21 Nov: in Laboura Field interview
   * attendance, registrations and selections are work, not idle): the person
   * is present, the "Still there?" clock starts again and Idle ends. Called for
   * the person's own writes (AttendanceActivityInterceptor). A day that is not
   * open is left alone; never throws.
   */
  async noteActivity(staffId: string): Promise<void> {
    try {
      const now = this.clock.now();
      const day = await this.findOpenDay(staffId, now);
      if (!day) return;
      await this.applyAutomatic(staffId, now);
      const current = await this.openSegment(day.id);
      if (current?.status === IDLE_STATUS) {
        await this.switchStatus(day.id, staffId, 'available', 'staff', now);
      }
      await this.prisma.attendanceDay.update({
        where: { id: day.id },
        data: { lastHeartbeatAt: now, lastActiveAt: now },
      });
    } catch (error) {
      this.logger.warn(`Activity note failed: ${(error as Error).message}`);
    }
  }

  async today(staffId: string): Promise<TodayView> {
    const now = this.clock.now();
    await this.applyAutomatic(staffId, now);
    const policy = await this.pricing.current();
    const day = await this.prisma.attendanceDay.findUnique({
      where: { staffId_date: { staffId, date: this.istDate(now) } },
      include: { segments: { orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }] } },
    });
    const person = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { isOwnerAccount: true, shiftStart: true, shiftEnd: true, role: true },
    });
    const owner = isOwnerAccount(person);
    const shift = shiftFor(person, policy);
    const startsAtSignIn = startsDayAtSignIn(person);
    if (!day || !day.loginAt) {
      const leaveHalf = day?.leaveKind ? (day.leaveHalf ?? null) : null;
      const empty = this.emptyToday(now, policy, Boolean(leaveHalf), shift);
      // A full day of approved leave: starting work asks first and cancels that day (3 Dec test round).
      const onApprovedLeave = !owner && Boolean(day && !day.logoutAt && day.leaveRequestId && !day.leaveHalf && leaveHalvesOf(day).total === 2);
      return { ...empty, dayType: day?.dayType ?? 'open', leaveHalf, onApprovedLeave, ownerAccount: owner, startsAtSignIn, ...(owner ? { shortfallSeconds: 0 } : {}) };
    }
    const end = day.logoutAt ?? now;
    const totals = this.totals(day.segments, now, shiftStartOn(day.date, shift.start));
    if (!day.logoutAt) {
      await this.prisma.attendanceDay.update({
        where: { id: day.id },
        data: totals,
      });
    }
    // A half day of leave needs half the production (owner decision 12 Nov).
    const halfLeave = Boolean(day.leaveHalf && day.leaveKind);
    const fullSeconds = productionTargetSeconds(policy, halfLeave);
    const current = [...day.segments].reverse().find((segment) => !segment.endedAt);
    return {
      date: this.dateLabel(day.date),
      status: current?.status ?? null,
      loginAt: day.loginAt.toISOString(),
      logoutAt: day.logoutAt?.toISOString() ?? null,
      lateMinutes: day.lateMinutes,
      productionSeconds: day.logoutAt ? day.productionSeconds : totals.productionSeconds,
      breakSeconds: day.logoutAt ? day.breakSeconds : totals.breakSeconds,
      idleSeconds: day.logoutAt ? day.idleSeconds : totals.idleSeconds,
      startOfDaySeconds: day.logoutAt ? day.startOfDaySeconds : totals.startOfDaySeconds,
      ...(person?.role === 'field_agent' ? { locationSaved: day.loginLat !== null } : {}),
      startsAtSignIn,
      shortfallSeconds: owner
        ? 0
        : day.logoutAt
          ? day.shortfallSeconds
          : Math.max(0, fullSeconds - totals.productionSeconds),
      clocks: {
        shiftStart: shift.start,
        shiftEnd: shift.end,
        now: now.toISOString(),
      },
      ownShift: shift.own,
      canResume: !owner && Boolean(day.logoutAt) && day.closedReason === 'logout' && !day.dayTypeChangedAt,
      resumeCount: day.resumeCount,
      flagged: day.flagged,
      closedReason: day.closedReason,
      dayType: day.dayType,
      leaveHalf: halfLeave ? day.leaveHalf : null,
      statusSince: current ? current.startedAt.toISOString() : null,
      ...this.breakdown(day.segments, end),
      segments: day.segments.map((segment) => ({
        status: segment.status,
        startedAt: segment.startedAt.toISOString(),
        endedAt: segment.endedAt?.toISOString() ?? null,
        source: segment.source,
        approved: segment.status === 'system_problem' ? Boolean(segment.approvedAt) : null,
      })),
      policy: this.todayPolicy(policy),
      ownerAccount: owner,
    };
  }

  /**
   * GET /attendance/today for the person themself. An owner account has no
   * attendance (owner decision 14 Nov): the first time its app asks for today
   * (the call agent console and Laboura Field both do when they open), the
   * day starts by itself as Available, never late, so nothing that waits for
   * "Start my day" (calls, incoming calls) blocks its work. A day the owner
   * ended stays ended until they start it again.
   */
  async todayForSelf(staffId: string, sessionId?: string | null): Promise<TodayView> {
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { isOwnerAccount: true, role: true } });
    // The day opens at sign-in (22 Nov). A sign-in made today whose day did not open (a sign-in from
    // before this rule, or the start failed) opens it here, the same way; never a day that ended.
    if (sessionId && startsDayAtSignIn(staff)) await this.openForTodaysSession(staffId, sessionId);
    if (isOwnerAccount(staff)) {
      const now = this.clock.now();
      const day = await this.prisma.attendanceDay.findUnique({
        where: { staffId_date: { staffId, date: this.istDate(now) } },
        select: { loginAt: true },
      });
      if (!day?.loginAt) {
        try {
          return await this.login(staffId, {});
        } catch (error) {
          // Two screens asked at the same moment: the other call created the day.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return this.today(staffId);
          throw error;
        }
      }
    }
    return this.today(staffId);
  }

  private async openForTodaysSession(staffId: string, sessionId: string): Promise<void> {
    const now = this.clock.now();
    const session = await this.prisma.staffSession.findUnique({ where: { id: sessionId }, select: { staffId: true, createdAt: true, revokedAt: true } });
    if (!session || session.staffId !== staffId || session.revokedAt) return;
    if (this.istDate(session.createdAt).getTime() !== this.istDate(now).getTime()) return;
    await this.openAtSignIn(staffId);
  }

  /** An owner account starts a day it had ended: the live status comes back as Available. */
  private async reopenOwnerDay(dayId: string, staffId: string, now: Date): Promise<TodayView> {
    await this.prisma.attendanceDay.update({
      where: { id: dayId },
      data: {
        logoutAt: null,
        dayType: 'open',
        closedReason: null,
        flagged: false,
        lastHeartbeatAt: now,
        segments: { create: { staffId, status: 'available', startedAt: now, source: 'staff' } },
      },
    });
    this.announce(staffId, 'available', now);
    return this.today(staffId);
  }

  /** Short breaks, lunch and meetings apart, for the attendance screen's tiles. */
  private breakdown(
    segments: AttendanceSegment[],
    end: Date,
  ): { shortBreakSeconds: number; shortBreaks: number; lunchSeconds: number; meetingSeconds: number } {
    let shortBreakSeconds = 0;
    let shortBreaks = 0;
    let lunchSeconds = 0;
    let meetingSeconds = 0;
    // 30 Nov: the same each-moment-once counting as the totals, so the tiles add up.
    for (const { segment, seconds } of countedOnce(segments, end)) {
      if (segment.status === 'short_break') {
        shortBreakSeconds += seconds;
        shortBreaks += 1;
      } else if (segment.status === 'lunch') {
        lunchSeconds += seconds;
      } else if (MEETING_STATUSES.includes(segment.status)) {
        meetingSeconds += seconds;
      }
    }
    return { shortBreakSeconds, shortBreaks, lunchSeconds, meetingSeconds };
  }

  private todayPolicy(policy: PricingPolicy): TodayPolicy {
    return {
      productionHoursFullDay: policy.productionHoursFullDay,
      lateGraceMinutes: policy.lateGraceMinutes,
      shortBreakMinutes: policy.shortBreakMinutes,
      lunchMinutes: policy.lunchMinutes,
      idleAfterMinutes: policy.idleAfterMinutes,
      idlePromptMinutes: IDLE_PROMPT_MINUTES,
      presenceMinutes: PRESENCE_TIMEOUT_MINUTES,
    };
  }

  async approveSystemProblem(segmentId: string, actorId: string): Promise<{ approved: true }> {
    const segment = await this.prisma.attendanceSegment.findUnique({
      where: { id: segmentId },
    });
    if (!segment || segment.status !== 'system_problem') {
      throw new NotFoundException('System problem segment not found');
    }
    if (segment.staffId === actorId) {
      throw new ForbiddenException('You cannot approve your own system problem');
    }
    const person = await this.requireStaff(segment.staffId);
    const actor = await this.requireStaff(actorId);
    const leadId = person.reportsToId ?? person.teamLeadId;
    const allowed =
      actor.role === 'ceo' ||
      actorId === leadId ||
      (actor.role === 'manager' && (await this.managerCovers(actorId, person.id)));
    if (!allowed) {
      throw new ForbiddenException('A Team Lead approves a system problem');
    }
    if (!segment.approvedAt) {
      await this.prisma.attendanceSegment.update({
        where: { id: segment.id },
        data: { approvedAt: this.clock.now(), approvedByStaffId: actorId },
      });
    }
    await this.bell('system problem approved', (bells) =>
      bells.syncSystemProblem(segment.id, this.clock.now()),
    );
    return { approved: true };
  }

  /** Field agent arrived at a business. Sets On visit. */
  async noteBusinessCheckIn(staffId: string): Promise<void> {
    const now = this.clock.now();
    const day = await this.findOpenDay(staffId, now);
    if (!day) return;
    await this.switchStatus(day.id, staffId, 'on_visit', 'check_in', now);
  }

  /** Field agent left a business. Sets Travelling. */
  async noteBusinessCheckOut(staffId: string): Promise<void> {
    const now = this.clock.now();
    const day = await this.openDay(staffId, now);
    await this.switchStatus(day.id, staffId, 'travelling', 'check_in', now);
  }

  async onCallAnswered(staffId: string | null): Promise<void> {
    if (!staffId) return;
    const now = this.clock.now();
    const day = await this.findOpenDay(staffId, now);
    if (!day) return;
    const current = await this.openSegment(day.id);
    if (current?.status === 'on_call') return;
    await this.switchStatus(day.id, staffId, 'on_call', 'phone_system', now);
  }

  /**
   * The call ended. A field agent who was at a shop or travelling when the
   * call started goes straight back to On visit / Travelling (21 Nov, Builder
   * C's request: the shop time keeps counting, no false Available); anyone
   * else gets the 2 minutes of After-call notes, then Available.
   */
  async onCallEnded(staffId: string | null): Promise<void> {
    if (!staffId) return;
    const now = this.clock.now();
    const day = await this.findOpenDay(staffId, now);
    if (!day) return;
    await this.endCallStatus(day.id, staffId, now);
  }

  /** Ends On call (or After-call notes) at `at`: back to the visit status from before the call, else After-call notes. */
  private async endCallStatus(dayId: string, staffId: string, at: Date): Promise<void> {
    const current = await this.openSegment(dayId);
    if (!current || (current.status !== 'on_call' && current.status !== 'after_call_notes')) {
      // Ended without a status of its own (an answered-and-ended event, a status picked meanwhile):
      // only a call that left nothing else open shows After-call notes, as before.
      if (!current || current.status === 'available') await this.switchStatus(dayId, staffId, 'after_call_notes', 'phone_system', at);
      return;
    }
    const before = await this.statusBeforeCall(dayId, current.startedAt);
    if (before) {
      await this.switchStatus(dayId, staffId, before, 'phone_system', at);
      return;
    }
    if (current.status === 'after_call_notes') return;
    await this.switchStatus(dayId, staffId, 'after_call_notes', 'phone_system', at);
  }

  /**
   * On visit or Travelling when the call (chain of On call / After-call notes
   * segments ending at `callStartedAt`) began, or null.
   */
  private async statusBeforeCall(dayId: string, callStartedAt: Date): Promise<'on_visit' | 'travelling' | null> {
    const earlier = await this.prisma.attendanceSegment.findMany({
      where: { dayId, startedAt: { lte: callStartedAt } },
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
      take: 12,
      select: { status: true, startedAt: true, endedAt: true },
    });
    for (const segment of earlier) {
      if (segment.status === 'on_call' || segment.status === 'after_call_notes') continue;
      // A status replaced in the same instant (zero length) was never really held.
      if (segment.endedAt && segment.endedAt.getTime() <= segment.startedAt.getTime()) continue;
      return segment.status === 'on_visit' || segment.status === 'travelling' ? segment.status : null;
    }
    return null;
  }

  /**
   * On call that no call record keeps open (the phone system never sent the
   * end, e.g. with the mock telephony): ended at the call's own end time if
   * it has one, else now. A call still open longer than CALL_STATUS_MAX_MS is
   * ended too, so On call can never stick.
   */
  private async endStaleCall(dayId: string, staffId: string, since: Date, now: Date): Promise<boolean> {
    const open = await this.prisma.callRecord.findFirst({
      where: { staffId, answeredAt: { not: null }, endedAt: null, createdAt: { gte: new Date(since.getTime() - CALL_STATUS_MAX_MS) } },
      orderBy: { answeredAt: 'desc' },
      select: { answeredAt: true },
    });
    if (open?.answeredAt && now.getTime() - open.answeredAt.getTime() < CALL_STATUS_MAX_MS) return false;
    if (!open && now.getTime() - since.getTime() < CALL_STATUS_GRACE_MS) return false;
    const last = await this.prisma.callRecord.findFirst({
      where: { staffId, endedAt: { gte: since, lte: now } },
      orderBy: { endedAt: 'desc' },
      select: { endedAt: true },
    });
    await this.endCallStatus(dayId, staffId, open ? now : (last?.endedAt ?? now));
    return true;
  }

  /**
   * 30 Nov: the agent saved the call's outcome (or pressed Save & call next),
   * so the after-call notes are done: After-call work ends now instead of
   * after its 2 minutes, back to the visit status from before the call, else
   * Available. Any other status is left alone.
   */
  async endAfterCallNotes(staffId: string): Promise<void> {
    const now = this.clock.now();
    const day = await this.findOpenDay(staffId, now);
    if (!day) return;
    const current = await this.openSegment(day.id);
    if (current?.status !== 'after_call_notes') return;
    const before = await this.statusBeforeCall(day.id, current.startedAt);
    await this.switchStatus(day.id, staffId, before ?? 'available', 'phone_system', now);
  }

  /**
   * 10 Dec 2026: the console says every 30 seconds that a form opened from the call is still
   * unsaved. After-call work then stays (90 seconds past the last sign, never more than 10
   * minutes after the call ended) so the next call does not ring mid-form. Any other status is
   * left alone; true when the hold was taken.
   */
  async holdAfterCallWork(staffId: string): Promise<{ held: boolean }> {
    const now = this.clock.now();
    await this.applyAutomatic(staffId, now);
    const day = await this.findOpenDay(staffId, now);
    if (!day) return { held: false };
    const current = await this.openSegment(day.id);
    if (current?.status !== 'after_call_notes') return { held: false };
    if (now.getTime() >= current.startedAt.getTime() + AFTER_CALL_HOLD_MAX_MS) return { held: false };
    await this.prisma.attendanceDay.update({ where: { id: day.id }, data: { afterCallHoldAt: now } });
    return { held: true };
  }

  async isAvailable(staffId: string): Promise<boolean> {
    const now = this.clock.now();
    await this.applyAutomatic(staffId, now);
    const day = await this.findOpenDay(staffId, now);
    if (!day) return false;
    const current = await this.openSegment(day.id);
    return current?.status === 'available';
  }

  /** Next call or field agent who is Available, skipping anyone who is not. */
  async nextAvailableAgent(skipStaffId?: string): Promise<string | null> {
    const agents = await this.prisma.staff.findMany({
      where: { role: { in: AGENT_ROLES }, status: 'active' },
      select: { id: true },
      orderBy: { code: 'asc' },
    });
    for (const agent of agents) {
      if (agent.id === skipStaffId) continue;
      if (await this.isAvailable(agent.id)) return agent.id;
    }
    return null;
  }

  /**
   * Closes days left open, at the last activity, flagged for a correction.
   * Only days BEFORE today (IST) — decided 21 Nov: the clean-up never closes
   * the day someone is working now, even when the night job runs late or is
   * run by hand in the morning.
   */
  async closeForgottenDays(staffId?: string): Promise<{ closed: number }> {
    const today = this.istDate(this.clock.now());
    const open = await this.prisma.attendanceDay.findMany({
      where: { logoutAt: null, dayType: 'open', date: { lt: today }, ...(staffId ? { staffId } : {}) },
      include: { segments: true },
    });
    let closed = 0;
    for (const day of open) {
      const last = this.lastActivity(day);
      await this.finishDay(day.id, last, 'auto_closed_no_logout', true);
      closed += 1;
    }
    return { closed };
  }

  private async finishDay(
    dayId: string,
    at: Date,
    closedReason: 'logout' | 'auto_closed_no_logout',
    flagged: boolean,
  ): Promise<void> {
    const day = await this.prisma.attendanceDay.findUniqueOrThrow({
      where: { id: dayId },
      include: { segments: true },
    });
    // Every open status ends with the day (a stray duplicate stayed open and kept counting).
    for (const open of day.segments.filter((segment) => !segment.endedAt)) {
      await this.endSegment(open, at);
    }
    const segments = await this.prisma.attendanceSegment.findMany({
      where: { dayId },
    });
    const policy = await this.pricing.current();
    const totals = this.totals(segments, at, await this.shiftStartsAtFor(day.staffId, day.date, policy));
    const owner = isOwnerAccount(await this.prisma.staff.findUnique({ where: { id: day.staffId }, select: { isOwnerAccount: true } }));
    // An owner account's day is never a half day, short or flagged: it has no attendance (owner decision 14 Nov).
    const result = owner
      ? { dayType: 'full' as const, shortfallSeconds: 0, makeUpSeconds: 0 }
      : dayResultFor(
          { ...day, dayTypeChangedAt: null },
          totals.productionSeconds,
          policy,
          await this.workingDays.isNonWorking(day.date),
        );
    await this.prisma.attendanceDay.update({
      where: { id: dayId },
      data: {
        ...totals,
        ...result,
        logoutAt: at,
        closedReason,
        flagged: owner ? false : flagged,
      },
    });
    this.announce(day.staffId, null, null);
  }

  /**
   * Adds the clocks up again from the segments, after a correction. A closed
   * day gets its day type again from the new production, unless a Team Lead
   * or Manager changed it; then the change stays.
   */
  async recalculateDay(dayId: string): Promise<void> {
    const day = await this.prisma.attendanceDay.findUniqueOrThrow({
      where: { id: dayId },
      include: { segments: true },
    });
    const end = day.logoutAt ?? this.clock.now();
    const totals = this.totals(day.segments, end, await this.shiftStartsAtFor(day.staffId, day.date, await this.pricing.current()));
    if (!day.logoutAt) {
      await this.prisma.attendanceDay.update({ where: { id: dayId }, data: totals });
      return;
    }
    const policy = await this.pricing.current();
    const result = dayResultFor(day, totals.productionSeconds, policy, await this.workingDays.isNonWorking(day.date));
    await this.prisma.attendanceDay.update({
      where: { id: dayId },
      data: { ...totals, ...result },
    });
  }

  private async applyAutomatic(staffId: string, now: Date): Promise<void> {
    const day = await this.findOpenDay(staffId, now);
    if (!day) return;
    const current = await this.openSegment(day.id);
    if (!current) return;
    if (current.status === 'on_call') {
      await this.endStaleCall(day.id, staffId, current.startedAt, now);
      return;
    }
    if (current.status === 'after_call_notes') {
      const backAt = afterCallEndsAt(current.startedAt, day.afterCallHoldAt);
      if (now.getTime() >= backAt.getTime()) {
        // Back to On visit / Travelling when the call came in during a visit, else Available.
        const before = await this.statusBeforeCall(day.id, current.startedAt);
        await this.switchStatus(day.id, staffId, before ?? 'available', 'phone_system', backAt);
      }
      return;
    }
    if ((BREAK_STATUSES as readonly string[]).includes(current.status)) {
      await this.raiseBreakOverrun(current, now);
      return;
    }
    if (current.status !== 'available') return;
    const policy = await this.pricing.current();
    const idleAt = idleDeadline(day, current.startedAt, policy.idleAfterMinutes);
    if (now.getTime() >= idleAt.getTime()) {
      await this.switchStatus(day.id, staffId, IDLE_STATUS, 'idle_detector', idleAt);
    }
  }

  /**
   * "Resume my day" (decided 21 Nov): the person ended today with Log out by
   * mistake and carries on, the same day. The time in between is not counted
   * (no status), the day is open again as Available, and it is recorded
   * (audit row, and the Team Lead sees the gap on the day's timeline).
   */
  /**
   * Log out someone else (owner, 19 Dec 2026: "an agent went home without logging out and every chat went to her"):
   * the person's open day ends now exactly as their own Log out does. Who may do it is checked by the caller
   * (AttendanceDaysService.logOutPerson). Returns false when there is no open day today.
   */
  async endDayBySenior(staffId: string, now: Date): Promise<boolean> {
    const day = await this.findOpenDay(staffId, now);
    if (!day) return false;
    await this.finishDay(day.id, now, 'logout', false);
    return true;
  }

  async resumeDay(staffId: string): Promise<TodayView> {
    const now = this.clock.now();
    const day = await this.prisma.attendanceDay.findUnique({
      where: { staffId_date: { staffId, date: this.istDate(now) } },
    });
    if (!day?.loginAt) throw codedError(HttpStatus.BAD_REQUEST, 'DAY_NOT_STARTED', 'Log in before resuming your day');
    if (!day.logoutAt) return this.today(staffId);
    if (day.closedReason !== 'logout') {
      throw codedError(HttpStatus.BAD_REQUEST, 'DAY_NOT_RESUMABLE', 'Only a day you ended with Log out today can be resumed');
    }
    // A senior already changed how this day counts: only they can open it again.
    if (day.dayTypeChangedAt) {
      throw codedError(HttpStatus.BAD_REQUEST, 'DAY_CHANGED_BY_SENIOR', 'Ask your Team Lead to reopen your day');
    }
    // A short cool-down after Log out, so Log out / Resume cannot be looped.
    if (now.getTime() - day.logoutAt.getTime() < RESUME_COOLDOWN_MS) {
      throw codedError(HttpStatus.BAD_REQUEST, 'RESUME_TOO_SOON', 'Wait 2 minutes after Log out before resuming your day');
    }
    await this.reopen(day, staffId, now, { action: 'attendance.day_resumed', actorId: staffId, reason: null });
    const resumed = await this.prisma.attendanceDay.update({
      where: { id: day.id },
      data: { resumeCount: { increment: 1 } },
      select: { resumeCount: true },
    });
    // The second Resume on one day rings the Team Lead (21 Nov).
    if (resumed.resumeCount >= 2) {
      await this.bell('day resumed again', (bells) => this.ringResumedAgain(bells, staffId, day.id, resumed.resumeCount, now));
    }
    return this.today(staffId);
  }

  private async ringResumedAgain(bells: NotificationSourcesService, staffId: string, dayId: string, count: number, now: Date) {
    const dir = await bells.directory();
    const person = dir.get(staffId);
    if (!person || person.isOwnerAccount) return;
    const chain = dir.chainOf(staffId);
    const title = `${person.name} (${person.code}) resumed their day ${count} times today`;
    const body = 'They ended the day with Log out and pressed Resume my day again. The time in between is not counted.';
    // One bell per person per day, updated in place with the count (seen or not).
    const existing = await this.prisma.notification.updateMany({
      where: { kind: 'day_resumed_again', subjectType: 'attendance_day', subjectId: dayId },
      data: { title, body },
    });
    if (existing.count > 0) return;
    const drafts = bells.drafts([chain.teamLead ?? chain.manager], {
      kind: 'day_resumed_again',
      title,
      body,
      subjectType: 'attendance_day',
      subjectId: dayId,
    });
    for (const draft of drafts) await this.notificationService?.open(draft, now);
  }

  /**
   * Opens a closed day again as Available from now (Resume my day, or a Team
   * Lead's Reopen). Only today's day; the earlier closing is kept in the audit
   * row and the segments (the gap shows on the timeline).
   */
  async reopen(
    day: AttendanceDay,
    staffId: string,
    now: Date,
    record: { action: string; actorId: string; reason: string | null },
  ): Promise<void> {
    const reopened = await this.prisma.attendanceDay.updateMany({
      where: { id: day.id, logoutAt: { not: null } },
      data: {
        logoutAt: null,
        dayType: 'open',
        closedReason: null,
        flagged: false,
        shortfallSeconds: 0,
        makeUpSeconds: 0,
        lastHeartbeatAt: now,
        lastActiveAt: now,
        // A senior's earlier Change day no longer holds for an open day (kept in the audit row below).
        dayTypeChangedById: null,
        dayTypeChangedAt: null,
        dayTypeChangeReason: null,
      },
    });
    if (reopened.count !== 1) return;
    // Call and field agents, Team Leads and Managers come back to the status picker in Start of day (22 Nov).
    const firstStatus = startsDayAtSignIn(await this.requireStaff(staffId)) ? START_OF_DAY_STATUS : 'available';
    await this.prisma.attendanceSegment.create({
      data: { staffId, dayId: day.id, status: firstStatus, startedAt: now, source: 'staff' },
    });
    await this.audit?.log({
      actorId: record.actorId,
      action: record.action,
      entityType: 'attendance_day',
      entityCode: day.id,
      before: {
        date: this.dateLabel(day.date),
        logoutAt: day.logoutAt?.toISOString() ?? null,
        closedReason: day.closedReason,
        dayType: day.dayType,
        flagged: day.flagged,
        dayTypeChangedById: day.dayTypeChangedById,
        dayTypeChangedAt: day.dayTypeChangedAt?.toISOString() ?? null,
        dayTypeChangeReason: day.dayTypeChangeReason,
      },
      after: { logoutAt: null, dayType: 'open', reopenedAt: now.toISOString(), staffId, dayTypeChangedAt: null },
      ...(record.reason ? { reason: record.reason } : {}),
    });
    this.announce(staffId, firstStatus, now);
  }

  private async switchStatus(
    dayId: string,
    staffId: string,
    status: string,
    source: string,
    now: Date,
  ): Promise<void> {
    // 30 Nov: two switches at the same moment (e.g. two requests both ending After-call
    // work) each read the same open status and each opened a new one; the stray one was
    // never closed and its time counted until logout (15h of "work" on an 8h day). The
    // read-close-open now runs under a per-day lock, and every open status is closed.
    const switched = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`attendance-status:${dayId}`}))`);
        const open = await tx.attendanceSegment.findMany({ where: { dayId, endedAt: null }, orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }] });
        const current = open[0] ?? null;
        if (current?.status === status && open.length === 1) return null;
        // A change dated before the newest open status arrived late (it waited for the
        // lock): the newer status already replaced it, so it must not reopen over it.
        if (current && now.getTime() < current.startedAt.getTime()) return null;
        for (const segment of open) {
          const endedAt = now.getTime() < segment.startedAt.getTime() ? segment.startedAt : now;
          await tx.attendanceSegment.update({ where: { id: segment.id }, data: { endedAt } });
        }
        const created = await tx.attendanceSegment.create({ data: { staffId, dayId, status, startedAt: now, source } });
        return { ended: open, created };
      },
      { timeout: 30_000, maxWait: 30_000 },
    );
    if (!switched) return;
    const { created } = switched;
    // What follows a closed status (break overrun, bells) runs after the switch is saved.
    for (const segment of switched.ended) await this.afterSegmentEnded(segment, now);
    this.announce(staffId, status, now);
    if (status === 'system_problem') {
      await this.bell('system problem', (bells) => bells.syncSystemProblem(created.id, now));
    }
  }

  private async endSegment(segment: AttendanceSegment, at: Date): Promise<void> {
    const endedAt = at.getTime() < segment.startedAt.getTime() ? segment.startedAt : at;
    await this.prisma.attendanceSegment.update({
      where: { id: segment.id },
      data: { endedAt },
    });
    await this.afterSegmentEnded(segment, at);
  }

  /** Break overrun flags and bells for a status that just ended at `at`. */
  private async afterSegmentEnded(segment: AttendanceSegment, at: Date): Promise<void> {
    const endedAt = at.getTime() < segment.startedAt.getTime() ? segment.startedAt : at;
    if ((BREAK_STATUSES as readonly string[]).includes(segment.status)) {
      await this.raiseBreakOverrun({ ...segment, endedAt }, endedAt);
      await this.bell('break ended', (bells) => bells.closeBreak(segment.id, segment.staffId, endedAt));
    }
    if (segment.status === IDLE_STATUS) {
      await this.bell('idle ended', (bells) => bells.closeIdle(segment.id, segment.staffId, endedAt));
    }
    if (segment.status === START_OF_DAY_STATUS) {
      await this.bell('start of day ended', (bells) => bells.closeStartOfDay(segment.dayId, segment.staffId, endedAt));
    }
  }

  private async raiseBreakOverrun(segment: AttendanceSegment, endedAt: Date): Promise<void> {
    const policy = await this.pricing.current();
    const allowanceMinutes =
      segment.status === 'lunch' ? policy.lunchMinutes : policy.shortBreakMinutes;
    const minutes = Math.floor((endedAt.getTime() - segment.startedAt.getTime()) / 60000);
    if (minutes <= allowanceMinutes) return;
    const existing = await this.prisma.reviewFlag.findFirst({
      where: { kind: 'break_overrun', subjectType: 'attendance_segment', subjectId: segment.id },
    });
    if (existing) return;
    const person = await this.requireStaff(segment.staffId);
    // No break alerts for an owner account: it has no attendance (owner decision 14 Nov).
    if (isOwnerAccount(person)) return;
    const leadId = person.reportsToId ?? person.teamLeadId;
    if (!leadId) return;
    await this.reviewFlags.raise({
      kind: 'break_overrun',
      subjectType: 'attendance_segment',
      subjectId: segment.id,
      raisedForStaffId: leadId,
      details: { status: segment.status, minutes, allowanceMinutes },
    });
    await this.bell('break overrun', (bells) =>
      bells.openBreakOverrun(segment, minutes, allowanceMinutes, endedAt),
    );
  }

  private totals(segments: AttendanceSegment[], now: Date, shiftStartsAt: Date | null = null): {
    productionSeconds: number;
    breakSeconds: number;
    idleSeconds: number;
    startOfDaySeconds: number;
  } {
    let productionSeconds = 0;
    let breakSeconds = 0;
    let idleSeconds = 0;
    let startOfDaySeconds = 0;
    for (const { segment, seconds, from } of countedOnce(segments, now)) {
      if (segment.status === IDLE_STATUS) {
        idleSeconds += seconds;
      } else if (segment.status === START_OF_DAY_STATUS) {
        // Unproductive (22 Nov): neither production nor a break.
        // 3 Dec (Agastya): signing in before the shift is not held against him; the shift
        // starts at its time, so only start-of-day time after the shift start counts.
        const notBefore = shiftStartsAt ? Math.max(0, Math.floor((shiftStartsAt.getTime() - from) / 1000)) : 0;
        startOfDaySeconds += Math.max(0, seconds - notBefore);
      } else if ((BREAK_STATUSES as readonly string[]).includes(segment.status)) {
        breakSeconds += seconds;
      } else if ((PRODUCTION_STATUSES as readonly string[]).includes(segment.status)) {
        if (segment.status === 'system_problem' && !segment.approvedAt) continue;
        productionSeconds += seconds;
      }
    }
    return { productionSeconds, breakSeconds, idleSeconds, startOfDaySeconds };
  }

  /** When the person's shift starts on this day (their own shift, else the company's). */
  private async shiftStartsAtFor(staffId: string, date: Date, policy: PricingPolicy): Promise<Date | null> {
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { shiftStart: true, shiftEnd: true } });
    return shiftStartOn(date, shiftFor(staff, policy).start);
  }

  private lastActivity(day: AttendanceDay & { segments: AttendanceSegment[] }): Date {
    let latest = (day.loginAt ?? day.createdAt).getTime();
    if (day.lastHeartbeatAt) latest = Math.max(latest, day.lastHeartbeatAt.getTime());
    for (const segment of day.segments) {
      latest = Math.max(latest, segment.startedAt.getTime());
      if (segment.endedAt) latest = Math.max(latest, segment.endedAt.getTime());
    }
    return new Date(latest);
  }

  /** Minutes late past the grace (see lateMinutesFor: counted from mid-shift when the first half is on leave). */
  lateMinutes(loginAt: Date, policy: PricingPolicy, leaveHalf: string | null = null): number {
    return lateMinutesFor(loginAt, policy, leaveHalf);
  }

  /**
   * Minutes late right now, for a day still open (today, not yet closed by
   * Log out or the night job): the Team Lead's Attendance · today screen
   * showed "On time" and an empty Late column for an in-progress day until
   * the stored `AttendanceDay.lateMinutes` caught up with a later write
   * (shift change, grace change, the night job). Lateness only needs the
   * login time, the person's shift and the grace, all known the moment they
   * log in, so a Team Lead never needs to wait for a batch job to see it.
   * Returns the stored value as-is once the day is closed (a closed day's
   * number is never recomputed here, so a finished day never moves on
   * screen). Nobody is late on a non-working day or with no login yet.
   */
  async liveLateMinutes(
    staffId: string,
    day: { loginAt: Date | null; logoutAt: Date | null; date: Date; leaveKind: string | null; leaveHalf: string | null; lateMinutes: number },
  ): Promise<number> {
    if (day.logoutAt || !day.loginAt) return day.lateMinutes;
    const staff = await this.requireStaff(staffId);
    if (isOwnerAccount(staff)) return 0;
    if (await this.workingDays.isNonWorking(day.date)) return 0;
    const policy = await this.pricing.current();
    const shift = shiftFor(staff, policy);
    return this.lateMinutes(day.loginAt, withShift(policy, shift), day.leaveKind ? day.leaveHalf : null);
  }

  istDate(now: Date): Date {
    const parts = getCalendarPartsInTimezone(now);
    return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  }

  private dateLabel(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  /** Before login. On a day with a half day of leave half the production is needed (owner decision 12 Nov). */
  private emptyToday(now: Date, policy: PricingPolicy, halfDayLeave = false, shift: StaffShift = shiftFor(null, policy)): TodayView {
    const fullSeconds = productionTargetSeconds(policy, halfDayLeave);
    return {
      date: this.dateLabel(this.istDate(now)),
      status: null,
      loginAt: null,
      logoutAt: null,
      lateMinutes: 0,
      productionSeconds: 0,
      breakSeconds: 0,
      idleSeconds: 0,
      startOfDaySeconds: 0,
      shortfallSeconds: fullSeconds,
      clocks: { shiftStart: shift.start, shiftEnd: shift.end, now: now.toISOString() },
      ownShift: shift.own,
      canResume: false,
      flagged: false,
      closedReason: null,
      dayType: 'open',
      statusSince: null,
      shortBreakSeconds: 0,
      shortBreaks: 0,
      lunchSeconds: 0,
      meetingSeconds: 0,
      segments: [],
      policy: this.todayPolicy(policy),
      ownerAccount: false,
    };
  }

  /**
   * Today's open day, or a coded 400 the apps understand (17 Nov): DAY_ENDED
   * after Log out (or the night job), DAY_NOT_STARTED before Log in. The apps
   * then show the day as it is instead of an error.
   */
  private async openDay(staffId: string, now: Date): Promise<AttendanceDay> {
    const day = await this.findOpenDay(staffId, now);
    if (day) return day;
    const today = await this.prisma.attendanceDay.findUnique({
      where: { staffId_date: { staffId, date: this.istDate(now) } },
      select: { loginAt: true, logoutAt: true },
    });
    if (today?.loginAt && today.logoutAt) {
      throw codedError(HttpStatus.BAD_REQUEST, 'DAY_ENDED', 'Your working day has ended: log in before changing status');
    }
    throw codedError(HttpStatus.BAD_REQUEST, 'DAY_NOT_STARTED', 'Log in before changing status');
  }

  /** True when the person's attendance day is open right now (logged in, not logged out). */
  async dayIsOpen(staffId: string, now: Date = this.clock.now()): Promise<boolean> {
    const day = await this.prisma.attendanceDay.findFirst({
      where: { staffId, date: this.istDate(now), logoutAt: null, dayType: 'open', loginAt: { not: null } },
      select: { id: true },
    });
    return Boolean(day);
  }

  private findOpenDay(staffId: string, now: Date): Promise<AttendanceDay | null> {
    return this.prisma.attendanceDay.findFirst({
      where: { staffId, date: this.istDate(now), logoutAt: null, dayType: 'open' },
    });
  }

  private openSegment(dayId: string): Promise<AttendanceSegment | null> {
    return this.prisma.attendanceSegment.findFirst({
      where: { dayId, endedAt: null },
      // Two statuses can start at the same instant (Log in, then Active): the later-made one is current.
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  private async requireStaff(id: string): Promise<{
    id: string;
    code: string;
    role: string;
    reportsToId: string | null;
    teamLeadId: string | null;
    isOwnerAccount: boolean;
    shiftStart: string | null;
    shiftEnd: string | null;
  }> {
    const staff = await this.prisma.staff.findUnique({
      where: { id },
      select: { id: true, code: true, role: true, reportsToId: true, teamLeadId: true, isOwnerAccount: true, shiftStart: true, shiftEnd: true },
    });
    if (!staff) throw new NotFoundException('Staff account not found');
    return staff;
  }

  private async managerCovers(managerId: string, staffId: string): Promise<boolean> {
    const rows = await this.prisma.staff.findMany({
      select: { id: true, reportsToId: true, teamLeadId: true, role: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const seen = new Set<string>();
    let current = byId.get(staffId);
    for (let hop = 0; current && hop < 8; hop += 1) {
      if (seen.has(current.id)) return false;
      seen.add(current.id);
      const nextId =
        current.reportsToId ??
        (AGENT_ROLES.includes(current.role) ? current.teamLeadId : null);
      if (!nextId) return false;
      if (nextId === managerId) return true;
      current = byId.get(nextId);
    }
    return false;
  }

  private validCoordinate(latitude?: number, longitude?: number): boolean {
    return (
      typeof latitude === 'number' &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      typeof longitude === 'number' &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180
    );
  }
}

/**
 * 30 Nov: every moment counts once. A status runs until a later one starts, and time
 * already counted for an earlier status is not counted again, so overlapping or
 * never-closed statuses (two switches at once) cannot count the same time twice.
 * Statuses starting at the same instant: the one that ends first comes first.
 */

function countedOnce(segments: AttendanceSegment[], now: Date): { segment: AttendanceSegment; seconds: number; from: number }[] {
  const endOf = (segment: AttendanceSegment) => (segment.endedAt ?? now).getTime();
  const ordered = [...segments].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || endOf(a) - endOf(b));
  let countedUntil = Number.NEGATIVE_INFINITY;
  return ordered.map((segment, index) => {
    const start = segment.startedAt.getTime();
    const later = ordered.slice(index + 1).find((other) => other.startedAt.getTime() > start);
    const end = later ? Math.min(endOf(segment), later.startedAt.getTime()) : endOf(segment);
    const from = Math.max(start, countedUntil);
    countedUntil = Math.max(countedUntil, end);
    return { segment, seconds: Math.max(0, Math.floor((end - from) / 1000)), from };
  });
}

/**
 * When After-call work that began at `startedAt` ends: 1 minute (owner, 17 Dec 2026: always; a "form still open" sign
 * can no longer keep it past AFTER_CALL_HOLD_MAX_MS, which is now the same 1 minute).
 * A sign from before this After-call work began belongs to an earlier call.
 */
export function afterCallEndsAt(startedAt: Date, holdAt: Date | null | undefined): Date {
  const plain = startedAt.getTime() + AFTER_CALL_NOTES_MS;
  if (!holdAt || holdAt.getTime() < startedAt.getTime()) return new Date(plain);
  const held = Math.min(holdAt.getTime() + AFTER_CALL_HOLD_GRACE_MS, startedAt.getTime() + AFTER_CALL_HOLD_MAX_MS);
  return new Date(Math.max(plain, held));
}
