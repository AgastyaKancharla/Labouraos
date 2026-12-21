import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { CONTACT_OUTCOMES, NOT_INTERESTED_REASONS, istDayStart } from './contact-outcomes';
import { pendingOutcomeCalls } from './pending-outcome';

const DAY_MS = 24 * 60 * 60 * 1000;
const SILENT_MS = 48 * 60 * 60 * 1000;

export interface ReportActor {
  id: string;
  role: string;
}

interface Unit {
  staffId: string | null;
  source: string;
  kind: 'chat' | 'call' | 'missed';
}

/** 'YYYY-MM-DD' of an IST day → its start instant. */
function istDay(value: string | undefined, fallback: Date): Date {
  if (value === undefined || value === '') return istDayStart(fallback);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new BadRequestException('Dates must be YYYY-MM-DD');
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - (5 * 60 + 30) * 60_000);
}

/**
 * "Leads today" (owner, 21 Dec 2026): how many chats and calls landed in a period and what came of them. Scoped like every
 * report: an agent sees himself, a Team Lead his own team, a Manager his tree, the CEO everyone. Finance, HR and the Quality
 * Auditor are refused at the route. The funnel's "paid" is a count (no money).
 */
@Injectable()
export class ContactOutcomeReportService {
  constructor(private readonly prisma: PrismaService) {}

  /** The staff ids the viewer may see (null = everyone). */
  async scopeOf(actor: ReportActor): Promise<string[] | null> {
    switch (actor.role) {
      case 'ceo':
        return null;
      case 'manager':
        return managerTreeIds(this.prisma, actor.id);
      case 'team_lead':
        return new OwnTeam(this.prisma).memberIds(actor.id);
      case 'call_agent':
        return [actor.id];
      default:
        throw new ForbiddenException('This report is not for your role');
    }
  }

  async report(actor: ReportActor, query: { from?: string; to?: string; groupBy?: string }, now: Date) {
    const scope = await this.scopeOf(actor);
    const groupBy = query.groupBy === 'source' ? 'source' : query.groupBy === undefined || query.groupBy === 'agent' ? 'agent' : null;
    if (!groupBy) throw new BadRequestException('groupBy must be agent or source');
    const from = istDay(query.from, now);
    const toDay = istDay(query.to, now);
    const to = new Date(toDay.getTime() + DAY_MS); // exclusive
    if (to.getTime() <= from.getTime()) throw new BadRequestException('to must not be before from');
    if (to.getTime() - from.getTime() > 93 * DAY_MS) throw new BadRequestException('Pick at most 93 days');
    const inRange = { gte: from, lt: to };
    const staffIn = scope ? { in: scope } : undefined;

    // ---- chats landed (rounds that began in the period) ----
    const [rounds, convs] = await Promise.all([
      this.prisma.contactOutcome.findMany({ where: { channel: 'whatsapp', openedAt: inRange, ...(staffIn ? { staffId: staffIn } : {}) } }),
      this.prisma.whatsAppConversation.findMany({
        where: { openedAt: inRange, ...(staffIn ? { assignedStaffId: staffIn } : {}) },
        select: { id: true, assignedStaffId: true, adSourceId: true, openedAt: true },
      }),
    ]);
    const chatKey = (conversationId: string | null, openedAt: Date | null) => `${conversationId}|${openedAt?.getTime()}`;
    const chats = new Map<string, { conversationId: string; openedAt: Date; staffId: string | null; source: string }>();
    for (const c of convs) chats.set(chatKey(c.id, c.openedAt), { conversationId: c.id, openedAt: c.openedAt, staffId: c.assignedStaffId, source: c.adSourceId ? 'ad' : 'walk_in_chat' });
    for (const r of rounds) chats.set(chatKey(r.conversationId, r.openedAt), { conversationId: r.conversationId!, openedAt: r.openedAt!, staffId: r.staffId, source: r.source ?? 'walk_in_chat' });
    const chatRounds = [...chats.values()];

    // replied: a staff message in that conversation from the round's start
    const replied = new Set<string>();
    if (chatRounds.length) {
      const msgs = await this.prisma.whatsAppMessage.findMany({
        where: { conversationId: { in: [...new Set(chatRounds.map((c) => c.conversationId))] }, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: from } },
        select: { conversationId: true, createdAt: true },
      });
      for (const c of chatRounds) if (msgs.some((m) => m.conversationId === c.conversationId && m.createdAt >= c.openedAt)) replied.add(chatKey(c.conversationId, c.openedAt));
    }
    const roundOutcome = new Map(rounds.map((r) => [chatKey(r.conversationId, r.openedAt), r]));

