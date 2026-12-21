import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { AttendanceDaysService } from '../attendance/attendance-days.service';
import { AttendanceReportsService } from '../attendance/attendance-reports.service';
import { BREAK_STATUSES } from '../attendance/attendance.constants';
import { shiftFor } from '../attendance/staff-shift';
import { PricingService } from '../pricing/pricing.service';
import { ProfileStuckService } from '../profile-stuck/profile-stuck.service';
import { CallScorecardMetricsService } from '../target/call-scorecard-metrics.service';
import { addDays, istDayStart, istYmd, makeOffDay } from '../target/scorecard-weeks';
import { CONTACT_OUTCOMES } from '../contact-outcome/contact-outcomes';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';

type Actor = { id: string; role: string };

const AGENT_ROLES = ['call_agent', 'field_agent'];
/** People listed under "Registered that day" (newest first); the count says how many in all. */
export const REGISTERED_LIST_CAP = 30;
/** Visits listed (newest first); the count says how many in all. */
export const VISIT_LIST_CAP = 60;
/** The oldest day the page may ask for. */
const MAX_DAYS_BACK = 366;

/** A day as "YYYY-MM-DD" (IST) or a 400. */
export function parseDay(raw: string | undefined, todayYmd: string): string {
  const value = (raw ?? '').trim() || todayYmd;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('date must look like 2026-12-21');
  }
  if (value > todayYmd) throw new BadRequestException('A day that has not come yet has nothing to show');
  if (value < addDays(todayYmd, -MAX_DAYS_BACK)) throw new BadRequestException('Pick a day in the last year');
  return value;
}

function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/**
 * Agent day (owner, 21 Dec 2026): one agent, one IST day, everything he did, from the numbers the other pages already use:
 * the attendance day and its segments (`AttendanceDaysService`), the scorecard's chat and missed-call counting
 * (`CallScorecardMetricsService.compute` for the day), the profile's "where they are" steps (`ProfileStuckService`) and the
 * Call center / Field ops filters (same where-clauses, one agent). Counts only: no rupee amount and no phone number.
 *
 * Times: a time is always an instant (ISO, UTC); the screen shows it on the IST clock. The day itself is an IST calendar day:
 * `AttendanceDay.date` is that day at 00:00 UTC, every other table is read between `istDayStart(day)` and the next IST midnight.
 */
