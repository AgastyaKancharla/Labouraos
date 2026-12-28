import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { shownNumber } from '../../common/phone/shown-number';
import { AttendanceService } from '../attendance/attendance.service';
import { SignupFactsService } from '../signup-tracker/signup-facts.service';
import { CallScorecardMetricsService } from '../target/call-scorecard-metrics.service';
import { callLaneOf, seesJobSeekerLists } from './call-lane-scope';
import { CallWorkClock, DAY_MS, istDayStart } from './call-work-clock';

export const MY_DAY_RANGES = ['today', 'yesterday', 'week'] as const;
export type MyDayRange = (typeof MY_DAY_RANGES)[number];

const IST_OFFSET_MS = 330 * 60 * 1000;

/** The IST window of a "My day" choice; the week starts on Monday. */
export function myDayWindow(range: MyDayRange, now: Date): { start: Date; end: Date } {
  const today = istDayStart(now);
  const tomorrow = new Date(today.getTime() + DAY_MS);
  if (range === 'yesterday') return { start: new Date(today.getTime() - DAY_MS), end: today };
  if (range === 'today') return { start: today, end: tomorrow };
  const weekday = new Date(today.getTime() + IST_OFFSET_MS).getUTCDay(); // 0 = Sunday
  return { start: new Date(today.getTime() - ((weekday + 6) % 7) * DAY_MS), end: tomorrow };
}

/**
 * The call agent Home's own reads (owner-locked design, 28 Dec 2026). Read only, and every figure or row is the
 * signed-in agent's own. Counts only: no rupee amount is read or returned.
 */