    // ---- calls ----
    const calls = await this.prisma.callRecord.findMany({
      where: { answered: true, createdAt: inRange, ...(staffIn ? { staffId: staffIn } : {}) },
      select: { id: true, staffId: true, agentOutcome: true, purpose: true },
    });
    const callRows = await this.prisma.contactOutcome.findMany({ where: { channel: { in: ['call', 'missed_call'] }, createdAt: inRange, ...(staffIn ? { staffId: staffIn } : {}) } });
    const callRowIds = new Set(callRows.map((r) => r.callRecordId));

    // ---- missed calls ----
    const missed = await this.prisma.callbackTask.findMany({
      where: { createdAt: inRange, ...(scope ? { assignedToStaffId: { in: scope } } : {}) },
      select: { assignedToStaffId: true, firstAttemptAt: true },
    });

    // ---- units, for grouping ----
    const units: Unit[] = [
      ...chatRounds.map((c): Unit => ({ staffId: c.staffId, source: c.source, kind: 'chat' })),
      ...calls.map((c): Unit => ({ staffId: c.staffId, source: 'call', kind: 'call' })),
      ...missed.map((m): Unit => ({ staffId: m.assignedToStaffId, source: 'missed_call', kind: 'missed' })),
    ];

    // ---- outcomes in the period (all channels) ----
    const all = await this.prisma.contactOutcome.findMany({ where: { createdAt: inRange, ...(staffIn ? { staffId: staffIn } : {}) } });
    const outcomeCounts: Record<string, number> = {};
    for (const o of all) outcomeCounts[o.outcome] = (outcomeCounts[o.outcome] ?? 0) + 1;
    const reasonCounts: Record<string, number> = {};
    for (const o of all) if (o.outcome === 'not_interested') for (const r of o.reasons) reasonCounts[r] = (reasonCounts[r] ?? 0) + 1;

    const repliedChats = chatRounds.filter((c) => replied.has(chatKey(c.conversationId, c.openedAt)));
    const chatsWithOutcome = repliedChats.filter((c) => roundOutcome.has(chatKey(c.conversationId, c.openedAt))).length;
    const callsWithOutcome = calls.filter((c) => c.agentOutcome !== null || callRowIds.has(c.id)).length;
    const handled = repliedChats.length + calls.length;
    const withOutcome = chatsWithOutcome + callsWithOutcome;

    // ---- untouched at the end of the day / no reply 48h ----
    const silentBefore = new Date(now.getTime() - SILENT_MS);
    const noReply48h = await this.prisma.whatsAppConversation.count({
      where: { status: 'open', lastOutboundAt: { not: null, lte: silentBefore }, lastInboundAt: { lte: silentBefore }, ...(scope ? { assignedStaffId: { in: scope } } : {}) },
    });
    const pendingCalls = scope ? await pendingOutcomeCalls(this.prisma, scope) : await pendingOutcomeCalls(this.prisma, (await this.prisma.staff.findMany({ where: { role: 'call_agent', status: 'active' }, select: { id: true } })).map((s) => s.id));