@Injectable()
export class StaffDayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly days: AttendanceDaysService,
    private readonly reports: AttendanceReportsService,
    private readonly pricing: PricingService,
    private readonly stuck: ProfileStuckService,
    private readonly callMetrics: CallScorecardMetricsService,
  ) {}

  /** Every call and field agent the viewer may open, with the status right now (the live board's own answer). */
  async agents(actor: Actor) {
    const live = await this.reports.liveBoard(actor);
    const people = live.people
      .filter((p) => AGENT_ROLES.includes(p.staff.role))
      .map((p) => ({
        staff: { id: p.staff.id, code: p.staff.code, name: p.staff.name, role: p.staff.role },
        status: p.status,
        since: p.since,
        loginAt: p.loginAt,
        lateMinutes: p.lateMinutes,
        overBreak: p.overBreak,
        atBusiness: p.atBusiness?.name ?? null,
      }));
    return { asOf: live.asOf, today: istYmd(this.clock.now()), people };
  }

  async day(actor: Actor, staffId: string, rawDate: string | undefined) {
    const now = this.clock.now();
    const todayYmd = istYmd(now);
    const ymd = parseDay(rawDate, todayYmd);
    // Same rule as the attendance pages: the CEO everyone, a Manager or Team Lead only people under them. Anything else is 404.
    if (!(await this.days.canSee(actor, staffId)) || actor.id === staffId) throw new NotFoundException('Agent not found');
    const staff = await this.prisma.staff.findFirst({
      where: { id: staffId, role: { in: AGENT_ROLES }, ...NOT_OWNER_ACCOUNT },
      select: { id: true, code: true, name: true, role: true, status: true, shiftStart: true, shiftEnd: true, reportsToId: true, reportsTo: { select: { id: true, name: true, role: true } } },
    });
    if (!staff) throw new NotFoundException('Agent not found');
    const range = { start: istDayStart(ymd), end: istDayStart(addDays(ymd, 1)) };
    const isCall = staff.role === 'call_agent';

    const [attendance, calls, whatsapp, outcomes, registrations] = await Promise.all([
      this.attendanceOf(actor, staff.id, ymd, now),
      this.callsOf(staff.id, range),
      isCall ? this.whatsappOf(staff, range, ymd, now) : Promise.resolve(null),
      this.outcomesOf(staff.id, range),
      this.registrationsOf(staff.id, range),
    ]);
    const field = isCall ? null : await this.fieldOf(staff.id, range);
    return {
      date: ymd,
      isToday: ymd === todayYmd,
      today: todayYmd,
      asOf: now.toISOString(),
      staff: { id: staff.id, code: staff.code, name: staff.name, role: staff.role, status: staff.status, reportsTo: staff.reportsTo ? { id: staff.reportsTo.id, name: staff.reportsTo.name, role: staff.reportsTo.role } : null },
      attendance,
      calls,
      whatsapp,
      outcomes,
      registrations,
      field,
    };
  }

  // ---------------------------------------------------------------- attendance

  private async attendanceOf(actor: Actor, staffId: string, ymd: string, now: Date) {
    const timeline = await this.days.timeline(actor, staffId, ymd, ymd);
    const day = timeline.days[0] ?? null;
    if (!day) return { loggedIn: false, dayType: null, loginAt: null, logoutAt: null, closedReason: null, lateMinutes: 0, productionSeconds: 0, breakSeconds: 0, breakOverSeconds: 0, idleSeconds: 0, startOfDaySeconds: 0, resumeCount: 0, breaks: { count: 0, overCount: 0, items: [] }, segments: [] };
    const policy = await this.pricing.current();
    const [row] = await this.days.rowsBetween(staffId, new Date(`${ymd}T00:00:00.000Z`), new Date(`${ymd}T00:00:00.000Z`), actor);
    const items = day.segments
      .filter((s) => (BREAK_STATUSES as readonly string[]).includes(s.status))
      .map((s) => {
        const end = s.endedAt ? new Date(s.endedAt) : day.logoutAt ? new Date(day.logoutAt) : now;
        const seconds = Math.max(0, Math.floor((end.getTime() - new Date(s.startedAt).getTime()) / 1000));
        const allowanceSeconds = (s.status === 'lunch' ? policy.lunchMinutes : policy.shortBreakMinutes) * 60;
        return { kind: s.status as string, startedAt: s.startedAt, endedAt: s.endedAt, running: !s.endedAt && !day.logoutAt, seconds, allowanceSeconds, exceeded: seconds > allowanceSeconds, overSeconds: Math.max(0, seconds - allowanceSeconds) };
      });
    return {
      loggedIn: Boolean(day.loginAt),
      dayType: day.dayType,
      loginAt: day.loginAt,
      logoutAt: day.logoutAt,
      closedReason: day.closedReason,
      lateMinutes: day.lateMinutes,
      productionSeconds: day.productionSeconds,
      breakSeconds: day.breakSeconds,
      breakOverSeconds: row?.breakOverSeconds ?? 0,
      idleSeconds: row?.idleSeconds ?? 0,
      startOfDaySeconds: day.startOfDaySeconds,
      resumeCount: row?.resumeCount ?? 0,
      breaks: { count: items.length, overCount: items.filter((i) => i.exceeded).length, items },
      segments: day.segments.map((s) => ({ status: s.status, startedAt: s.startedAt, endedAt: s.endedAt })),
    };
  }

  // ---------------------------------------------------------------- calls

  private async callsOf(staffId: string, range: { start: Date; end: Date }) {
    const inDay = { gte: range.start, lt: range.end };
    const [calls, tasks] = await Promise.all([
      // Same rows as the CEO Call center: one agent's calls created in the period.
      this.prisma.callRecord.findMany({ where: { staffId, createdAt: inDay }, select: { id: true, answered: true, durationSec: true, direction: true, subjectId: true } }),
      this.prisma.callbackTask.findMany({ where: { assignedToStaffId: staffId, assignedAt: inDay }, select: { firstAttemptAt: true } }),
    ]);
    const answered = calls.filter((c) => c.answered);
    return {
      made: calls.filter((c) => c.direction !== 'inbound').length,
      taken: calls.filter((c) => c.direction === 'inbound' && c.answered).length,
      total: calls.length,
      answered: answered.length,
      connectPercent: percentOf(answered.length, calls.length),
      talkSeconds: answered.reduce((s, c) => s + (c.durationSec ?? 0), 0),
      /** Calls placed from the pad to a number with no record (the number itself is never shown). */
      dialpad: calls.filter((c) => !c.subjectId).length,
      missedHanded: tasks.length,
      missedCalledBack: tasks.filter((t) => t.firstAttemptAt).length,
    };
  }

  // ---------------------------------------------------------------- WhatsApp

  private async whatsappOf(staff: { id: string; shiftStart: string | null; shiftEnd: string | null }, range: { start: Date; end: Date }, ymd: string, now: Date) {
    const inDay = { gte: range.start, lt: range.end };
    const chats = await this.prisma.whatsAppConversation.findMany({ where: { assignedStaffId: staff.id, assignedAt: inDay }, select: { id: true, assignedAt: true } });
    const msgs = chats.length
      ? await this.prisma.whatsAppMessage.findMany({
          where: { conversationId: { in: chats.map((c) => c.id) }, direction: 'out', sentByStaffId: staff.id },
          orderBy: { createdAt: 'asc' },
          select: { conversationId: true, createdAt: true },
        })
      : [];
    const minutes: number[] = [];
    let replied = 0;
    for (const c of chats) {
      const from = c.assignedAt as Date;
      const reply = msgs.find((m) => m.conversationId === c.id && m.createdAt >= from);
      if (reply) {
        replied += 1;
        minutes.push(Math.max(0, (reply.createdAt.getTime() - from.getTime()) / 60_000));
      }
    }
    // The scorecard's own count of chats answered inside 5 office minutes (metric 7), for this one day.
    const policy = await this.pricing.current();
    const holidays = new Set((await this.prisma.holiday.findMany({ where: { date: { gte: new Date(`${ymd}T00:00:00.000Z`), lte: new Date(`${ymd}T00:00:00.000Z`) } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)));
    const shift = shiftFor(staff as Parameters<typeof shiftFor>[0], policy);
    const raw = (await this.callMetrics.compute([staff.id], range, { now, off: makeOffDay(policy.weeklyOffDays, holidays), shiftOf: () => ({ start: shift.start, end: shift.end }) })).get(staff.id);
    return {
      received: chats.length,
      replied,
      replyPercent: percentOf(replied, chats.length),
      waiting: chats.length - replied,
      medianReplyMinutes: medianOf(minutes),
      answeredFast: raw?.chatsFast ?? 0,
      answeredFastOf: raw?.chatsTotal ?? 0,
      missedFast: raw?.missedFast ?? 0,
      missedFastOf: raw?.missedTotal ?? 0,
    };
  }

  // ---------------------------------------------------------------- outcomes

  private async outcomesOf(staffId: string, range: { start: Date; end: Date }) {
    const inDay = { gte: range.start, lt: range.end };
    const [rows, answeredCalls] = await Promise.all([
      this.prisma.contactOutcome.findMany({ where: { staffId, createdAt: inDay }, select: { outcome: true, callRecordId: true } }),
      this.prisma.callRecord.findMany({ where: { staffId, answered: true, createdAt: inDay, agentOutcome: null }, select: { id: true } }),
    ]);
    const done = new Set(rows.map((r) => r.callRecordId).filter(Boolean));
    const label = new Map(CONTACT_OUTCOMES.map((o) => [o.code as string, o.label]));
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.outcome, (counts.get(r.outcome) ?? 0) + 1);
    return {
      total: rows.length,
      byOutcome: [...counts.entries()].map(([code, count]) => ({ code, label: label.get(code) ?? code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
      callsWithoutOutcome: answeredCalls.filter((c) => !done.has(c.id)).length,
    };
  }

  // ---------------------------------------------------------------- registrations, consents, interviews

  private async registrationsOf(staffId: string, range: { start: Date; end: Date }) {
    const inDay = { gte: range.start, lt: range.end };
    const [seekers, seekerTotal, businesses, partners, interviews] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { registeredByStaffId: staffId, createdAt: inDay }, select: { id: true, code: true, name: true }, orderBy: { createdAt: 'desc' }, take: REGISTERED_LIST_CAP }),
      this.prisma.jobSeeker.count({ where: { registeredByStaffId: staffId, createdAt: inDay } }),
      this.prisma.business.count({ where: { leadCreatedByStaffId: staffId, createdAt: inDay } }),
      this.prisma.referral.count({ where: { registeredByStaffId: staffId, createdAt: inDay } }),
      this.prisma.interview.findMany({ where: { proposedByStaffId: staffId, createdAt: inDay, rescheduledFromId: null }, select: { status: true } }),
    ]);
    // Where each one stands NOW (the profile's own steps), so a person who finished later shows as finished.
    const people = [];
    for (const s of seekers) {
      const view = await this.stuck.forJobSeeker(s.id);
      people.push({ id: s.id, code: s.code, name: s.name, step: view.step, state: view.state, reason: view.reason });
    }
    const byStatus = new Map<string, number>();
    for (const i of interviews) byStatus.set(i.status, (byStatus.get(i.status) ?? 0) + 1);
    return {
      jobSeekers: { count: seekerTotal, people, cut: seekerTotal > people.length, complete: people.filter((p) => p.step === 'complete').length },
      businesses,
      partners,
      interviews: { booked: interviews.length, byStatus: [...byStatus.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => a.status.localeCompare(b.status)) },
    };
  }

  // ---------------------------------------------------------------- field agents

  private async fieldOf(staffId: string, range: { start: Date; end: Date }) {
    const inDay = { gte: range.start, lt: range.end };
    const [visits, checkIns, businessesAdded, vacanciesAdded] = await Promise.all([
      this.prisma.businessVisit.findMany({
        where: { staffId, visitedAt: inDay },
        orderBy: { visitedAt: 'desc' },
        select: { id: true, visitedAt: true, shopName: true, business: { select: { id: true, code: true, name: true } }, purpose: true, outcome: true, durationSeconds: true, geofenceFlag: true, boardPhotoPath: true },
      }),
      this.prisma.fieldCheckIn.findMany({ where: { staffId, checkedInAt: inDay }, orderBy: { checkedInAt: 'asc' }, select: { checkedInAt: true } }),
      this.prisma.business.count({ where: { leadCreatedByStaffId: staffId, createdAt: inDay } }),
      this.prisma.vacancy.count({ where: { capturedByStaffId: staffId, createdAt: inDay } }),
    ]);
    return {
      visits: {
        count: visits.length,
        geofenceMismatches: visits.filter((v) => v.geofenceFlag).length,
        items: visits.slice(0, VISIT_LIST_CAP).map((v) => ({
          id: v.id,
          at: v.visitedAt.toISOString(),
          shop: v.business?.name ?? v.shopName ?? 'Unregistered shop',
          business: v.business ? { id: v.business.id, code: v.business.code } : null,
          purpose: v.purpose,
          outcome: v.outcome,
          minutes: typeof v.durationSeconds === 'number' ? Math.round(v.durationSeconds / 60) : null,
          geofenceFlag: v.geofenceFlag,
          hasBoardPhoto: Boolean(v.boardPhotoPath),
        })),
        cut: visits.length > VISIT_LIST_CAP,
      },
      checkIns: { count: checkIns.length, firstAt: checkIns[0]?.checkedInAt.toISOString() ?? null, lastAt: checkIns[checkIns.length - 1]?.checkedInAt.toISOString() ?? null },
      businessesAdded,
      vacanciesAdded,
    };
  }
}