@Injectable()
export class AgentHomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CallWorkClock,
    private readonly attendance: AttendanceService,
    private readonly signupFacts: SignupFactsService,
    private readonly metrics: CallScorecardMetricsService,
  ) {}

  /** The "Today: N" lines, "Given to you today", the app sign-ups who need him, and unread counts of his WhatsApp chats. */
  async extra(staffId: string) {
    const now = this.clock.now();
    const since = istDayStart(now);
    const [jobSeekers, businesses, vacancies, partners, givenTotal, givenDone, app, chats] = await Promise.all([
      this.prisma.jobSeeker.count({ where: { registeredByStaffId: staffId, createdAt: { gte: since } } }),
      this.prisma.business.count({ where: { leadCreatedByStaffId: staffId, createdAt: { gte: since } } }),
      this.prisma.vacancy.count({ where: { capturedByStaffId: staffId, createdAt: { gte: since } } }),
      this.prisma.referral.count({ where: { registeredByStaffId: staffId, createdAt: { gte: since } } }),
      this.prisma.callbackTask.count({ where: { assignedToStaffId: staffId, assignedAt: { gte: since } } }),
      this.prisma.callbackTask.count({ where: { assignedToStaffId: staffId, assignedAt: { gte: since }, status: 'completed' } }),
      this.appRows(staffId),
      this.chats(staffId),
    ]);
    return { added: { jobSeekers, businesses, vacancies, partners }, given: { total: givenTotal, done: givenDone }, app, chats };
  }

  /** Unfinished app sign-ups and "Call me" requests that are assigned to him. Without the contact-me tick nobody calls. */
  private async appRows(staffId: string) {
    const lane = await callLaneOf(this.prisma, staffId);
    const [trackers, requests] = await Promise.all([
      seesJobSeekerLists(lane)
        ? this.prisma.signupTracker.findMany({
            where: { assignedStaffId: staffId, outcome: 'open', finishedAt: null, contactConsent: true },
            orderBy: { stageReachedAt: 'asc' },
            take: 50,
          })
        : Promise.resolve([]),
      this.prisma.customerCallbackRequest.findMany({
        where: { assignedStaffId: staffId, status: 'open' },
        orderBy: { createdAt: 'asc' },
        take: 50,
        select: { id: true, accountId: true, createdAt: true },
      }),
    ]);
    const idsOf = (type: string) => trackers.filter((t) => t.subjectType === type && t.subjectId).map((t) => t.subjectId!);
    const accountIds = [...trackers.map((t) => t.accountId), ...requests.map((r) => r.accountId)].filter((v): v is string => Boolean(v));
    const [seekers, shops, partners, accounts] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { id: { in: idsOf('job_seeker') }, ...NOT_BANNED_SEEKER }, select: { id: true, code: true, name: true, phone: true } }),
      this.prisma.business.findMany({ where: { id: { in: idsOf('business') } }, select: { id: true, code: true, name: true, phone: true } }),
      this.prisma.referral.findMany({ where: { id: { in: idsOf('referral') } }, select: { id: true, code: true, name: true, phone: true } }),
      this.prisma.customerAccount.findMany({ where: { id: { in: accountIds }, status: 'active' }, select: { id: true, displayName: true, phone: true } }),
    ]);
    const subjects = new Map([...seekers, ...shops, ...partners].map((s) => [s.id, s]));
    const byAccount = new Map(accounts.map((a) => [a.id, a]));
    const rows = [];
    for (const t of trackers) {
      const subject = t.subjectId ? subjects.get(t.subjectId) : undefined;
      // A record he may not be shown (banned), or an account that is blocked or gone, is left out.
      if (t.subjectId && !subject) continue;
      const account = t.accountId ? byAccount.get(t.accountId) : undefined;
      if (!subject && !account) continue;
      const stage = await this.signupFacts.stageOf(t.profileKind, t);
      const phone = subject?.phone ?? account?.phone;
      rows.push({
        key: `tracker:${t.id}`,
        trackerId: t.id,
        tag: stage.step === 'payment' ? ('payment' as const) : ('not_finished' as const),
        kind: t.profileKind,
        name: subject?.name ?? account?.displayName ?? null,
        code: subject?.code ?? null,
        phone: phone ? shownNumber(phone) : null,
        subjectType: subject ? t.subjectType : null,
        subjectId: subject ? t.subjectId : null,
        step: stage.step,
        stuckReason: t.stuckReason ?? stage.stuckReason,
        at: t.stageReachedAt.toISOString(),
      });
    }
    for (const r of requests) {
      const account = byAccount.get(r.accountId);
      if (!account) continue;
      rows.push({
        key: `request:${r.id}`,
        trackerId: null,
        tag: 'asked_call' as const,
        kind: null,
        name: account.displayName,
        code: null,
        phone: account.phone ? shownNumber(account.phone) : null,
        subjectType: null,
        subjectId: null,
        step: null,
        stuckReason: null,
        at: r.createdAt.toISOString(),
      });
    }
    return rows;
  }

  /** For each open WhatsApp chat of his that waits: how many messages are unread and why it is his. */
  private async chats(staffId: string): Promise<Record<string, { unread: number; why: 'registered' | 'spoke' | 'given' }>> {
    const rows = await this.prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: staffId, status: 'open', waitingSince: { not: null } },
      orderBy: { waitingSince: 'asc' },
      take: 50,
      select: { id: true, unreadCount: true, subjectType: true, subjectId: true },
    });
    const ids = rows.map((r) => r.subjectId).filter((v): v is string => Boolean(v));
    const [seekers, shops, partners, calls] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { id: { in: ids }, registeredByStaffId: staffId }, select: { id: true } }),
      this.prisma.business.findMany({ where: { id: { in: ids }, leadCreatedByStaffId: staffId }, select: { id: true } }),
      this.prisma.referral.findMany({ where: { id: { in: ids }, registeredByStaffId: staffId }, select: { id: true } }),
      this.prisma.callRecord.findMany({ where: { staffId, answered: true, subjectId: { in: ids } }, select: { subjectId: true }, distinct: ['subjectId'] }),
    ]);
    const registered = new Set([...seekers, ...shops, ...partners].map((r) => r.id));
    const spoke = new Set(calls.map((c) => c.subjectId));
    return Object.fromEntries(
      rows.map((r) => {
        const why = r.subjectId && registered.has(r.subjectId) ? 'registered' : r.subjectId && spoke.has(r.subjectId) ? 'spoke' : 'given';
        return [r.id, { unread: r.unreadCount, why }];
      }),
    );
  }

  async myDay(staffId: string, range: MyDayRange) {
    const now = this.clock.now();
    const window = myDayWindow(range, now);
    const at = { gte: window.start, lt: window.end };
    const calls = { staffId, createdAt: at };
    const [picked, missed, dialled, connected, talk, registered, shops, interviews, raw, worked] = await Promise.all([
      this.prisma.callRecord.count({ where: { ...calls, direction: 'inbound', answered: true } }),
      this.prisma.callbackTask.count({ where: { assignedToStaffId: staffId, OR: [{ assignedAt: at }, { assignedAt: null, createdAt: at }] } }),
      this.prisma.callRecord.count({ where: { ...calls, direction: 'outbound', providerStatus: { not: 'failed' } } }),
      this.prisma.callRecord.count({ where: { ...calls, direction: 'outbound', providerStatus: { not: 'failed' }, answered: true } }),
      this.prisma.callRecord.aggregate({ where: { ...calls, answered: true }, _count: { _all: true }, _sum: { durationSec: true } }),
      this.prisma.jobSeeker.count({ where: { registeredByStaffId: staffId, createdAt: at } }),
      this.prisma.business.count({ where: { leadCreatedByStaffId: staffId, createdAt: at } }),
      this.prisma.interview.count({ where: { proposedByStaffId: staffId, proposedAt: at } }),
      // The scorecard's own counting (who gets the credit) for consents, payments and agreements. Its response-time
      // figures are not read here, so the office calendar does not matter.
      this.metrics.compute([staffId], window, { now, off: () => false, shiftOf: () => ({ start: '09:00', end: '19:00' }) }),
      this.workedSeconds(staffId, window, now),
    ]);
    const mine = raw.get(staffId);
    const answered = talk._count._all;
    // His own phone's rings; null until any ring is recorded, so the tile stays away instead of showing a false zero.
    const rung = { staffId, rangAt: at };
    const [recorded, rang, rangMissed] = await Promise.all([
      this.prisma.agentRing.findFirst({ where: { rangAt: { lt: window.end } }, select: { id: true } }),
      this.prisma.agentRing.count({ where: rung }),
      this.prisma.agentRing.count({ where: { ...rung, outcome: { in: ['missed', 'rejected'] } } }),
    ]);
    return {
      range,
      rings: recorded ? { rang, missed: rangMissed } : null,
      received: { picked, missed },
      dialled: { connected, noAnswer: dialled - connected },
      talkSeconds: talk._sum.durationSec ?? 0,
      answered,
      workedSeconds: worked,
      conversionPercent: answered > 0 ? Math.round(((registered + shops) / answered) * 100) : null,
      jobSeekers: { registered, consented: mine?.jobSeekersOnboarded ?? 0 },
      jobSeekerPayments: mine ? mine.jsPayStep1 + mine.jsPayStep2 + mine.jsPayStep3 : 0,
      businesses: { registered: shops, onboarded: mine?.businessOnboarded ?? 0 },
      businessPayments: mine ? mine.bizFirstHire + mine.bizFullAtSelection + mine.bizBalance : 0,
      interviews,
    };
  }

  /** Attendance production time: closed days as stored, today as it stands now. */
  private async workedSeconds(staffId: string, window: { start: Date; end: Date }, now: Date): Promise<number> {
    const key = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
    const todayKey = key(istDayStart(now));
    const firstKey = key(window.start);
    const lastKey = key(new Date(window.end.getTime() - 1));
    const days = await this.prisma.attendanceDay.findMany({
      where: { staffId, date: { gte: new Date(`${firstKey}T00:00:00.000Z`), lte: new Date(`${lastKey}T00:00:00.000Z`) } },
      select: { date: true, productionSeconds: true },
    });
    let total = days.filter((d) => d.date.toISOString().slice(0, 10) !== todayKey).reduce((sum, d) => sum + d.productionSeconds, 0);
    if (lastKey >= todayKey) total += (await this.attendance.today(staffId)).productionSeconds;
    return total;
  }
}
