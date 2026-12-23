import { Injectable, Logger, Optional } from '@nestjs/common';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { MissedCallInsight, RowDetail } from '../telephony/missed-call-insight';
import { istDayOf, lastTen } from '../telephony/missed-call-days';
import { arrivalPriority, backlogScore, Bucket, bucketOf, effectivePriority, Priority } from './backlog-score';
import { deriveReach, inCallPile, ReachEvent, ReachResult, ReachState, StaticScoreFacts } from './reach-state';
import { isHoldingAccount } from './holding-account';

const DAY_MS = 24 * 60 * 60_000;
/** Rings and messages older than this are not read (the missed-call tables are read the same way elsewhere). */
export const REACH_LOOKBACK_DAYS = 30;
const TASK_CAP = 8000;
const OPEN = ['pending', 'assigned'];

export interface OpenTask {
  id: string;
  phone: string;
  createdAt: Date;
  status: string;
  assignedToStaffId: string | null;
  firstAttemptAt: Date | null;
}

export interface PersonView {
  ten: string;
  taskIds: string[];
  openTaskIds: string[];
  state: ReachState;
  reason: ReachResult['reason'];
  rings: number;
  tries: number;
  waitingSince: Date | null;
  reopenAt: Date | null;
  reopened: boolean;
  firstRingAt: Date | null;
  lastRingAt: Date | null;
  score: number;
  bucket: Bucket;
  /** On arrival, and with the 4-office-hour lift. */
  priority: Priority;
  effectivePriority: Priority;
  kind: RowDetail['kind'];
  registered: boolean;
  trade: string | null;
  wroteOnWhatsApp: boolean;
  askedForCall: boolean;
  inCallPile: boolean;
  /** Whoever first spoke to them keeps them (the first holder who made a try, else the chat owner). */
  stickyOwnerId: string | null;
  chatOwnerId: string | null;
}

/** Sort: priority (1 first), then score (high first), then the one who has waited longest. */
export function byPriorityThenScore(a: Pick<PersonView, 'effectivePriority' | 'score' | 'firstRingAt'>, b: Pick<PersonView, 'effectivePriority' | 'score' | 'firstRingAt'>): number {
  return a.effectivePriority - b.effectivePriority || b.score - a.score || (a.firstRingAt?.getTime() ?? 0) - (b.firstRingAt?.getTime() ?? 0);
}

/**
 * The rule engine behind the switch reach_rule (owner, 22-23 Dec 2026). Reads what already happened (rings, calls, WhatsApp
 * messages) and answers per PERSON; the only thing it ever writes is closing the open missed calls of a person who was
 * reached or could not be reached (sweep). With the switch off nothing here is called by the old code paths.
 */
