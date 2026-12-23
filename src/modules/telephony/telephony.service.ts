import { ContactOutcomeService } from '../contact-outcome/contact-outcome.service';
import { notBannedCaller } from '../../common/banned/banned-callers';
import { OutcomeInput } from '../contact-outcome/contact-outcomes';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  InboundCallEvent,
  InboundCallResult,
  OutboundCallResult,
  TELEPHONY_PROVIDER,
  TelephonyCapacity,
  TelephonyProvider,
} from './telephony.interface';
import { OwnTeam } from '../../common/rbac/own-team';
import { queryText } from '../../common/http/plain-query';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { validateWebhookHmac } from '../../common/webhook/webhook-signature';
import { AttendanceService } from '../attendance/attendance.service';
import { InboundCallRouter, tenDigits } from './inbound-call-router.service';
import { phoneMatchWhere } from './phone-match';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { onShiftCallAgents, openItemCounts } from './call-agent-load';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { MissedCallAssigner } from './missed-call-assigner.service';
import { ReachRuleService, byPriorityThenScore } from '../missed-call-rule/reach-rule.service';
import { MissedCallInsight, buildStrip, triesSince } from './missed-call-insight';
import { lastTen, missedDayWindows } from './missed-call-days';
import { MissedCallMessageService } from '../message/missed-call-message.service';
import { shownNumber } from '../../common/phone/shown-number';

/** Only who a callback is with: never the whole staff row (password hash, TOTP secret, invite token hash). */
const CALLBACK_STAFF_SELECT = { id: true, code: true, name: true } as const;
/** Who a missed call can be given to. */
const CALLBACK_AGENT_ROLES = ['call_agent', 'field_agent'];
/** The job seeker fields a callback row shows (the phone is masked for everyone but the CEO). */
const CALLBACK_SEEKER_SELECT = { id: true, code: true, name: true, phone: true, status: true } as const;

@Injectable()
export class TelephonyService {
  constructor(
    @Inject(TELEPHONY_PROVIDER)
    private readonly provider: TelephonyProvider,
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    // Always provided by TelephonyModule; optional only for specs that build the service by hand.
    @Optional() private readonly router?: InboundCallRouter,
    @Optional() private readonly scope?: ReportingScopeService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly pricing?: PricingService,
    // 16 Dec 2026: the WhatsApp message to a caller whose call was missed. Provided by TelephonyModule (MessageModule); optional only for specs built by hand.
    @Optional() private readonly missedCallMessage?: MissedCallMessageService,
    @Optional() private readonly missedCallAssigner?: MissedCallAssigner,
    // 21 Dec 2026: the outcome history; optional only for specs built by hand.
    @Optional() private readonly contactOutcomes?: ContactOutcomeService,
    // 23 Dec 2026: the reach rule (open callers with score, bucket and priority); optional only for specs built by hand.
    @Optional() private readonly reach?: ReachRuleService,
  ) {}

  /** Hands out waiting missed calls at once (in turn). Never breaks saving the missed call. */
  private async handOutNow(): Promise<void> {
    try {
      await this.missedCallAssigner?.assignWaiting(new Date());
    } catch {
      // The sweep hands it out a few minutes later.
    }
  }

