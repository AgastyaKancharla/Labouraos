import { Injectable, Logger, Optional } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { teamLeadOf } from '../../common/rbac/own-team';
import { PricingService } from '../pricing/pricing.service';
import { NotificationService, NotificationDraft } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { InboundCallRouter, tenDigits } from './inbound-call-router.service';
import { activeCallAgents, clockMinutes, istDayStartUtc, istMinute, nextInTurn, onShiftCallAgents, openItemCounts, shiftOf } from './call-agent-load';
import { LiveEventsService } from '../../common/live/live-events.service';

/** Team Lead bell when a missed call waits longer than this for its first call back (21 Nov fixes). */
export const MISSED_CALL_TL_BELL_MINUTES = 15;
/** Then the Manager. */
export const MISSED_CALL_MANAGER_BELL_MINUTES = 60;
/** Off (owner, 18 Dec 2026): the Manager no longer gets a missed-call bell; only the Team Lead does. */
export const MISSED_CALL_MANAGER_BELL = false as boolean;
/** The target: the first call back within this many minutes of the missed call. */
export const MISSED_CALL_TARGET_MINUTES = 30;
const BATCH = 200;

export interface AssignResult {
  assigned: number;
  waiting: number;
  bells: number;
}

/**
 * Hands out missed calls (21 Nov fixes, Master Guide rev 202, "Missed calls
 * and unknown callers"). Runs every few minutes (call-work sweep). There is no
 * calling window (owner decision, 5 Dec 2026): missed calls are given out
 * whenever a call agent is on shift, so every missed call that came in while
 * nobody was free — or at night — is given out when the first shift starts.
 *
 * Who gets it, oldest missed call first:
 * 1. the agent already holding an open missed call from the same number (one
 *    agent per caller: repeat calls are grouped);
 * 2. the person's own agent (assigned or registering agent, the business's
 *    account agent), if on shift;
 * 3. the call agent on shift with the fewest open items (ties: the one given
 *    work longest ago).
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
  ) {}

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
    const assigned = await this.assignWaiting(now);
    const window = await this.workingDay(now);
    if (!window.open) return { assigned, waiting: 0, bells: 0 };
    const { waiting, bells } = await this.ringBells(now, window.startsAt);
    return { assigned, waiting, bells };
  }

  /** Gives every unassigned missed call to an agent on shift. Returns how many were given out. */
  async assignWaiting(now: Date): Promise<number> {
    const unassigned = await this.prisma.callbackTask.findMany({
      where: { status: 'pending', assignedToStaffId: null },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    if (unassigned.length === 0) return 0;
    // Owner, 17 Dec 2026: handed out at once, in turn, among the call agents logged in now (not only inside their shift
    // hours). With nobody logged in, still given in turn to an active call agent, so it waits on a list, never unowned.
    const loggedIn = await onShiftCallAgents(this.prisma, now);
    const onShift = loggedIn.length > 0 ? loggedIn : await activeCallAgents(this.prisma, now);
    if (onShift.length === 0) return 0;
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
      if (!pick && caller?.ownerStaffId && onShift.includes(caller.ownerStaffId)) {
        pick = { staffId: caller.ownerStaffId, reason: 'own_agent' };
      }
      if (!pick) {
        const staffId = nextInTurn(onShift, lastGiven);
        if (staffId) pick = { staffId, reason: loggedIn.length > 0 ? 'in_turn' : 'in_turn_nobody_logged_in' };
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
        reason: 'Missed calls handed out by the software (same caller, own agent logged in, else in turn)',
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
      where: { status: { in: ['pending', 'assigned'] }, firstAttemptAt: null },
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
    for (const task of open) {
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
