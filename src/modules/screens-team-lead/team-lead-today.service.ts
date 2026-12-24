import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { AttendanceReportsService } from '../attendance/attendance-reports.service';
import { minutesOfDay } from '../attendance/staff-shift';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { LoginCodeService } from '../login-code/login-code.service';
import { PasswordResetService } from '../password-reset/password-reset.service';
import { RequestsService } from '../requests/requests.service';
import { CallDayCounts, CallScorecardSummary, ScorecardService } from '../target/scorecard.service';
import { MetricsContext } from '../target/call-scorecard-metrics.service';
import { officeMinutesBetween } from '../target/scorecard-weeks';
import { InboundCallRouter } from '../telephony/inbound-call-router.service';
import { WhatsAppInboxService } from '../whatsapp-inbox/whatsapp-inbox.service';
import { pendingOutcomeCalls } from '../contact-outcome/pending-outcome';
import { STUCK_STATUSES, TeamLeadChecksService } from './team-lead-checks.service';
import { Actor, Member, TeamLeadScreensService } from './team-lead-screens.service';
import { to12h } from '../../common/time/clock12';

/** A chat is red on the Team Lead's screen after 5 working minutes (scorecard metric 7); the bell stays at 15. */
export const CHAT_RED_MINUTES = 5;
/** A missed call is red when not called back within 30 working minutes (scorecard metric 8). */
export const MISSED_CALL_RED_MINUTES = 30;
/** Not logged in this many minutes after the shift start: on the Act-now list. */
const NOT_LOGGED_IN_AFTER_MINUTES = 15;
/** Idle this long: on the Act-now list. */
const IDLE_AFTER_SECONDS = 5 * 60;
const DAY_MS = 24 * 3600 * 1000;
/** How long the heavier half of the board is kept per Team Lead (a screen refresh time, not a business rule). */
const BOARD_CACHE_SECONDS = 30;
const BOARD_CACHE_MAX_SECONDS = 300;
/** The same "registration not finished" statuses as the work list (`TeamLeadChecksService.work`). */
const OPEN_REGISTRATION_STATUSES = Object.keys(STUCK_STATUSES);

export type ActKind =
  | 'chat_waiting'
  | 'missed_call'
  | 'nobody_has_it'
  | 'login_code'
  | 'password_reset'
  | 'id_check'
  | 'agent_over_break'
  | 'agent_idle'
  | 'agent_not_logged_in'
  | 'request'
  | 'interview_result_overdue'
  | 'no_show_to_review'
  | 'visit_proof';

/** One line of "Act now". No phone number and no money: names, codes, counts and minutes only. */
export interface ActRow {
  key: string;
  kind: ActKind;
  tone: 'red' | 'amber';
  /** How late it is, in minutes (working minutes for chats and missed calls); null when it has no clock. */
  minutes: number | null;
  title: string;
  detail: string | null;
  holder: { id: string; name: string } | null;
  /** The ids the row's button needs (chat id, missed call id, request ref, staff id, visit day). */
  ref: Record<string, string | number | null>;
}

interface SlowPart {
  at: number;
  cards: Map<string, CallScorecardSummary>;
  days: Map<string, CallDayCounts>;
  clock: MetricsContext;
  rows: ActRow[];
  counts: { requests: number; idChecks: number; visitProof: number; interviewResultsOverdue: number; noShowsToReview: number; stuck: number };
  followUpsOverdue: Map<string, number>;
  field: Map<string, { visits: number; businessesOnboarded: number; interviews: number; visitsFlagged: number; firstVisitAt: string | null }>;
}

/**
 * The Team Lead's Today page in one answer (Team Lead redesign, owner 21 Dec 2026): what to act on now, what each
 * agent is doing, and the week's scorecard points. It only COMPOSES services that already exist: the live attendance
 * board, `ScorecardService.callSummaries` / `callDayBoard` (the one scorecard calculation), the WhatsApp waiting list,
 * the missed calls, requests, ID checks, the work list and visit proof. Own team only (every part is scoped by the
 * Team Lead's reporting line), counts and points only: no rupee amount and no phone number is in the answer (the page
 * reads a missed caller's whole number from the audited `/telephony/missed-calls`, so a polled answer never writes an
 * audit row every few seconds).
 *
 * The page polls it: live status, chats and missed calls are read every time; the heavier parts (scorecards, ID
 * checks, requests, work list, visits) are kept for `TL_TODAY_BOARD_CACHE_SECONDS` (default 30) per Team Lead.
 */