@Injectable()
export class ReachRuleService {
  private readonly logger = new Logger(ReachRuleService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly switches?: RuntimeSwitchService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async isOn(): Promise<boolean> {
    return this.switches ? this.switches.isOn('reach_rule') : false;
  }

  /** One view per person (last 10 digits) for the given tasks' numbers, reading the history of the last 30 days. */
  async viewPeople(seedTasks: Array<Pick<OpenTask, 'phone'>>, now: Date): Promise<Map<string, PersonView>> {
    const tens = [...new Set(seedTasks.map((t) => lastTen(t.phone)).filter((t) => t.length === 10))];
    const out = new Map<string, PersonView>();
    if (tens.length === 0) return out;
    const since = new Date(now.getTime() - REACH_LOOKBACK_DAYS * DAY_MS);
    const allValues = [...new Set(tens.flatMap((t) => mobileLookupValues(t)))];
    const tasks: OpenTask[] = (
      await this.prisma.callbackTask.findMany({
        where: { createdAt: { gte: since }, OR: [{ phone: { in: allValues } }, ...tens.map((t) => ({ phone: { endsWith: t } }))] },
        select: { id: true, phone: true, createdAt: true, status: true, assignedToStaffId: true, firstAttemptAt: true },
        orderBy: { createdAt: 'asc' },
        take: TASK_CAP,
      })
    ).filter((t) => tens.includes(lastTen(t.phone)));
    const { facts, details } = await new MissedCallInsight(this.prisma).facts(tens, since, true);
    const [requests, vacancies] = await Promise.all([
      this.prisma.callRequest.findMany({ where: { status: 'open', phone: { in: allValues } }, select: { phone: true } }),
      this.prisma.vacancy.findMany({ where: { status: 'open' }, select: { tradeSkill: true, business: { select: { locality: true } } }, take: 2000 }),
    ]);
    const askedForCall = new Set(requests.map((r) => lastTen(r.phone)));
    const vacancyTrades = new Set(vacancies.map((v) => v.tradeSkill.trim().toLowerCase()));
    const vacancyAreas = new Set(vacancies.map((v) => (v.business?.locality ?? '').trim().toLowerCase()).filter(Boolean));

    for (const ten of tens) {
      const mine = tasks.filter((t) => lastTen(t.phone) === ten);
      const f = facts.get(ten);
      const d = details.get(ten);
      const events: ReachEvent[] = mine.map((t) => ({ kind: 'ring', at: t.createdAt }));
      for (const c of f?.calls ?? []) events.push(c.outbound ? { kind: 'our_call', at: c.at, answered: c.answered } : { kind: 'live_call', at: c.at });
      for (const at of f?.staffMessages ?? []) events.push({ kind: 'staff_message', at });
      for (const at of f?.inbound ?? []) events.push({ kind: 'reply', at });
      const seekerStatus = d?.seekerStatus ?? null;
      const paid = d?.payment === 'paid_499' || d?.payment === 'paid_99';
      const fixed: StaticScoreFacts = {
        registeredWithConsent: Boolean(d?.kind === 'job_seeker' && seekerStatus && seekerStatus !== 'lead'),
        furtherAlong: Boolean(d?.kind === 'job_seeker' && seekerStatus && !['lead', 'consented'].includes(seekerStatus)),
        paidBusinessOrPartner: paid || d?.kind === 'business' || d?.kind === 'referral',
      };
      const r = deriveReach(events, now, fixed);
      const score = backlogScore({ rings: r.rings, wroteOnWhatsApp: r.wroteOnWhatsApp, ...fixed }, now);
      const perDay = new Map<string, number>();
      for (const ring of r.rings) perDay.set(istDayOf(ring), (perDay.get(istDayOf(ring)) ?? 0) + 1);
      const trade = d?.trade ?? null;
      const asked = askedForCall.has(ten);
      const matches = Boolean((trade && vacancyTrades.has(trade.trim().toLowerCase())) || (d?.area && vacancyAreas.has(d.area.trim().toLowerCase())));
      const base = arrivalPriority({
        paid,
        registered: fixed.registeredWithConsent,
        furtherAlong: fixed.furtherAlong,
        isBusiness: d?.kind === 'business',
        isReferralPartner: d?.kind === 'referral',
        maxRingsInOneDay: Math.max(0, ...perDay.values()),
        totalRings: r.rings.length,
        askedForCall: asked,
        matchesOpenVacancy: matches,
      });
      const untouched = r.state === 'open' && r.firstTouchAt === null && r.firstRingAt ? r.firstRingAt : null;
      const lastChatAt = Math.max(f?.lastInboundAt?.getTime() ?? 0, f?.lastStaffMessageAt?.getTime() ?? 0);
      const chatAlive = lastChatAt > 0 && now.getTime() - lastChatAt < DAY_MS;
      const touchedBy = mine.filter((t) => t.firstAttemptAt && t.assignedToStaffId).sort((a, b) => a.firstAttemptAt!.getTime() - b.firstAttemptAt!.getTime())[0];
      const cycleStart = r.firstRingAt;
      const cycleTasks = mine.filter((t) => cycleStart && t.createdAt.getTime() >= cycleStart.getTime());
      out.set(ten, {
        ten,
        taskIds: cycleTasks.map((t) => t.id),
        openTaskIds: mine.filter((t) => OPEN.includes(t.status)).map((t) => t.id),
        state: r.state,
        reason: r.reason,
        rings: r.rings.length,
        tries: r.tries,
        waitingSince: r.waitingSince,
        reopenAt: r.reopenAt,
        reopened: r.reopened,
        firstRingAt: r.firstRingAt,
        lastRingAt: r.lastRingAt,
        score,
        bucket: bucketOf(score),
        priority: base,
        effectivePriority: effectivePriority(base, untouched, now),
        kind: d?.kind ?? null,
        registered: fixed.registeredWithConsent,
        trade,
        wroteOnWhatsApp: r.wroteOnWhatsApp,
        askedForCall: asked,
        inCallPile: inCallPile({ chatOwnerId: f?.chatAssignedStaffId ?? null, chatAlive, ringsAfterOurMessage: r.ringsAfterOurTouch, askedForCall: asked }),
        stickyOwnerId: touchedBy?.assignedToStaffId ?? null,
        chatOwnerId: f?.chatAssignedStaffId ?? null,
      });
    }
    return out;
  }

  /**
   * The unassigned pile in hand-out order for the assigner: people reached, closed or held by a live chat are left out; the
   * rest by priority, then score, then who has waited longest. A person's several missed calls stay together (the first one
   * carries the rank, the rest follow).
   */
  async rankPile<T extends { id: string; phone: string; createdAt: Date }>(pile: T[], now: Date): Promise<{ ordered: T[]; sticky: Map<string, string> }> {
    const views = await this.viewPeople(pile, now);
    const sticky = new Map<string, string>();
    const eligible = pile.filter((t) => {
      const v = views.get(lastTen(t.phone));
      if (!v) return true; // number we cannot read: keep the old behaviour for it
      if (v.state === 'done' || v.state === 'closed') return false;
      if (v.state === 'waiting') return false;
      if (!v.inCallPile) return false;
      if (v.stickyOwnerId) sticky.set(t.id, v.stickyOwnerId);
      return true;
    });
    const ordered = [...eligible].sort((a, b) => {
      const va = views.get(lastTen(a.phone));
      const vb = views.get(lastTen(b.phone));
      if (va && vb && va !== vb) {
        const c = byPriorityThenScore(va, vb);
        if (c !== 0) return c;
      }
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
    return { ordered, sticky };
  }

  /** Closes the open missed calls of people who were reached (call or WhatsApp) or could not be reached. Switch must be on. */
  async sweep(now: Date): Promise<{ reached: number; couldNotReach: number }> {
    if (!(await this.isOn())) return { reached: 0, couldNotReach: 0 };
    const open = await this.prisma.callbackTask.findMany({
      where: { status: { in: OPEN } },
      select: { id: true, phone: true },
      take: 2000,
      orderBy: { createdAt: 'asc' },
    });
    if (open.length === 0) return { reached: 0, couldNotReach: 0 };
    const views = await this.viewPeople(open, now);
    let reached = 0;
    let couldNotReach = 0;
    const closed: Array<{ ten: string; reason: string }> = [];
    for (const v of views.values()) {
      if ((v.state !== 'done' && v.state !== 'closed') || v.openTaskIds.length === 0 || !v.reason) continue;
      const res = await this.prisma.callbackTask.updateMany({
        where: { id: { in: v.openTaskIds }, status: { in: OPEN } },
        data: { status: 'completed', completedAt: now, closedReason: v.reason },
      });
      if (res.count > 0) {
        if (v.state === 'done') reached += 1;
        else couldNotReach += 1;
        closed.push({ ten: v.ten.slice(-4), reason: v.reason });
      }
    }
    if (closed.length) {
      await this.audit?.log({
        actorId: 'system',
        action: 'missed_call.closed_by_rule',
        entityType: 'callback_task',
        entityCode: `reach-sweep-${now.toISOString()}`,
        after: { reached, couldNotReach, people: closed.slice(0, 200).map((c) => ({ last4: c.ten, reason: c.reason })) },
        reason: 'Reach rule: reached (call or WhatsApp reply) or could not be reached after the tries for their bucket',
      });
      this.logger.log(`Reach rule closed ${reached} reached, ${couldNotReach} could not reach`);
    }
    return { reached, couldNotReach };
  }

  /**
   * "Reached x of y people" per agent for a period: the people whose missed calls were handed to the agent in the range, and
   * how many of them are Done now. Read-only. Account CA-00005 is never counted. The 30-minute first-try gate stays as it is.
   */
  async reachedOfPeople(agents: Array<{ id: string; code?: string | null }>, range: { start: Date; end: Date }, now: Date): Promise<Map<string, { reached: number; total: number }>> {
    const out = new Map<string, { reached: number; total: number }>();
    const ids = agents.filter((a) => !isHoldingAccount(a)).map((a) => a.id);
    for (const id of ids) out.set(id, { reached: 0, total: 0 });
    if (ids.length === 0) return out;
    const tasks = await this.prisma.callbackTask.findMany({
      where: { assignedToStaffId: { in: ids }, assignedAt: { gte: range.start, lt: range.end } },
      select: { id: true, phone: true, createdAt: true, assignedToStaffId: true },
      take: TASK_CAP,
    });
    if (tasks.length === 0) return out;
    const views = await this.viewPeople(tasks, now);
    const seen = new Set<string>();
    for (const t of tasks) {
      const ten = lastTen(t.phone);
      const key = `${t.assignedToStaffId}|${ten}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = out.get(t.assignedToStaffId!)!;
      row.total += 1;
      if (views.get(ten)?.state === 'done') row.reached += 1;
    }
    return out;
  }
}