  async handleInboundWebhook(
    payload: Record<string, unknown>,
    signature?: string,
    rawBody?: Buffer | string,
  ): Promise<InboundCallResult> {
    const secret = process.env.TELEPHONY_WEBHOOK_SECRET;
    const bodyToVerify = rawBody ?? Buffer.from(JSON.stringify(payload), 'utf8');
    const validation = validateWebhookHmac(bodyToVerify, signature, secret);
    if (!validation.isValid) {
      throw new UnauthorizedException('Invalid or missing telephony webhook signature');
    }

    const callId = String(
      payload.CallSid ||
        payload.call_id ||
        payload.callId ||
        payload.sid ||
        `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    );

    const callerPhone = String(
      payload.From ||
        payload.caller_number ||
        payload.caller ||
        payload.phone ||
        payload.mobile ||
        '',
    );

    const virtualNumber = String(
      payload.To ||
        payload.virtual_number ||
        payload.called_number ||
        payload.virtualNumber ||
        '18001234567',
    );

    const recordingUrl = payload.RecordingUrl
      ? String(payload.RecordingUrl)
      : payload.recordingUrl
        ? String(payload.recordingUrl)
        : undefined;

    const recordingEnabled =
      payload.recordingEnabled === true ||
      payload.record === 'true' ||
      Boolean(recordingUrl);

    const recordingConsent =
      payload.recordingConsent === true ||
      payload.consent_confirmed === true ||
      payload.consent === 'true';

    const event: InboundCallEvent = {
      callId,
      callerPhone,
      virtualNumber,
      timestamp: new Date(),
      recordingUrl,
      recordingEnabled,
      recordingConsent,
    };

    const result = await this.provider.handleInboundCall(event);
    // Only the first delivery made the callback task: a repeated webhook sends nothing (it never throws either).
    if (!result.isDuplicate) await this.missedCallMessage?.onMissedCall(result.callbackTaskId);
    if (!result.isDuplicate && this.router) {
      // A repeated webhook never rings anyone twice.
      const routing = await this.router.route(result.callbackTaskId, callId, callerPhone, payload);
      // Not taken by anyone: handed out at once, in turn (17 Dec 2026).
      if (!routing.staffId) await this.handOutNow();
      return { ...result, routedToStaffId: routing.staffId };
    }
    if (!result.isDuplicate) await this.handOutNow();
    return result;
  }

  /**
   * The missed-call queue, scoped by the reporting line: the CEO sees every
   * callback; a Manager or Team Lead sees the ones with themselves or anyone
   * under them, plus the unassigned ones they can give out; an agent sees their
   * own and the unassigned ones. Staff and job seeker are narrow selects.
   */
  async getCallbackQueue(filters?: { status?: string }, actor?: JwtPayload) {
    const where: Prisma.CallbackTaskWhereInput = {};
    if (filters?.status) {
      where.status = queryText(filters.status, 'status');
    }
    if (actor && actor.role !== 'ceo') {
      const mine = [actor.sub];
      if (actor.role === 'team_lead') {
        mine.push(...(await this.teamOf(actor.sub)));
      } else if (actor.role === 'manager' && this.scope) {
        mine.push(...(await this.scope.peopleUnder(actor.sub)));
      }
      where.OR = [{ assignedToStaffId: null }, { assignedToStaffId: { in: mine } }];
    }

    // 23 Dec 2026: a banned person's missed calls are in no queue.
    where.AND = [await notBannedCaller(this.prisma)];
    return this.prisma.callbackTask.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        jobSeeker: { select: CALLBACK_SEEKER_SELECT },
        assignedToStaff: { select: CALLBACK_STAFF_SELECT },
      },
    });
  }

  /**
   * The missed-call list for a Team Lead (their team + nobody's), a Manager
   * (their tree + nobody's) or the CEO (all), 21 Nov fixes: open missed calls
   * grouped by number (repeat calls are one row), oldest first, with who holds
   * each, how long it has waited for its first call back and the agents the
   * caller may give it to (with their open items and whether they are on shift).
   */
  async missedCallList(actor: JwtPayload, filter: MissedCallFilter = {}) {
    const now = new Date();
    let people: string[] | null = null;
    if (actor.role === 'team_lead') people = [actor.sub, ...(await this.teamOf(actor.sub))];
    else if (actor.role === 'manager') people = [actor.sub, ...(this.scope ? await this.scope.peopleUnder(actor.sub) : [])];
    // Owner, 20 Dec 2026: filters by date and status, and the called-back ones too. With no filter the list is as before
    // (every missed call still waiting, any day).
    const filtered = Boolean(filter.status || filter.from || filter.to);
    const status = filter.status ?? 'waiting';
    const range = missedCallRange(filter.from, filter.to);
    const where: Prisma.CallbackTaskWhereInput = {
      ...(filtered ? {} : { status: { in: ['pending', 'assigned'] } }),
      ...(filtered ? { status: { in: ['pending', 'assigned', 'completed'] } } : {}),
      ...(range ? { createdAt: range } : {}),
      ...(people ? { OR: [{ assignedToStaffId: null }, { assignedToStaffId: { in: people } }] } : {}),
      // 23 Dec 2026: a banned person's missed calls are in no list.
      ...(await notBannedCaller(this.prisma)),
    };
    const all = await this.prisma.callbackTask.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      take: 2000,
      include: { assignedToStaff: { select: CALLBACK_STAFF_SELECT } },
    });
    const bucket = (t: (typeof all)[number]): MissedCallBucket => (t.status === 'completed' ? 'called_back' : t.assignedToStaffId ? 'with_agent' : 'nobody');
    // One row per number, holder and state: "98869 34821 rang 6 times, nobody has it".
    const groups = new Map<string, typeof all>();
    for (const task of all) {
      const key = `${tenDigits(task.phone)}|${task.assignedToStaffId ?? ''}|${bucket(task)}`;
      const list = groups.get(key) ?? [];
      list.push(task);
      groups.set(key, list);
    }
    const numbers = { nobody: 0, with_agent: 0, called_back: 0 };
    const rings = { nobody: 0, with_agent: 0, called_back: 0 };
    const baseRows = [];
    for (const tasks of groups.values()) {
      const first = tasks[0];
      const last = tasks[tasks.length - 1];
      const state = bucket(first);
      numbers[state] += 1;
      rings[state] += tasks.length;
      const wanted = status === 'all' || status === state || (status === 'waiting' && state !== 'called_back');
      if (!wanted) continue;
      const caller = this.router ? await this.router.identify(first.phone) : null;
      const completedAt = tasks.map((t) => t.completedAt?.getTime() ?? 0).reduce((m, v) => Math.max(m, v), 0);
      baseRows.push({
        id: first.id,
        ids: tasks.map((t) => t.id),
        count: tasks.length,
        rangAt: tasks.map((t) => t.createdAt.toISOString()),
        firstCalledAt: first.createdAt.toISOString(),
        lastCalledAt: last.createdAt.toISOString(),
        maskedPhone: shownNumber(first.phone),
        caller: caller ? { type: caller.type, id: caller.id, code: caller.code, name: caller.name } : null,
        holder: first.assignedToStaff,
        assignedAt: first.assignedAt?.toISOString() ?? null,
        assignmentReason: first.assignmentReason,
        state,
        firstAttemptAt: tasks.find((t) => t.firstAttemptAt)?.firstAttemptAt?.toISOString() ?? null,
        calledBackAt: completedAt ? new Date(completedAt).toISOString() : null,
        waitingMinutes: Math.max(0, Math.floor((now.getTime() - first.createdAt.getTime()) / 60_000)),
      });
    }
    // 22 Dec 2026 (standard row): who the number is, its chat line and how many tries, read-only from existing data.
    const phoneOf = new Map(all.map((t) => [t.id, lastTen(t.phone)]));
    const rowTens = [...new Set(baseRows.map((r) => phoneOf.get(r.id) ?? '').filter((t) => t.length === 10))];
    const sinceRows = baseRows.reduce((m, r) => Math.min(m, new Date(r.firstCalledAt).getTime()), now.getTime());
    const seeChat = (assigned: string | null) => people === null || assigned === null || people.includes(assigned);
    const { facts: rowFacts, details: rowDetails } = await new MissedCallInsight(this.prisma).facts(rowTens, new Date(sinceRows), true, seeChat);
    const rows = baseRows.map((r) => {
      const ten = phoneOf.get(r.id) ?? '';
      const d = rowDetails.get(ten);
      return { ...r, detail: d ? { ...d, tries: triesSince(rowFacts.get(ten), new Date(r.firstCalledAt)) } : null };
    });
    // Filtered lists of finished calls show the newest first; every list of calls still waiting (with or without a date
    // filter) puts the longest-waiting first (21 Dec 2026, flood board), so nobody sinks in a flood.
    if (filtered && (status === 'called_back' || status === 'all')) rows.sort((x, y) => y.lastCalledAt.localeCompare(x.lastCalledAt));
    else rows.sort((x, y) => x.firstCalledAt.localeCompare(y.firstCalledAt));
    const agentWhere: Prisma.StaffWhereInput = { status: 'active', role: { in: CALLBACK_AGENT_ROLES } };
    if (people) agentWhere.id = { in: people };
    const agents = await this.prisma.staff.findMany({ where: agentWhere, select: { id: true, code: true, name: true, role: true }, orderBy: { name: 'asc' } });
    const ids = agents.map((a) => a.id);
    const [counts, onShift] = await Promise.all([openItemCounts(this.prisma, ids, now), onShiftCallAgents(this.prisma, now, ids, this.pricing ? await this.pricing.current() : null)]);
    return {
      now: now.toISOString(),
      targetMinutes: 30,
      rows,
      // Numbers (and rings) in each state for the same dates, whatever the status filter.
      counts: numbers,
      rings,
      truncated: all.length >= 2000,
      agents: agents.map((a) => ({ ...a, openItems: counts.get(a.id) ?? 0, onShift: onShift.includes(a.id) })),
    };
  }

  /**
   * 23 Dec 2026 (reach rule, step 2): the open missed CALLERS, one row per person, with score, bucket and priority, best
   * first. Scoped exactly like missedCallList (a Team Lead: their team's + nobody's; a Manager: their tree + nobody's;
   * the CEO: all). Read-only and independent of the switch: it only reads, so the owner can look before turning the rule on.
   * People are shown as their own state (open, tried, waiting) whatever the old list says; reached or closed people are not open.
   */
  async missedCallBacklog(actor: JwtPayload, now: Date = new Date()) {
    if (!this.reach) return { now: now.toISOString(), rows: [], counts: { top: 0, normal: 0, low: 0 } };
    let people: string[] | null = null;
    if (actor.role === 'team_lead') people = [actor.sub, ...(await this.teamOf(actor.sub))];
    else if (actor.role === 'manager') people = [actor.sub, ...(this.scope ? await this.scope.peopleUnder(actor.sub) : [])];
    const open = await this.prisma.callbackTask.findMany({
      where: {
        status: { in: ['pending', 'assigned'] },
        ...(people ? { OR: [{ assignedToStaffId: null }, { assignedToStaffId: { in: people } }] } : {}),
        ...(await notBannedCaller(this.prisma)),
      },
      select: { id: true, phone: true, createdAt: true, assignedToStaffId: true, assignedToStaff: { select: CALLBACK_STAFF_SELECT } },
      orderBy: { createdAt: 'asc' },
      take: 2000,
    });
    const views = await this.reach.viewPeople(open, now);
    const holderOf = new Map<string, (typeof open)[number]['assignedToStaff']>();
    for (const t of open) if (!holderOf.get(lastTen(t.phone)) && t.assignedToStaff) holderOf.set(lastTen(t.phone), t.assignedToStaff);
    const rows = [...views.values()]
      .filter((v) => v.state !== 'done' && v.state !== 'closed')
      .sort(byPriorityThenScore)
      .map((v) => ({
        maskedPhone: shownNumber(v.ten),
        rings: v.rings,
        firstRangAt: v.firstRingAt?.toISOString() ?? null,
        lastRangAt: v.lastRingAt?.toISOString() ?? null,
        state: v.state,
        tries: v.tries,
        waitingSince: v.waitingSince?.toISOString() ?? null,
        reopenAt: v.reopenAt?.toISOString() ?? null,
        score: v.score,
        bucket: v.bucket,
        priority: v.effectivePriority,
        arrivalPriority: v.priority,
        kind: v.kind,
        trade: v.trade,
        wroteOnWhatsApp: v.wroteOnWhatsApp,
        askedForCall: v.askedForCall,
        inCallPile: v.inCallPile,
        holder: holderOf.get(v.ten) ?? null,
      }));
    const counts = { top: 0, normal: 0, low: 0 };
    for (const r of rows) counts[r.bucket] += 1;
    return { now: now.toISOString(), rows, counts, truncated: open.length >= 2000 };
  }

  /**
   * 22 Dec 2026: the summary strip on top of the Missed calls board, Today | Yesterday, one count per PERSON (last 10 digits),
   * counted by the IST day the phone rang. Scoped exactly like missedCallList (a Team Lead: their team's + nobody's; a Manager:
   * their tree + nobody's; the CEO: all). Read-only: nothing here closes or changes a missed call.
   */
  async missedCallSummary(actor: JwtPayload, now: Date = new Date()) {
    let people: string[] | null = null;
    if (actor.role === 'team_lead') people = [actor.sub, ...(await this.teamOf(actor.sub))];
    else if (actor.role === 'manager') people = [actor.sub, ...(this.scope ? await this.scope.peopleUnder(actor.sub) : [])];
    const w = missedDayWindows(now);
    const tasks = await this.prisma.callbackTask.findMany({
      where: {
        createdAt: { gte: w.yesterdayStart, lt: w.tomorrowStart },
        ...(people ? { OR: [{ assignedToStaffId: null }, { assignedToStaffId: { in: people } }] } : {}),
        ...(await notBannedCaller(this.prisma)),
      },
      select: { phone: true, createdAt: true },
      take: 5000,
    });
    const rings = tasks.map((t) => ({ ten: lastTen(t.phone), at: t.createdAt })).filter((r) => r.ten.length === 10);
    const { facts } = await new MissedCallInsight(this.prisma).facts([...new Set(rings.map((r) => r.ten))], w.yesterdayStart);
    return buildStrip(rings, facts, now);
  }

  /** A Team Lead's own team (the one shared definition, OwnTeam). */
  private teamOf(teamLeadId: string): Promise<string[]> {
    return new OwnTeam(this.prisma).memberIds(teamLeadId);
  }

  /**
   * Owner rule (Master Guide, 14 Nov): a Team Lead works only on their own
   * team. They act on a missed call that is unassigned or held by their team,
   * never one another team holds.
   */
  private assertCallbackInTeam(callback: { assignedToStaffId: string | null }, team: string[], whose = 'another team'): void {
    if (callback.assignedToStaffId && !team.includes(callback.assignedToStaffId)) {
      throw new ForbiddenException(whose === 'another team' ? 'Access denied: this missed call is with another team' : `Access denied: this missed call is outside ${whose}`);
    }
  }

  /** A Manager and everyone under him (the same tree as the missed-call list). */
  private async managerTree(managerId: string): Promise<string[]> {
    return [managerId, ...(this.scope ? await this.scope.peopleUnder(managerId) : [])];
  }

  /**
   * Give a missed call to someone (owner decision 14 Nov, changed by the 21 Nov fixes):
   * - a call or field agent takes a missed call only for himself: one that is
   *   unassigned or already his; never for a colleague, never one someone else holds;
   * - a Team Lead: one that is unassigned or held by their team, to someone
   *   on their team;
   * - a Manager: one that is unassigned or held in his reporting tree, to someone in it (rev 182);
   * - the CEO: any.
   * The person it goes to must be an active call or field agent. It stays with
   * the person chosen even when they are not Available right now (it waits on
   * their list); it never silently goes to someone else. The change only
   * applies if nobody moved the missed call in between (checked in the update
   * itself), and repeat missed calls from the same number go along with it.
   */
  async assignCallback(id: string, staffId: string, actor?: JwtPayload) {
    const existing = await this.prisma.callbackTask.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Callback task '${id}' not found`);
    }
    if (existing.status === 'completed') {
      throw new ConflictException({ message: 'This missed call is already done.', reason: 'already_done' });
    }

