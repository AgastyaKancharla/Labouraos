import { withoutPendingOutcome } from '../contact-outcome/pending-outcome';
import { notBannedCaller } from '../../common/banned/banned-callers';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { teamLeadOf } from '../../common/rbac/own-team';
import { PricingService } from '../pricing/pricing.service';
import { NotificationService, NotificationDraft } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { InboundCallRouter, tenDigits } from './inbound-call-router.service';
import { AUTO_MISSED_CALL_REASONS, callAgentsAtWorkToday, clockMinutes, istDayStartUtc, istMinute, nextInTurn, openItemCounts, shiftOf, workingCallAgents } from './call-agent-load';
import { MORNING_SHARE_WAIT_MINUTES, morningShare } from '../whatsapp-inbox/lead-assignment';
import { takesChats, takesInboundCalls } from '../staff/work-queue';
import { shiftFor, shiftStartOn } from '../attendance/staff-shift';
import { LiveEventsService } from '../../common/live/live-events.service';
import { ReachRuleService } from '../missed-call-rule/reach-rule.service';
import { isHoldingAccount } from '../missed-call-rule/holding-account';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { MISSED_CALLS_A_DAY_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { countGivenFromPile, lastShiftEnd } from './daily-share';
import type { ShiftPolicy } from '../attendance/staff-shift';

/** Team Lead bell when a missed call waits longer than this for its first call back (21 Nov fixes). */
export const MISSED_CALL_TL_BELL_MINUTES = 15;
/** Then the Manager. */
export const MISSED_CALL_MANAGER_BELL_MINUTES = 60;
/** Off (owner, 18 Dec 2026): the Manager no longer gets a missed-call bell; only the Team Lead does. */
export const MISSED_CALL_MANAGER_BELL = false as boolean;
/** The target: the first call back within this many minutes of the missed call. */
export const MISSED_CALL_TARGET_MINUTES = 30;
const BATCH = 200;
/** The daily share reads the whole pile, newest callers first; far above any real pile. */
const PILE_MAX = 5000;
export { AUTO_MISSED_CALL_REASONS };

export interface AssignResult {
  assigned: number;
  waiting: number;
  bells: number;
}

/**
 * Hands out missed calls (21 Nov fixes, Master Guide rev 202, "Missed calls
 * and unknown callers"). Runs every few minutes (call-work sweep).
 *
 * After hours (owner, 20 Dec 2026, the same rules as WhatsApp chats): a missed
 * call goes only to a call agent who is working now — day open, not in Start
 * of day, and his shift not over (logged in early counts). With nobody working
 * it is HELD in the pile (unassigned), never given to someone who forgot to log
 * out or to an absent agent. A missed call the software gave out that is still
 * not called back when its holder's shift ends goes back to the pile.
 * In the morning, until the company shift start + 45 minutes, each agent takes
 * at most his share of the pile (pile ÷ call agents not on leave); after that the
 * rest goes in turn to whoever is working.
 *
 * The daily share (owner, 30 Dec 2026: "if you are assigning 70 calls, they will not take live calls"; switch
 * missed_calls_a_day, 30 by default): each agent gets at most that many PEOPLE a day from the pile, whoever rang last
 * first; a call missed since the shift started is given at once and does not count. At the end of the shift everyone not
 * called back goes back to the pile, also those given or taken by hand (never the owner's own account's list). With the
 * switch off everything below works as before.
 *
 * Who gets it, oldest missed call first:
 * 1. the agent already holding an open missed call from the same number (one
 *    agent per caller: repeat calls are grouped);
 * 2. the person's own agent (assigned or registering agent, the business's
 *    account agent), if working;
 * 3. the next working call agent in turn (in the morning: one who has not had
 *    his share yet).
 * Unknown numbers are handed out the same way and stay on the agent's list as
 * a "New caller — register" row until handled.
 *
 * Bells: the holder's Team Lead (every Team Lead when nobody holds it) after
 * 15 minutes without a first call back; their Manager after an hour. Bells ring
 * only during the call centre's working day (the earliest call agent's shift
 * start to the latest one's end, own shifts or the company shift); the clock
 * starts at the missed call, or at the start of that day for a call that came
 * in before it.
 */
@Injectable()
export class MissedCallAssigner {
  private readonly logger = new Logger(MissedCallAssigner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly router: InboundCallRouter,
    private readonly notifications: NotificationService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly live?: LiveEventsService,
    // 23 Dec 2026: the reach rule (switch reach_rule); optional only for specs built by hand.
    @Optional() private readonly reach?: ReachRuleService,
    // 30 Dec 2026: the daily share per agent; optional only for specs built by hand (none = the old way).
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /** People from the pile each agent may be given a day; null = the switch is off. */
  private async dailyCap(): Promise<number | null> {
    const cap = Number(await this.switches?.value(MISSED_CALLS_A_DAY_SWITCH));
    return Number.isInteger(cap) && cap > 0 ? cap : null;
  }

  /**
   * The call centre's working day today: from the earliest shift start to the
   * latest shift end among active call agents (their own shift, else the
   * company shift in Settings). Not a calling window — calls may be placed at
   * any time — only when there is someone on shift to take a missed call.
   */
  private async workingDay(now: Date): Promise<{ open: boolean; startsAt: Date }> {
    const policy = await this.pricing.current();
    const agents = await this.prisma.staff.findMany({
      where: { role: 'call_agent', status: 'active' },
      select: { shiftStart: true, shiftEnd: true },
    });
    const shifts = (agents.length > 0 ? agents : [null]).map((a) => shiftOf(policy, a));
    let start = 24 * 60;
    let end = 0;
    for (const shift of shifts) {
      const s = clockMinutes(shift.start);
      const e = clockMinutes(shift.end);
      if (s === null || e === null || e <= s) continue;
      start = Math.min(start, s);
      end = Math.max(end, e);
    }
    if (start >= end) return { open: false, startsAt: now };
    const minute = istMinute(now);
    return { open: minute >= start && minute < end, startsAt: new Date(istDayStartUtc(now).getTime() + start * 60_000) };
  }

  async sweep(now: Date = new Date()): Promise<AssignResult> {
    // Handed out whenever a call agent is on shift (assignWaiting only picks agents inside
    // their own shift), at any time of day: no calling window (owner, 5 Dec 2026).
    await this.returnFromOffShift(now);
    const assigned = await this.assignWaiting(now);
    const window = await this.workingDay(now);
    if (!window.open) return { assigned, waiting: 0, bells: 0 };
    const { waiting, bells } = await this.ringBells(now, window.startsAt);
    await this.ringEmptyQueueBell(now);
    return { assigned, waiting, bells };
  }

  /**
   * A missed call the software gave out, not yet called back, whose holder is no longer working (shift over, logged out,
   * or on leave) goes back to the pile, so nothing waits with someone who has gone home (owner, 20 Dec 2026).
   */
  async returnFromOffShift(now: Date): Promise<number> {
    const policy = await this.pricing.current();
    const byHand = (await this.dailyCap()) === null ? 0 : await this.returnGivenByHand(now, policy);
    const held = await this.prisma.callbackTask.findMany({
      where: { status: 'assigned', firstAttemptAt: null, assignedToStaffId: { not: null }, assignmentReason: { in: AUTO_MISSED_CALL_REASONS } },
      select: { id: true, assignedToStaffId: true },
      take: 500,
    });
    if (held.length === 0) return byHand;
    const holders = [...new Set(held.map((h) => h.assignedToStaffId!))];
    const working = new Set(await workingCallAgents(this.prisma, now, policy, { among: holders }));
    const back = held.filter((h) => !working.has(h.assignedToStaffId!));
    return byHand + (await this.putBack(back, now, { assignmentReason: { in: AUTO_MISSED_CALL_REASONS } }));
  }

  /**
   * The daily share: what a person assigned, or an agent took, and nobody called back by the end of the holder's shift.
   * Only what was given before that shift ended (one given in the evening or early morning waits for its holder), only
   * working accounts: the owner's own account and accounts that are switched off keep their lists.
   */
  private async returnGivenByHand(now: Date, policy: ShiftPolicy): Promise<number> {
    const agents = await this.prisma.staff.findMany({ where: { role: 'call_agent', status: 'active', isOwnerAccount: false }, select: { id: true, shiftStart: true, shiftEnd: true } });
    const working = new Set(await workingCallAgents(this.prisma, now, policy, { among: agents.map((a) => a.id), anyQueue: true }));
    let moved = 0;
    for (const agent of agents) {
      if (working.has(agent.id)) continue;
      const where = { OR: [{ assignmentReason: null }, { assignmentReason: { notIn: AUTO_MISSED_CALL_REASONS } }], assignedAt: { lt: lastShiftEnd(now, shiftFor(agent, policy)) } };
      const held = await this.prisma.callbackTask.findMany({ where: { status: 'assigned', firstAttemptAt: null, assignedToStaffId: agent.id, ...where }, select: { id: true, assignedToStaffId: true }, take: PILE_MAX });
      moved += await this.putBack(held, now, where);
    }
    return moved;
  }

  private async putBack(back: Array<{ id: string; assignedToStaffId: string | null }>, now: Date, still: Prisma.CallbackTaskWhereInput): Promise<number> {
    if (back.length === 0) return 0;
    const moved = await this.prisma.callbackTask.updateMany({
      where: { id: { in: back.map((b) => b.id) }, status: 'assigned', firstAttemptAt: null, ...still },
      data: { assignedToStaffId: null, status: 'pending', assignedAt: null, assignmentReason: null },
    });
    if (moved.count) {
      for (const staffId of new Set(back.map((b) => b.assignedToStaffId!))) this.live?.publish(staffId, 'work_assigned', { kind: 'missed_call' });
      await this.audit?.log({
        actorId: 'system',
        action: 'missed_call.back_to_waiting',
        entityType: 'callback_task',
        entityCode: `sweep-${now.toISOString()}`,
        after: { count: moved.count, items: back.map((b) => ({ callbackTaskId: b.id, from: b.assignedToStaffId })) },
        reason: 'Not called back by the end of the holder\'s shift: back to the pile for the next agent working (owner, 20 Dec 2026)',
      });
    }
    return moved.count;
  }

  /** Gives every unassigned missed call to a call agent working now; with nobody working they wait. Returns how many were given out. */
  async assignWaiting(now: Date): Promise<number> {
    const cap = await this.dailyCap();
    if (cap !== null) return this.assignDailyShare(now, cap);
    let unassigned = await this.prisma.callbackTask.findMany({
      // 23 Dec 2026: a banned person's missed call is never handed out (and never fills the batch).
      where: { status: 'pending', assignedToStaffId: null, ...(await notBannedCaller(this.prisma)) },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    if (unassigned.length === 0) return 0;
    // Switch reach_rule (default off = exactly the order above): the pile goes out by priority then score, people reached,
    // closed or held by a live chat are skipped, and whoever first spoke to a person keeps them.
    const reachOn = Boolean(this.reach && (await this.reach.isOn()));
    let sticky = new Map<string, string>();
    if (reachOn && this.reach) {
      const ranked = await this.reach.rankPile(unassigned, now);
      unassigned = ranked.ordered;
      sticky = ranked.sticky;
      if (unassigned.length === 0) return 0;
    }
    // Owner, 20 Dec 2026 (replaces 17 Dec "with nobody logged in, still in turn to an active call agent"): only agents
    // working now; nobody working → the missed calls wait in the pile for the morning.
    const policy = await this.pricing.current();
    // Owner, 21 Dec 2026: an agent who has not picked the outcome of his last answered call is not handed another.
    const onShift = await this.agentsToGive(now, policy, reachOn);
    if (onShift.length === 0) return 0;
    // The morning share-out: until the company shift start + 45 minutes, each agent takes at most his share.
    const morning = now.getTime() < shiftStartOn(now, shiftFor(null, policy)).getTime() + MORNING_SHARE_WAIT_MINUTES * 60_000;
    const morningGiven = new Map<string, number>();
    let quota = Infinity;
    if (morning) {
      const [waiting, given, dayAgents] = await Promise.all([
        this.prisma.callbackTask.count({ where: { status: 'pending', assignedToStaffId: null } }),
        this.prisma.callbackTask.groupBy({ by: ['assignedToStaffId'], where: { assignmentReason: 'morning_share', assignedAt: { gte: istDayStartUtc(now) } }, _count: { _all: true } }),
        callAgentsAtWorkToday(this.prisma, now),
      ]);
      for (const g of given) if (g.assignedToStaffId) morningGiven.set(g.assignedToStaffId, g._count._all);
      quota = morningShare(waiting, given.reduce((t, g) => t + g._count._all, 0), Math.max(dayAgents, onShift.length));
    }
    const counts = await openItemCounts(this.prisma, onShift, now);
    const last = await this.prisma.callbackTask.groupBy({
      by: ['assignedToStaffId'],
      where: { assignedToStaffId: { in: onShift }, assignedAt: { not: null } },
      _max: { assignedAt: true },
    });
    const lastGiven = new Map(last.map((l) => [l.assignedToStaffId!, l._max.assignedAt]));
    let given = 0;
    const handed: Array<{ callbackTaskId: string; to: string; reason: string }> = [];
    for (const task of unassigned) {
      const caller = await this.router.identify(task.phone);
      // 23 Dec 2026: a banned person's missed call is handed to no agent.
      if (caller?.banned) continue;
      let pick: { staffId: string; reason: string } | null = null;
      const digits = tenDigits(task.phone);
      if (digits.length === 10) {
        const sibling = await this.prisma.callbackTask.findFirst({
          where: { id: { not: task.id }, status: 'assigned', assignedToStaffId: { in: onShift }, phone: { endsWith: digits } },
          orderBy: { createdAt: 'asc' },
          select: { assignedToStaffId: true },
        });
        if (sibling?.assignedToStaffId) pick = { staffId: sibling.assignedToStaffId, reason: 'same_caller' };
      }
      const keeper = sticky.get(task.id);
      if (!pick && keeper && onShift.includes(keeper)) pick = { staffId: keeper, reason: 'same_caller' };
      if (!pick && caller?.ownerStaffId && onShift.includes(caller.ownerStaffId)) {
        pick = { staffId: caller.ownerStaffId, reason: 'own_agent' };
      }
      if (!pick) {
        const free = morning ? onShift.filter((id) => (morningGiven.get(id) ?? 0) < quota) : onShift;
        const staffId = nextInTurn(free, lastGiven);
        if (staffId) pick = { staffId, reason: morning ? 'morning_share' : 'in_turn' };
      }
      if (!pick) continue;
      // One millisecond apart within a batch, so the turn order holds (A, B, C, A, B), here and at the next hand-out (review).
      const givenAt = new Date(now.getTime() + given);
      const moved = await this.prisma.callbackTask.updateMany({
        where: { id: task.id, status: 'pending', assignedToStaffId: null },
        data: {
          assignedToStaffId: pick.staffId,
          status: 'assigned',
          assignedAt: givenAt,
          assignmentReason: pick.reason,
          jobSeekerId: caller?.type === 'job_seeker' && !task.jobSeekerId ? caller.id : undefined,
          callerName: caller?.type === 'job_seeker' && !task.jobSeekerId ? caller.name : undefined,
        },
      });
      if (moved.count !== 1) continue;
      given += 1;
      handed.push({ callbackTaskId: task.id, to: pick.staffId, reason: pick.reason });
      // The agent's screen updates by itself (owner, 17 Dec 2026: "someone called and it should be updated here").
      this.live?.publish(pick.staffId, 'work_assigned', { kind: 'missed_call' });
      counts.set(pick.staffId, (counts.get(pick.staffId) ?? 0) + 1);
      if (pick.reason === 'morning_share') morningGiven.set(pick.staffId, (morningGiven.get(pick.staffId) ?? 0) + 1);
      lastGiven.set(pick.staffId, givenAt);
    }
    if (given) {
      this.logger.log(`Missed calls handed out: ${given}`);
      // One audit row per sweep (actor: the system), with who got which missed call and why.
      await this.audit?.log({
        actorId: 'system',
        action: 'missed_call.handed_out',
        entityType: 'callback_task',
        entityCode: `sweep-${now.toISOString()}`,
        after: { count: given, items: handed.slice(0, 200) },
        reason: 'Missed calls handed out by the software (same caller, own agent working, else in turn; in the morning each up to his share)',
      });
    }
    return given;
  }

  /** Call agents who may be handed a missed call now. */
  private async agentsToGive(now: Date, policy: ShiftPolicy, reachOn: boolean): Promise<string[]> {
    // Owner, 21 Dec 2026: an agent who has not picked the outcome of his last answered call is not handed another.
    const onShift = await withoutPendingOutcome(this.prisma, await workingCallAgents(this.prisma, now, policy, { ready: true }));
    // CA-00005 holds all the chats; it gets no missed-call hand-out while the reach rule is on.
    if (!reachOn || onShift.length === 0) return onShift;
    const holding = await this.prisma.staff.findMany({ where: { id: { in: onShift } }, select: { id: true, code: true } });
    const skip = new Set(holding.filter((h) => isHoldingAccount(h)).map((h) => h.id));
    return onShift.filter((id) => !skip.has(id));
  }

  /**
   * The daily share (owner, 30 Dec 2026). Two kinds of people wait in the pile:
   * - rang since today's shift started: given at once, in turn, without a limit (the call back of a call missed today);
   * - rang before it (evening, night, earlier days): at most `cap` people per agent a day, the latest caller first. In the
   *   first 45 minutes nobody gets more than his equal share, so whoever logs in first does not take it all.
   * One person is one, however often they rang, and all their missed calls go to the same agent.
   */
  private async assignDailyShare(now: Date, cap: number): Promise<number> {
    const policy = await this.pricing.current();
    const reachOn = Boolean(this.reach && (await this.reach.isOn()));
    const onShift = await this.agentsToGive(now, policy, reachOn);
    if (onShift.length === 0) return 0;
    let pile = await this.prisma.callbackTask.findMany({
      where: { status: 'pending', assignedToStaffId: null, ...(await notBannedCaller(this.prisma)) },
      orderBy: { createdAt: 'desc' },
      take: PILE_MAX,
    });
    if (pile.length === 0) return 0;
    let sticky = new Map<string, string>();
    if (reachOn && this.reach) {
      const ranked = await this.reach.rankPile(pile, now);
      pile = ranked.ordered;
      sticky = ranked.sticky;
    }
    const startedAt = shiftStartOn(now, shiftFor(null, policy));
    const people = new Map<string, typeof pile>();
    for (const task of pile) {
      const key = personKey(task);
      people.set(key, [...(people.get(key) ?? []), task]);
    }
    const all = [...people.entries()].map(([key, tasks]) => ({
      key,
      tasks: [...tasks].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      today: tasks.some((t) => t.createdAt >= startedAt),
    }));
    // Today's first, whoever has waited longest first (the reach rule keeps its own order); then the pile in its own order.
    const today = all.filter((p) => p.today);
    if (!reachOn) today.sort((a, b) => a.tasks[0].createdAt.getTime() - b.tasks[0].createdAt.getTime());
    const older = all.filter((p) => !p.today);

    const [held, givenToday, last, dayAgents] = await Promise.all([
      this.prisma.callbackTask.findMany({ where: { status: 'assigned', assignedToStaffId: { in: onShift } }, select: { id: true, phone: true, assignedToStaffId: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.callbackTask.findMany({ where: { assignedToStaffId: { not: null }, assignedAt: { gte: istDayStartUtc(now) } }, select: { id: true, phone: true, createdAt: true, assignedAt: true, assignedToStaffId: true } }),
      this.prisma.callbackTask.groupBy({ by: ['assignedToStaffId'], where: { assignedToStaffId: { in: onShift }, assignedAt: { not: null } }, _max: { assignedAt: true } }),
      callAgentsAtWorkToday(this.prisma, now),
    ]);
    const holderOf = new Map<string, string>();
    for (const t of held) if (!holderOf.has(personKey(t))) holderOf.set(personKey(t), t.assignedToStaffId!);
    const fromPile = countGivenFromPile(givenToday.map((t) => ({ key: personKey(t), staffId: t.assignedToStaffId!, createdAt: t.createdAt, assignedAt: t.assignedAt! })), startedAt);
    let limit = cap;
    if (now.getTime() < startedAt.getTime() + MORNING_SHARE_WAIT_MINUTES * 60_000) {
      const alreadyGiven = [...fromPile.values()].reduce((sum, n) => sum + n, 0);
      limit = Math.min(cap, morningShare(older.length, alreadyGiven, Math.max(dayAgents, onShift.length)));
    }
    const hasRoom = (id: string) => (fromPile.get(id) ?? 0) < limit;
    const lastGiven = new Map(last.map((l) => [l.assignedToStaffId!, l._max.assignedAt]));

    let given = 0;
    const handed: Array<{ callbackTaskId: string; to: string; reason: string }> = [];
    for (const person of [...today, ...older]) {
      const holder = holderOf.get(person.key);
      const free = person.today ? onShift : onShift.filter(hasRoom);
      if (!holder && free.length === 0) continue;
      const caller = await this.router.identify(person.tasks[0].phone);
      if (caller?.banned) continue;
      const keeper = person.tasks.map((t) => sticky.get(t.id)).find((id) => id && free.includes(id));
      let pick: { staffId: string; reason: string } | null = null;
      if (holder) pick = { staffId: holder, reason: 'same_caller' };
      else if (keeper) pick = { staffId: keeper, reason: 'same_caller' };
      else if (caller?.ownerStaffId && free.includes(caller.ownerStaffId)) pick = { staffId: caller.ownerStaffId, reason: 'own_agent' };
      else {
        const staffId = nextInTurn(free, lastGiven);
        if (staffId) pick = { staffId, reason: person.today ? 'in_turn' : 'morning_share' };
      }
      if (!pick) continue;
      let took = 0;
      for (const task of person.tasks) {
        const reason = took === 0 ? pick.reason : 'same_caller';
        // One millisecond apart, so the turn order holds here and at the next hand-out.
        const givenAt = new Date(now.getTime() + given);
        const moved = await this.prisma.callbackTask.updateMany({
          where: { id: task.id, status: 'pending', assignedToStaffId: null },
          data: {
            assignedToStaffId: pick.staffId,
            status: 'assigned',
            assignedAt: givenAt,
            assignmentReason: reason,
            jobSeekerId: caller?.type === 'job_seeker' && !task.jobSeekerId ? caller.id : undefined,
            callerName: caller?.type === 'job_seeker' && !task.jobSeekerId ? caller.name : undefined,
          },
        });
        if (moved.count !== 1) continue;
        took += 1;
        given += 1;
        handed.push({ callbackTaskId: task.id, to: pick.staffId, reason });
        lastGiven.set(pick.staffId, givenAt);
      }
      if (took === 0) continue;
      if (!person.today && !holder) fromPile.set(pick.staffId, (fromPile.get(pick.staffId) ?? 0) + 1);
      this.live?.publish(pick.staffId, 'work_assigned', { kind: 'missed_call' });
    }
    if (given) {
      this.logger.log(`Missed calls handed out: ${given}`);
      await this.audit?.log({
        actorId: 'system',
        action: 'missed_call.handed_out',
        entityType: 'callback_task',
        entityCode: `sweep-${now.toISOString()}`,
        after: { count: given, items: handed },
        reason: `Missed calls handed out by the software (today's at once; from the pile at most ${cap} people an agent a day, latest callers first)`,
      });
    }
    return given;
  }

  /**
   * Bells for missed calls with no first call back yet: the holder's Team
   * Lead after 15 minutes, their Manager after an hour — one bell per person
   * with the count of callers waiting; it clears by itself when none is left.
   */
  async ringBells(now: Date, dayStartsAt: Date): Promise<{ waiting: number; bells: number }> {
    const open = await this.prisma.callbackTask.findMany({
      where: { status: { in: ['pending', 'assigned'] }, firstAttemptAt: null, ...(await notBannedCaller(this.prisma)) },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { id: true, phone: true, createdAt: true, assignedToStaffId: true, callerName: true },
    });
    const drafts: NotificationDraft[] = [];
    const perRecipient = new Map<string, { role: string; callers: number; unheld: number; oldest: number }>();
    const leadsCache = new Map<string, { teamLeadId: string | null; managerId: string | null }>();
    let allLeads: string[] | null = null;
    let allManagers: string[] | null = null;
    let waiting = 0;
    // One bell per caller and holder: repeat calls from one number are one item (21 Nov fixes).
    const groups = new Map<string, { task: (typeof open)[number]; count: number }>();
    // With the daily share, people from before today's shift who are in the pile are meant to wait for their turn.
    const pileWaits = (await this.dailyCap()) !== null;
    for (const task of open) {
      if (pileWaits && !task.assignedToStaffId && task.createdAt < dayStartsAt) continue;
      const key = `${tenDigits(task.phone) || task.id}|${task.assignedToStaffId ?? ''}`;
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { task, count: 1 });
    }
    for (const { task } of groups.values()) {
      const since = task.createdAt.getTime() > dayStartsAt.getTime() ? task.createdAt : dayStartsAt;
      const minutes = Math.floor((now.getTime() - since.getTime()) / 60_000);
      if (minutes < MISSED_CALL_TL_BELL_MINUTES) continue;
      waiting += 1;
      const line = task.assignedToStaffId ? await this.lineOf(task.assignedToStaffId, leadsCache) : null;
      let leads: string[];
      if (line?.teamLeadId) leads = [line.teamLeadId];
      else {
        allLeads ??= (await this.prisma.staff.findMany({ where: { role: 'team_lead', status: 'active' }, select: { id: true } })).map((s) => s.id);
        leads = allLeads;
      }
      const recipients: Array<{ id: string; role: string }> = leads.map((id) => ({ id, role: 'team_lead' }));
      // Owner, 18 Dec 2026: "no need for Manager, just Team Leader" — missed calls ring only the Team Lead's bell.
      if (MISSED_CALL_MANAGER_BELL && minutes >= MISSED_CALL_MANAGER_BELL_MINUTES) {
        if (line?.managerId) recipients.push({ id: line.managerId, role: 'manager' });
        else if (!line?.teamLeadId) {
          allManagers ??= (await this.prisma.staff.findMany({ where: { role: 'manager', status: 'active' }, select: { id: true } })).map((s) => s.id);
          recipients.push(...allManagers.map((id) => ({ id, role: 'manager' })));
        }
      }
      for (const r of recipients) {
        const sum = perRecipient.get(r.id) ?? { role: r.role, callers: 0, unheld: 0, oldest: 0 };
        sum.callers += 1;
        if (!task.assignedToStaffId) sum.unheld += 1;
        sum.oldest = Math.max(sum.oldest, minutes);
        perRecipient.set(r.id, sum);
      }
    }
    // One bell per person per sweep, with the count (21 Nov fixes): never one per caller.
    for (const [recipientStaffId, sum] of perRecipient) {
      drafts.push({
        recipientStaffId,
        kind: 'missed_call_waiting',
        title: `${sum.callers} missed call${sum.callers === 1 ? '' : 's'} waiting for a call back (oldest ${sum.oldest} min)`,
        body: sum.unheld ? `${sum.unheld} held by nobody yet: give them to an agent.` : 'Not called back yet by the agents who hold them.',
        link: notificationLink(sum.role, 'missed_call_waiting'),
        subjectType: 'missed_calls',
        subjectId: recipientStaffId,
      });
    }
    const { opened } = await this.notifications.reconcileKind('missed_call_waiting', drafts, () => ({ reason: 'Called back or closed' }), now);
    return { waiting, bells: opened };
  }

  /**
   * Work queues (owner, 21 Dec 2026): when nobody is working in the Calls queue (or the Chats queue) while someone is
   * working in another, its work WAITS, and every Team Lead gets one small bell "Nobody is in the Calls queue" (and one
   * for Chats). It clears by itself when someone is back. Only inside the call centre's working day (the caller checks).
   */
  async ringEmptyQueueBell(now: Date): Promise<{ calls: boolean; chats: boolean }> {
    const policy = await this.pricing.current();
    const working = await workingCallAgents(this.prisma, now, policy, { anyQueue: true });
    const empty = { calls: false, chats: false };
    if (working.length > 0) {
      const rows = await this.prisma.staff.findMany({ where: { id: { in: working } }, select: { workQueue: true } });
      empty.calls = !rows.some((r) => takesInboundCalls(r.workQueue));
      empty.chats = !rows.some((r) => takesChats(r.workQueue));
    }
    const leads = empty.calls || empty.chats ? await this.prisma.staff.findMany({ where: { role: 'team_lead', status: 'active' }, select: { id: true } }) : [];
    const drafts: NotificationDraft[] = [];
    for (const lead of leads) {
      for (const which of ['calls', 'chats'] as const) {
        if (!empty[which]) continue;
        drafts.push({
          recipientStaffId: lead.id,
          kind: 'work_queue_empty',
          title: `Nobody is in the ${which === 'calls' ? 'Calls' : 'Chats'} queue now`,
          body: which === 'calls' ? 'Live and missed calls wait until someone in the Calls queue is back.' : 'New WhatsApp chats wait until someone in the Chats queue is back.',
          link: notificationLink('team_lead', 'work_queue_empty'),
          subjectType: 'work_queue',
          subjectId: `${which}:${lead.id}`,
        });
      }
    }
    await this.notifications.reconcileKind('work_queue_empty', drafts, () => ({ reason: 'Someone is back in the queue' }), now);
    return empty;
  }

  private async lineOf(staffId: string, cache: Map<string, { teamLeadId: string | null; managerId: string | null }>) {
    const hit = cache.get(staffId);
    if (hit) return hit;
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { role: true, teamLeadId: true, reportsToId: true, reportsTo: { select: { role: true } } },
    });
    const teamLeadId = staff ? teamLeadOf(staff) : null;
    let managerId: string | null = null;
    if (teamLeadId) {
      const lead = await this.prisma.staff.findUnique({ where: { id: teamLeadId }, select: { reportsToId: true, reportsTo: { select: { role: true } } } });
      if (lead?.reportsTo?.role === 'manager') managerId = lead.reportsToId;
    }
    const line = { teamLeadId, managerId };
    cache.set(staffId, line);
    return line;
  }
}

/** One person: the last 10 digits of the number (a hidden or odd number stands alone). */
function personKey(task: { id: string; phone: string }): string {
  const digits = tenDigits(task.phone);
  return digits.length === 10 ? digits : task.id;
}