@Injectable()
export class TeamLeadTodayService {
  private readonly slow = new Map<string, SlowPart>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly screens: TeamLeadScreensService,
    private readonly checks: TeamLeadChecksService,
    private readonly live: AttendanceReportsService,
    private readonly scorecards: ScorecardService,
    private readonly inbox: WhatsAppInboxService,
    private readonly requests: RequestsService,
    private readonly loginCodes: LoginCodeService,
    private readonly resets: PasswordResetService,
    @Optional() private readonly callers?: InboundCallRouter,
  ) {}

  private cacheMs(): number {
    const raw = process.env.TL_TODAY_BOARD_CACHE_SECONDS;
    const seconds = raw === undefined || raw === '' ? BOARD_CACHE_SECONDS : Number(raw);
    return (Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, BOARD_CACHE_MAX_SECONDS) : BOARD_CACHE_SECONDS) * 1000;
  }

  async board(actor: Actor, opts: { fresh?: boolean } = {}) {
    const team = await this.screens.members(actor);
    const now = this.clock.now();
    const today = istDayKey(now);
    const me = await this.screens.team(actor);
    const slow = await this.slowPart(actor, team, now, Boolean(opts.fresh));
    const ids = team.map((m) => m.id);
    const nameOf = (id: string | null | undefined) => {
      if (!id) return null;
      if (id === actor.id) return { id, name: 'You' };
      const member = team.find((m) => m.id === id);
      return member ? { id, name: member.name } : null;
    };

    // ---- live: attendance, chats, missed calls, sign-in requests ----
    const [liveBoard, chats, missed, codes, resetRows] = await Promise.all([
      this.live.liveBoard(actor),
      this.inbox.waitingChats(actor),
      this.prisma.callbackTask.findMany({
        where: { status: { in: ['pending', 'assigned'] }, OR: [{ assignedToStaffId: null }, { assignedToStaffId: { in: [...ids, actor.id] } }] },
        orderBy: { createdAt: 'asc' },
        take: 300,
        select: { id: true, phone: true, callerName: true, assignedToStaffId: true, assignedAt: true, firstAttemptAt: true, createdAt: true },
      }),
      this.loginCodes.listPending(actor),
      this.resets.listPending(actor),
    ]);
    const office = (from: Date, staffId: string | null) => Math.floor(officeMinutesBetween(from, now, slow.clock.shiftOf(staffId ?? ''), slow.clock.off));

    const rows: ActRow[] = [...slow.rows];

    // Chats: red at 5 working minutes with the person who holds it (or with nobody).
    const chatRows = chats.map((c) => ({ ...c, minutes: office(c.waitingSince, c.assignedStaffId) }));
    for (const c of chatRows.filter((r) => r.assignedStaffId && r.minutes >= CHAT_RED_MINUTES)) {
      rows.push({ key: `chat.${c.id}`, kind: 'chat_waiting', tone: 'red', minutes: c.minutes, title: `Chat waiting ${c.minutes} min · ${c.name}`, detail: null, holder: nameOf(c.assignedStaffId), ref: { conversationId: c.id } });
    }
    // Missed calls: one row per number and holder (repeat calls are one row), red at 30 working minutes with no call back.
    const missedGroups = new Map<string, typeof missed>();
    for (const task of missed) {
      const key = `${task.phone.replace(/\D/g, '').slice(-10)}|${task.assignedToStaffId ?? ''}`;
      missedGroups.set(key, [...(missedGroups.get(key) ?? []), task]);
    }
    const missedRows = [...missedGroups.values()].map((tasks) => {
      const first = tasks[0];
      const from = first.assignedAt ?? first.createdAt;
      return { id: first.id, phone: first.phone, callerName: first.callerName, holderId: first.assignedToStaffId, rings: tasks.length, calledBack: tasks.some((t) => t.firstAttemptAt), minutes: office(from, first.assignedToStaffId) };
    });
    const lateMissed = missedRows.filter((r) => r.holderId && !r.calledBack && r.minutes >= MISSED_CALL_RED_MINUTES);
    for (const m of lateMissed.slice(0, 30)) {
      const caller = this.callers ? await this.callers.identify(m.phone).catch(() => null) : null;
      const who = caller ? `${caller.name} (${caller.code})` : m.callerName ? `${m.callerName} (new)` : 'New caller';
      rows.push({ key: `missed.${m.id}`, kind: 'missed_call', tone: 'red', minutes: m.minutes, title: `Missed call not called back · ${who}`, detail: m.rings > 1 ? `Rang ${m.rings} times` : null, holder: nameOf(m.holderId), ref: { callbackId: m.id } });
    }
    // Chats and missed calls nobody holds: one row each with the count and the oldest wait.
    const freeChats = chatRows.filter((r) => !r.assignedStaffId);
    if (freeChats.length) {
      const oldest = Math.max(...freeChats.map((r) => r.minutes));
      rows.push({ key: 'nobody.chats', kind: 'nobody_has_it', tone: oldest >= CHAT_RED_MINUTES ? 'red' : 'amber', minutes: oldest, title: `${freeChats.length} ${freeChats.length === 1 ? 'chat' : 'chats'} with nobody`, detail: `Oldest: ${freeChats[0].name}`, holder: null, ref: { what: 'chat', conversationId: freeChats[0].id, count: freeChats.length } });
    }
    const freeMissed = missedRows.filter((r) => !r.holderId);
    if (freeMissed.length) {
      const oldest = Math.max(...freeMissed.map((r) => r.minutes));
      rows.push({ key: 'nobody.missed', kind: 'nobody_has_it', tone: oldest >= MISSED_CALL_RED_MINUTES ? 'red' : 'amber', minutes: oldest, title: `${freeMissed.length} missed ${freeMissed.length === 1 ? 'call' : 'calls'} with nobody`, detail: null, holder: null, ref: { what: 'missed_call', callbackId: freeMissed[0].id, count: freeMissed.length } });
    }
    // People who cannot start work until the Team Lead acts.
    for (const c of codes as Array<{ id: string; createdAt: Date; staff: { id: string; name: string } }>) {
      rows.push({ key: `code.${c.id}`, kind: 'login_code', tone: 'red', minutes: Math.max(0, Math.floor((now.getTime() - c.createdAt.getTime()) / 60_000)), title: `${c.staff.name} is waiting for a login code`, detail: null, holder: null, ref: { requestId: c.id, staffId: c.staff.id } });
    }
    for (const r of resetRows) {
      rows.push({ key: `reset.${r.id}`, kind: 'password_reset', tone: 'red', minutes: Math.max(0, Math.floor((now.getTime() - r.createdAt.getTime()) / 60_000)), title: `${r.staff.name} asked for a password reset`, detail: 'Call them back on a number you know before you give the code', holder: null, ref: { requestId: r.id, staffId: r.staff.id } });
    }

    // ---- the floor: one card per agent, call agents first ----
    const workingDay = !slow.clock.off(today);
    const dayStartMs = istStartOfDay(today).getTime();
    const floor = team
      .filter((m) => !m.isOwnerAccount)
      .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'call_agent' ? -1 : 1))
      .map((member) => {
        const liveRow = liveBoard.people.find((p) => p.staff.id === member.id) ?? null;
        const status = liveRow?.status ?? 'not_logged_in';
        const shift = slow.clock.shiftOf(member.id);
        const sinceShiftStart = Math.floor((now.getTime() - (dayStartMs + minutesOfDay(shift.start) * 60_000)) / 60_000);
        const notLoggedInMinutes = workingDay && status === 'not_logged_in' && sinceShiftStart >= NOT_LOGGED_IN_AFTER_MINUTES ? sinceShiftStart : null;
        const base = {
          staff: { id: member.id, code: member.code, name: member.name, role: member.role },
          status,
          since: liveRow?.since ?? null,
          lateMinutes: liveRow?.lateMinutes ?? 0,
          overBreak: liveRow?.overBreak ?? false,
          notLoggedInMinutes,
          atBusiness: liveRow?.atBusiness?.name ?? null,
        };
        if (liveRow?.overBreak) {
          rows.push({ key: `break.${member.id}`, kind: 'agent_over_break', tone: 'red', minutes: liveRow.since ? Math.floor((now.getTime() - new Date(liveRow.since).getTime()) / 60_000) : null, title: `${member.name} is over the break`, detail: null, holder: null, ref: { staffId: member.id } });
        } else if (status === 'idle' && liveRow?.since && now.getTime() - new Date(liveRow.since).getTime() >= IDLE_AFTER_SECONDS * 1000) {
          rows.push({ key: `idle.${member.id}`, kind: 'agent_idle', tone: 'amber', minutes: Math.floor((now.getTime() - new Date(liveRow.since).getTime()) / 60_000), title: `${member.name} is idle`, detail: null, holder: null, ref: { staffId: member.id } });
        } else if (notLoggedInMinutes !== null) {
          rows.push({ key: `login.${member.id}`, kind: 'agent_not_logged_in', tone: 'red', minutes: notLoggedInMinutes, title: `${member.name} has not logged in`, detail: `Shift started at ${to12h(shift.start)}`, holder: null, ref: { staffId: member.id } });
        }
        if (member.role === 'call_agent') {
          const card = slow.cards.get(member.id) ?? null;
          const day = slow.days.get(member.id) ?? null;
          const myChats = chatRows.filter((r) => r.assignedStaffId === member.id);
          const myMissed = missedRows.filter((r) => r.holderId === member.id && !r.calledBack);
          return {
            ...base,
            kind: 'call_agent' as const,
            today: day
              ? { jobSeekersOnboarded: day.jobSeekersOnboarded, onboardedTarget: day.perDayTarget, jobSeekerPayments: day.jobSeekerPayments, businessPayments: day.businessPayments, interviewsHeld: day.interviewsHeld }
              : null,
            holding: {
              chatsWaiting: myChats.length,
              chatsOver5: myChats.filter((r) => r.minutes >= CHAT_RED_MINUTES).length,
              oldestChatMinutes: myChats.length ? Math.max(...myChats.map((r) => r.minutes)) : null,
              missedCalls: myMissed.length,
              missedOver30: myMissed.filter((r) => r.minutes >= MISSED_CALL_RED_MINUTES).length,
              oldestMissedMinutes: myMissed.length ? Math.max(...myMissed.map((r) => r.minutes)) : null,
              noOutcome: day?.recordsOpen ?? 0,
              followUpsOverdue: slow.followUpsOverdue.get(member.id) ?? 0,
            },
            week: card
              ? { points: card.points, pointsTarget: card.pointsTarget, pointsPercent: card.pointsPercent, rag: card.rag, label: card.periodLabel.split(' · ')[0], period: card.period }
              : null,
          };
        }
        const field = slow.field.get(member.id) ?? { visits: 0, businessesOnboarded: 0, interviews: 0, visitsFlagged: 0, firstVisitAt: null };
        return { ...base, kind: 'field_agent' as const, today: field, measureOnly: true };
      });

    // ---- the week: the agents' scorecard points added up ----
    const cards = [...slow.cards.values()];
    const withTarget = cards.filter((c) => c.pointsTarget !== null);
    const week = {
      agents: cards.length,
      points: Math.round(cards.reduce((sum, c) => sum + c.points, 0) * 10) / 10,
      pointsTarget: withTarget.length ? withTarget.reduce((sum, c) => sum + (c.pointsTarget ?? 0), 0) : null,
      green: cards.filter((c) => c.rag === 'green').length,
      amber: cards.filter((c) => c.rag === 'amber').length,
      red: cards.filter((c) => c.rag === 'red').length,
      measureOnly: cards.filter((c) => c.rag === null).length,
      labels: [...new Set(cards.map((c) => c.periodLabel.split(' · ')[0]))],
    };
    // Until noon: what the morning share-out did.
    const noon = dayStartMs + 12 * 3600 * 1000;
    const share = now.getTime() < noon ? await this.inbox.morningShareToday([...ids, actor.id], now) : null;

    rows.sort((a, b) => (a.tone === b.tone ? (b.minutes ?? -1) - (a.minutes ?? -1) : a.tone === 'red' ? -1 : 1));
    return {
      asOf: now.toISOString(),
      date: today,
      teamName: me.teamName,
      rules: { chatRedMinutes: CHAT_RED_MINUTES, missedCallRedMinutes: MISSED_CALL_RED_MINUTES, teamLeadBellMinutes: 15 },
      actNow: rows,
      counts: {
        ...slow.counts,
        chatsWaiting: chatRows.length,
        chatsOver5: chatRows.filter((r) => r.minutes >= CHAT_RED_MINUTES).length,
        chatsWithNobody: freeChats.length,
        missedCallsWaiting: missedRows.filter((r) => !r.calledBack).length,
        missedCallsOver30: missedRows.filter((r) => !r.calledBack && r.minutes >= MISSED_CALL_RED_MINUTES).length,
        missedCallsWithNobody: freeMissed.length,
        loginCodes: codes.length + resetRows.length,
      },
      /** Logged-in or not, the people a chat or missed call may be given to (own team's call agents). */
      giveTo: team.filter((m) => m.role === 'call_agent' && !m.isOwnerAccount).map((m) => ({ id: m.id, name: m.name, code: m.code, loggedIn: !['not_logged_in', 'logged_out', 'on_leave'].includes(liveBoard.people.find((p) => p.staff.id === m.id)?.status ?? 'not_logged_in') })),
      floor,
      week,
      morningShare: share ? { ...share, stillWaiting: freeChats.length + freeMissed.length } : null,
    };
  }

  /**
   * What one agent of the team holds right now (the agent page's "Today" tab): chats waiting, missed calls to call
   * back, answered calls with no outcome, follow-ups overdue and registrations not finished. Counts only.
   */
  async openWork(actor: Actor, staffId: string) {
    const member = await this.screens.requireMember(actor, staffId);
    const now = this.clock.now();
    const [chats, missed, noOutcome, followUpsOverdue, stuck] = await Promise.all([
      this.prisma.whatsAppConversation.findMany({ where: { status: 'open', assignedStaffId: staffId, waitingSince: { not: null } }, select: { waitingSince: true }, orderBy: { waitingSince: 'asc' }, take: 200 }),
      this.prisma.callbackTask.findMany({ where: { status: { in: ['pending', 'assigned'] }, assignedToStaffId: staffId, firstAttemptAt: null }, select: { assignedAt: true, createdAt: true }, orderBy: { createdAt: 'asc' }, take: 200 }),
      pendingOutcomeCalls(this.prisma, [staffId]),
      this.prisma.followUpTask.count({ where: { assignedStaffId: staffId, status: 'pending', dueAt: { lt: now } } }),
      this.prisma.jobSeeker.count({
        where: { OR: [{ assignedStaffId: staffId }, { assignedStaffId: null, registeredByStaffId: staffId }], status: { in: OPEN_REGISTRATION_STATUSES }, createdAt: { lte: new Date(now.getTime() - DAY_MS), gte: new Date(now.getTime() - 30 * DAY_MS) }, anonymisedAt: null },
      }),
    ]);
    const { clock } = await this.scorecards.callDayBoard([staffId], { now });
    const office = (from: Date) => Math.floor(officeMinutesBetween(from, now, clock.shiftOf(staffId), clock.off));
    const chatMinutes = chats.map((c) => office(c.waitingSince as Date));
    const missedMinutes = missed.map((m) => office(m.assignedAt ?? m.createdAt));
    return {
      staffId: member.id,
      asOf: now.toISOString(),
      chatsWaiting: chats.length,
      chatsOver5: chatMinutes.filter((m) => m >= CHAT_RED_MINUTES).length,
      oldestChatMinutes: chatMinutes.length ? Math.max(...chatMinutes) : null,
      missedCalls: missed.length,
      missedOver30: missedMinutes.filter((m) => m >= MISSED_CALL_RED_MINUTES).length,
      oldestMissedMinutes: missedMinutes.length ? Math.max(...missedMinutes) : null,
      callsWithNoOutcome: noOutcome.length,
      followUpsOverdue,
      registrationsNotFinished: stuck,
    };
  }

  /**
   * Coaching (the Coaching page's two additions, 21 Dec 2026): shared audits of the last 30 days with no coaching
   * note linked to them yet ("Not coached yet"; critical fails first, then the lowest score), and for each agent
   * when he was last coached. Uses what is already stored: a coaching note's `callQualityScoreId`. No comments, no
   * phone numbers: names, scores and dates.
   */
  async coaching(actor: Actor) {
    const team = (await this.screens.members(actor)).filter((m) => !m.isOwnerAccount);
    const ids = team.map((m) => m.id);
    const now = this.clock.now();
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const [audits, notes] = await Promise.all([
      this.prisma.callQualityScore.findMany({
        where: { staffId: { in: ids }, sharedAt: { not: null }, createdAt: { gte: since } },
        select: { id: true, staffId: true, callRecordId: true, score: true, criticalFails: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.staffCoachingNote.findMany({
        where: { staffId: { in: ids }, kind: { in: ['note', 'one_to_one', 'quality_coaching'] } },
        select: { staffId: true, callQualityScoreId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
    ]);
    const coached = new Set(notes.map((n) => n.callQualityScoreId).filter((id): id is string => Boolean(id)));
    const open = audits.filter((a) => !coached.has(a.id));
    const calls = open.length ? await this.prisma.callRecord.findMany({ where: { id: { in: open.map((a) => a.callRecordId) } }, select: { id: true, code: true } }) : [];
    const nameOf = (id: string) => team.find((m) => m.id === id) ?? null;
    const rank = (a: (typeof open)[number]) => (a.criticalFails.length > 0 ? -1 : a.score);
    return {
      notCoachedYet: open
        .sort((a, b) => rank(a) - rank(b) || b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 30)
        .map((a) => ({
          auditId: a.id,
          callId: a.callRecordId,
          callCode: calls.find((c) => c.id === a.callRecordId)?.code ?? null,
          agent: nameOf(a.staffId) ? { id: a.staffId, name: nameOf(a.staffId)!.name } : null,
          score: a.criticalFails.length > 0 ? 0 : a.score,
          criticalFail: a.criticalFails.length > 0,
          at: a.createdAt.toISOString(),
        })),
      notCoachedCount: open.length,
      agents: team.map((m) => {
        const last = notes.find((n) => n.staffId === m.id) ?? null;
        return {
          staff: { id: m.id, code: m.code, name: m.name, role: m.role },
          lastCoachedAt: last?.createdAt.toISOString() ?? null,
          lastCoachedDaysAgo: last ? Math.floor((now.getTime() - last.createdAt.getTime()) / DAY_MS) : null,
          auditsNotCoached: open.filter((a) => a.staffId === m.id).length,
        };
      }),
    };
  }

  /** Scorecards, ID checks, requests, the work list and visits: kept for a short while per Team Lead (the page polls). */
  private async slowPart(actor: Actor, team: Member[], now: Date, fresh: boolean): Promise<SlowPart> {
    const ttl = this.cacheMs();
    const kept = this.slow.get(actor.id);
    if (!fresh && kept && ttl > 0 && Math.abs(now.getTime() - kept.at) < ttl) return kept;
    const tracked = team.filter((m) => !m.isOwnerAccount);
    const callIds = tracked.filter((m) => m.role === 'call_agent').map((m) => m.id);
    const fieldIds = tracked.filter((m) => m.role === 'field_agent').map((m) => m.id);
    const dayStart = istStartOfDay(istDayKey(now));
    const [cards, dayBoard, waiting, registrations, work, visits, followUps, fieldAgreements, fieldInterviews] = await Promise.all([
      this.scorecards.callSummaries(callIds, { now }),
      this.scorecards.callDayBoard(tracked.map((m) => m.id), { now }),
      this.requests.waiting(actor),
      this.checks.registrations(actor),
      this.checks.work(actor),
      this.checks.visits(actor),
      this.prisma.followUpTask.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: callIds }, status: 'pending', dueAt: { lt: now } }, _count: { _all: true } }),
      this.prisma.businessAgreement.findMany({ where: { signedAt: { gte: dayStart, lte: now }, business: { accountAgentId: { in: fieldIds } } }, select: { businessId: true, business: { select: { accountAgentId: true } } } }),
      this.prisma.interview.findMany({
        where: { slotStartsAt: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) }, status: { notIn: ['cancelled', 'declined', 'rescheduled'] }, business: { accountAgentId: { in: fieldIds } } },
        select: { business: { select: { accountAgentId: true } } },
      }),
    ]);
    const rows: ActRow[] = [];
    const minutesSince = (iso: string) => Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
    for (const r of waiting) {
      rows.push({ key: `request.${r.ref}`, kind: 'request', tone: 'amber', minutes: minutesSince(r.createdAt), title: `${r.person?.name ?? r.about?.name ?? 'Someone'} · ${r.title}`, detail: r.summary, holder: null, ref: { ref: r.ref, requestKind: r.kind } });
    }
    const idRows = registrations.rows.filter((row) => row.needsTeamLead && row.approval.canDecide);
    for (const row of idRows.slice(0, 20)) {
      rows.push({ key: `id.${row.subjectType}.${row.person.id}`, kind: 'id_check', tone: 'amber', minutes: minutesSince(row.registeredAt), title: `ID check waiting · ${row.person.name} (${row.person.code})`, detail: row.verdict, holder: row.registeredBy ? { id: row.registeredBy.id, name: row.registeredBy.name } : null, ref: { subjectType: row.subjectType, subjectId: row.person.id } });
    }
    const overdueResults = work.interviews.filter((i) => i.status === 'Owner result overdue');
    for (const i of overdueResults.slice(0, 20)) {
      rows.push({ key: `result.${i.id}`, kind: 'interview_result_overdue', tone: 'amber', minutes: minutesSince(i.at), title: `Interview result overdue · ${i.jobSeeker.firstName} (${i.jobSeeker.code}) at ${i.business}`, detail: i.trade, holder: i.fieldAgent ? { id: i.fieldAgent.id, name: i.fieldAgent.name } : null, ref: { interviewId: i.id, staffId: i.fieldAgent?.id ?? null } });
    }
    const noShows = work.matchmaker.noShowReview ?? [];
    if (noShows.length) {
      rows.push({ key: 'noshow.review', kind: 'no_show_to_review', tone: 'amber', minutes: null, title: `${noShows.length} no-show ${noShows.length === 1 ? 'result' : 'results'} to review`, detail: 'An agent recorded these without the owner’s code', holder: null, ref: { count: noShows.length } });
    }
    const flagged = visits.rows.filter((v) => v.flags.length && !v.check);
    for (const v of flagged.slice(0, 10)) {
      rows.push({ key: `visit.${v.id}`, kind: 'visit_proof', tone: 'red', minutes: minutesSince(v.at), title: `Visit proof to check · ${v.shop}`, detail: null, holder: v.agent ? { id: v.agent.id, name: v.agent.name } : null, ref: { visitId: v.id, date: visits.date } });
    }
    const olderFlagged = Math.max(0, (visits.summary.toCheckAllDays ?? 0) - flagged.length);
    if (olderFlagged > 0) {
      rows.push({ key: 'visit.older', kind: 'visit_proof', tone: 'red', minutes: null, title: `${olderFlagged} older ${olderFlagged === 1 ? 'visit' : 'visits'} still to check for proof`, detail: null, holder: null, ref: { date: visits.toCheckDays.find((d) => d.date !== visits.date)?.date ?? null, count: olderFlagged } });
    }
    const field = new Map<string, { visits: number; businessesOnboarded: number; interviews: number; visitsFlagged: number; firstVisitAt: string | null }>();
    for (const id of fieldIds) {
      const mine = visits.rows.filter((v) => v.agent?.id === id);
      field.set(id, {
        visits: mine.length,
        businessesOnboarded: new Set(fieldAgreements.filter((a) => a.business.accountAgentId === id).map((a) => a.businessId)).size,
        interviews: fieldInterviews.filter((i) => i.business.accountAgentId === id).length,
        visitsFlagged: mine.filter((v) => v.flags.length && !v.check).length,
        firstVisitAt: mine[0]?.at ?? null,
      });
    }
    const part: SlowPart = {
      at: now.getTime(),
      cards,
      days: dayBoard.days,
      clock: dayBoard.clock,
      rows,
      counts: {
        requests: waiting.length,
        idChecks: idRows.length,
        visitProof: visits.summary.toCheckAllDays ?? visits.summary.toCheck,
        interviewResultsOverdue: overdueResults.length,
        noShowsToReview: noShows.length,
        stuck: work.summary.stuck,
      },
      followUpsOverdue: new Map(followUps.filter((f) => f.assignedStaffId).map((f) => [f.assignedStaffId as string, f._count._all])),
      field,
    };
    this.slow.set(actor.id, part);
    return part;
  }
}