    const agentActor = actor?.role === 'call_agent' || actor?.role === 'field_agent';
    if (agentActor && staffId && staffId !== actor.sub) {
      throw new ForbiddenException('An agent takes a missed call only for themselves; a Team Lead gives it to someone else');
    }
    const target = staffId
      ? await this.prisma.staff.findUnique({ where: { id: staffId }, select: { role: true, status: true } })
      : null;
    if (!target || target.status !== 'active' || !CALLBACK_AGENT_ROLES.includes(target.role)) {
      throw new BadRequestException('A missed call can only go to an active call or field agent');
    }

    if (actor?.role === 'team_lead') {
      const team = await this.teamOf(actor.sub);
      this.assertCallbackInTeam(existing, team);
      if (!team.includes(staffId)) {
        throw new ForbiddenException(
          `Access denied: staff '${staffId}' is not part of your team`,
        );
      }
    } else if (actor?.role === 'manager') {
      // A Manager acts only inside his own reporting tree (AGENTS.md §7, rev 182; 4 Dec Q1):
      // a missed call that is unassigned or held in his tree, given to someone in his tree.
      const tree = await this.managerTree(actor.sub);
      this.assertCallbackInTeam(existing, tree, 'your teams');
      if (!tree.includes(staffId)) throw new ForbiddenException(`Access denied: staff '${staffId}' is not in your teams`);
    } else if (agentActor && existing.assignedToStaffId && existing.assignedToStaffId !== actor.sub) {
      throw new ForbiddenException('Access denied: this missed call is held by someone else');
    }