    // ---- funnel (job seekers named by the period's outcomes) ----
    const subjects = [...new Set(all.filter((o) => o.subjectType === 'job_seeker' && o.subjectId && ['registered', 'already_registered'].includes(o.outcome)).map((o) => o.subjectId!))];
    const [opened, doneRows, paid] = subjects.length
      ? await Promise.all([
          this.prisma.publicLink.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: subjects }, purpose: 'registration', lastSeenAt: { not: null } }, select: { subjectId: true } }),
          this.prisma.identityVerification.findMany({ where: { jobSeekerId: { in: subjects }, status: 'verified', nameMatches: true, isAdult: true }, select: { jobSeekerId: true } }),
          this.prisma.jobSeeker.count({ where: { id: { in: subjects }, paymentReceivedAt: { not: null } } }),
        ])
      : [[], [], 0];
    const registeredCount = all.filter((o) => o.outcome === 'registered').length;
    const funnel = {
      landed: chatRounds.length + missed.length + calls.length,
      replied: repliedChats.length + missed.filter((m) => m.firstAttemptAt).length + calls.length,
      registered: registeredCount,
      linkOpened: new Set(opened.map((l) => l.subjectId)).size,
      done: new Set(doneRows.map((d) => d.jobSeekerId)).size,
      paid,
    };

    // ---- groups ----
    const keyOf = (u: { staffId: string | null; source: string }) => (groupBy === 'agent' ? (u.staffId ?? 'nobody') : u.source);
    const groups = new Map<string, { key: string; chatsLanded: number; callsAnswered: number; missedCalls: number; outcomes: Record<string, number> }>();
    const group = (key: string) => {
      let g = groups.get(key);
      if (!g) {
        g = { key, chatsLanded: 0, callsAnswered: 0, missedCalls: 0, outcomes: {} };
        groups.set(key, g);
      }
      return g;
    };
    for (const u of units) {
      const g = group(keyOf(u));
      if (u.kind === 'chat') g.chatsLanded += 1;
      else if (u.kind === 'call') g.callsAnswered += 1;
      else g.missedCalls += 1;
    }
    for (const o of all) {
      const g = group(keyOf({ staffId: o.staffId, source: o.source ?? 'other' }));
      g.outcomes[o.outcome] = (g.outcomes[o.outcome] ?? 0) + 1;
    }
    const labels = new Map<string, string>();
    if (groupBy === 'agent') {
      const staff = await this.prisma.staff.findMany({ where: { id: { in: [...groups.keys()].filter((k) => k !== 'nobody') } }, select: { id: true, code: true, name: true } });
      for (const s of staff) labels.set(s.id, `${s.code} ${s.name}`);
      labels.set('nobody', 'Not given to anyone');
    }

    return {
      from: from.toISOString(),
      to: toDay.toISOString(),
      groupBy,
      scope: actor.role,
      totals: {
        chatsLanded: chatRounds.length,
        chatsReplied: repliedChats.length,
        callsAnswered: calls.length,
        missedCalls: missed.length,
        missedCallsCalledBack: missed.filter((m) => m.firstAttemptAt).length,
        withOutcome,
        handled,
        outcomePercent: handled === 0 ? null : Math.round((withOutcome / handled) * 100),
        untouched: Math.max(0, handled - withOutcome),
        noReply48h,
        callsWaitingForOutcome: pendingCalls.length,
      },
      outcomes: CONTACT_OUTCOMES.map((o) => ({ code: o.code, label: o.label, group: o.group, count: outcomeCounts[o.code] ?? 0 })),
      groups: [...groups.values()]
        .map((g) => ({ ...g, label: labels.get(g.key) ?? g.key }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      funnel,
      notInterestedReasons: NOT_INTERESTED_REASONS.map((r) => ({ code: r.code, label: r.label, count: reasonCounts[r.code] ?? 0 })).filter((r) => r.count > 0).sort((a, b) => b.count - a.count),
    };
  }

  /** The agent's own numbers for Home (the same report for himself, today). */
  async mine(actor: ReportActor, now: Date) {
    const r = await this.report(actor, {}, now);
    const followUps = await this.prisma.contactOutcome.findMany({
      where: { staffId: actor.id, outcome: { in: ['call_back', 'future'] }, followUpAt: { lte: new Date(now.getTime() + DAY_MS) }, subjectId: null },
      select: { id: true },
    });
    return { ...r.totals, followUpsOnRows: followUps.length };
  }
}