    const now = new Date();
    const moved = await this.prisma.callbackTask.updateMany({
      where: { id, assignedToStaffId: existing.assignedToStaffId, status: existing.status },
      data: { assignedToStaffId: staffId, status: 'assigned', assignedAt: now, assignmentReason: agentActor ? 'taken' : 'manual' },
    });
    if (moved.count !== 1) {
      throw new ConflictException({
        message: 'Someone else changed this missed call just now. Refresh and try again.',
        reason: 'changed_meanwhile',
      });
    }
    // Repeat missed calls from the same number held by the same person (or nobody) go along: one agent per caller.
    const digits = tenDigits(existing.phone);
    if (digits.length === 10) {
      await this.prisma.callbackTask.updateMany({
        where: {
          id: { not: id },
          status: { in: ['pending', 'assigned'] },
          phone: phoneMatchWhere(existing.phone),
          OR: [{ assignedToStaffId: null }, ...(existing.assignedToStaffId ? [{ assignedToStaffId: existing.assignedToStaffId }] : [])],
        },
        data: { assignedToStaffId: staffId, status: 'assigned', assignedAt: now, assignmentReason: 'same_caller' },
      });
    }
    if (actor) {
      await this.audit?.log({
        actorId: actor.sub,
        action: 'missed_call.assigned',
        entityType: 'callback_task',
        entityCode: id,
        before: { assignedToStaffId: existing.assignedToStaffId },
        after: { assignedToStaffId: staffId },
        changedFields: ['assignedToStaffId'],
        reason: agentActor ? 'Taken by the agent' : 'Given out by hand',
      });
    }
    return this.prisma.callbackTask.findUniqueOrThrow({
      where: { id },
      include: {
        assignedToStaff: { select: CALLBACK_STAFF_SELECT },
      },
    });
  }

  /**
   * Mark a missed call done. A Team Lead: one that is unassigned or with their
   * team. An agent: one that is unassigned or theirs (the queue they see).
   * A Manager: unassigned or held in his tree (rev 182). The CEO: any.
   */
  async completeCallback(id: string, actor?: JwtPayload, outcome?: OutcomeInput) {
    const existing = await this.prisma.callbackTask.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Callback task '${id}' not found`);
    }
    if (actor?.role === 'team_lead') {
      this.assertCallbackInTeam(existing, await this.teamOf(actor.sub));
    } else if (actor?.role === 'manager') {
      this.assertCallbackInTeam(existing, await this.managerTree(actor.sub), 'your teams');
    } else if (
      (actor?.role === 'call_agent' || actor?.role === 'field_agent') &&
      existing.assignedToStaffId &&
      existing.assignedToStaffId !== actor.sub
    ) {
      throw new ForbiddenException('Access denied: this missed call is assigned to someone else');
    }

    const now = new Date();
    // Owner, 21 Dec 2026: closing a missed call by hand may carry the result (the same list as every contact); a bad answer is 400 before anything changes.
    const valid = outcome && outcome.outcome !== undefined && this.contactOutcomes ? this.contactOutcomes.validate(outcome, now) : null;
    const done = await this.prisma.callbackTask.update({
      where: { id },
      data: {
        status: 'completed',
        completedAt: now,
      },
    });
    if (valid && actor && this.contactOutcomes) {
      await this.contactOutcomes.write({
        channel: 'missed_call',
        source: 'missed_call',
        staffId: actor.sub,
        valid,
        phone: existing.phone,
        subjectType: existing.jobSeekerId ? 'job_seeker' : null,
        subjectId: existing.jobSeekerId,
        callbackTaskId: existing.id,
        now,
      });
    }
    // Repeat missed calls from the same number are one item: done together.
    const digits = tenDigits(existing.phone);
    if (digits.length === 10) {
      await this.prisma.callbackTask.updateMany({
        where: {
          id: { not: id },
          status: { in: ['pending', 'assigned'] },
          phone: phoneMatchWhere(existing.phone),
          createdAt: { lte: now },
          OR: [{ assignedToStaffId: null }, ...(existing.assignedToStaffId ? [{ assignedToStaffId: existing.assignedToStaffId }] : [])],
        },
        data: { status: 'completed', completedAt: now },
      });
    }
    return done;
  }

  async initiateOutboundCall(
    agentPhone: string,
    customerPhone: string,
    recordCall = true,
  ): Promise<OutboundCallResult> {
    return this.provider.initiateOutboundCall({
      agentPhone,
      customerPhone,
      recordCall,
    });
  }

  getCapacity(): TelephonyCapacity {
    return this.provider.getCapacity();
  }
}

export type MissedCallBucket = 'nobody' | 'with_agent' | 'called_back';
export interface MissedCallFilter {
  status?: 'waiting' | MissedCallBucket | 'all';
  /** IST days, YYYY-MM-DD, both inclusive. */
  from?: string;
  to?: string;
}

/** The UTC range for IST days from..to (either may be missing), or null with neither. */
export function missedCallRange(from?: string, to?: string): { gte?: Date; lt?: Date } | null {
  const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00+05:30`) : null);
  const start = day(from);
  const end = day(to);
  if (!start && !end) return null;
  return { ...(start ? { gte: start } : {}), ...(end ? { lt: new Date(end.getTime() + 24 * 3600 * 1000) } : {}) };
}
