import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { MissedCallInsight, RowDetail } from '../telephony/missed-call-insight';
import { istDayOf, lastTen } from '../telephony/missed-call-days';
import { arrivalPriority, backlogScore, Bucket, bucketOf, effectivePriority, Priority } from './backlog-score';
import { deriveReach, deriveReachV2, inCallPile, inCallPileV2, ReachEvent, ReachResult, ReachState, StaticScoreFacts } from './reach-state';
import { isHoldingAccount } from './holding-account';
import { OFFICE_CLOCK, shiftClock, WorkClock } from './work-clock';
import { notBannedCaller } from '../../common/banned/banned-callers';

const DAY_MS = 24 * 60 * 60_000;
/** Rings and messages older than this are not read (the missed-call tables are read the same way elsewhere). */
export const REACH_LOOKBACK_DAYS = 30;
const TASK_CAP = 8000;
const OPEN = ['pending', 'assigned'];
/** The sweep and the dry run read the open missed calls in pages of this size (27 Dec 2026: there were 2,188 open, the old cap was 2,000). */
export const OPEN_PAGE_SIZE = 2000;
/** Nobody ever has this many open missed calls; a stop so a bad read cannot loop. */
const OPEN_HARD_CAP = 100_000;
/** People read at a time (the history of each is read with them). */
const PEOPLE_CHUNK = 300;
/** A cold person whose last ring is older than this is a candidate for "parked" (design section 6). */
const PARK_AFTER_MS = 3 * DAY_MS;

export interface OpenTask {
  id: string;
  phone: string;
  createdAt: Date;
  status: string;
  assignedToStaffId: string | null;
  firstAttemptAt: Date | null;
}

/** Which reading of the rule: the old one (switch off, exactly as before) or the new one (switch on, design of 27 Dec 2026). */
export type ReachRuleMode = 'old' | 'new';

export interface ViewOptions {
  /** Default: the new reading when the switch reach_rule is on, else the old one. The dry run asks for the new one with the switch off. */
  rule?: ReachRuleMode;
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
  /** The reading used for this person. */
  rule: ReachRuleMode;
  /** A registered or paid person, or a business, who rang (design 3.8). Always 3 tries on 2 days and never parked, with the new rule. */
  lane: 'customer' | 'lead';
  /** Done because they wrote and a staff member answered that message (new rule only). */
  detail: ReachResult['detail'];
  /** Open because a staff WhatsApp message got no reply in 24 hours; that counted as one try (new rule only). */
  noReply24h: boolean;
  /** The person has a chat (found by the missed number; with the new rule also through the record). */
  inChats: boolean;
  firstWroteAt: Date | null;
  /** Different IST days the person rang on. */
  ringDays: number;
  /** Rings inside / outside working hours (the company shift with the new rule, the old office hours otherwise). */
  ringsInWorkingHours: number;
  ringsOutsideWorkingHours: number;
  /** Where the "call back within 30 minutes" clock starts: the first ring, or the next opening when it rang outside working hours. */
  callBackClockStartsAt: Date | null;
  /** Somebody on staff has called or written since they first rang (a try or a staff message). */
  touchedByStaff: boolean;
  ringedAfterOurTouch: boolean;
}

/** Sort: priority (1 first), then score (high first), then the one who has waited longest. */
export function byPriorityThenScore(a: Pick<PersonView, 'effectivePriority' | 'score' | 'firstRingAt'>, b: Pick<PersonView, 'effectivePriority' | 'score' | 'firstRingAt'>): number {
  return a.effectivePriority - b.effectivePriority || b.score - a.score || (a.firstRingAt?.getTime() ?? 0) - (b.firstRingAt?.getTime() ?? 0);
}

/** What the dry run answers (design PR 6): one count of people per state of the new rule. */
export interface ReachDryRun {
  asOf: string;
  /** Always true: this answer is made without writing anything. */
  readOnly: true;
  /** The switch reach_rule as it is now (the dry run works the same either way). */
  switchOn: boolean;
  /** Different people (last 10 digits) with at least one open missed call, and those open missed calls. */
  people: number;
  rings: number;
  /** Exactly one state per person: the eight numbers add up to `people`. */
  states: {
    doneByCall: number;
    doneByWhatsApp: number;
    doneAnsweredInChat: number;
    doneSavedOrRegistered: number;
    closedCouldNotReach: number;
    waitingForTheirReply: number;
    triedNoAnswer: number;
    open: number;
  };
  /** The rule closes these on the next sweep (the four done lines). */
  done: number;
  /** Open + tried + waiting: the people still waiting after the rule. */
  stillWaiting: number;
  /** Detail of the done lines. */
  doneDetail: { savedResult: number; registered: number };
  /** Detail of `open`: exactly one each, adding up to `open`. */
  openDetail: { neverTouched: number; rangAgainAfterOurTouch: number; noReplyIn24h: number };
  /** Old cold rows that would be parked (design section 6): rang once or twice on one day, not in chats, no record, nobody tried them, last ring over 3 days ago. Nothing is parked by this answer. */
  parkedPreview: number;
  /** `stillWaiting` minus `parkedPreview`: the new "missed callers waiting" number. */
  waitingAfterParking: number;
  /** Of `stillWaiting`: customers who rang (registered or paid people, businesses); and the split by the company shift. */
  customersWaiting: number;
  stillWaitingInWorkingHours: number;
  stillWaitingOutsideWorkingHours: number;
}

const ZERO_STATES = { doneByCall: 0, doneByWhatsApp: 0, doneAnsweredInChat: 0, doneSavedOrRegistered: 0, closedCouldNotReach: 0, waitingForTheirReply: 0, triedNoAnswer: 0, open: 0 };

/** Cold = design group 5: nothing else about them is known, nobody has reached out, and the last ring is old. */
export function isParkCandidate(v: PersonView, now: Date): boolean {
  return (
    v.state === 'open' &&
    v.lane === 'lead' &&
    !v.touchedByStaff &&
    v.kind === null &&
    !v.inChats &&
    v.rings <= 2 &&
    v.ringDays <= 1 &&
    v.lastRingAt !== null &&
    now.getTime() - v.lastRingAt.getTime() > PARK_AFTER_MS
  );
}

/** Pure: the counts of the dry run from the people the new rule read. */
export function summariseDryRun(views: PersonView[], rings: number, now: Date, switchOn: boolean): ReachDryRun {
  const states = { ...ZERO_STATES };
  const doneDetail = { savedResult: 0, registered: 0 };
  const openDetail = { neverTouched: 0, rangAgainAfterOurTouch: 0, noReplyIn24h: 0 };
  let parked = 0;
  let customers = 0;
  let inHours = 0;
  let outside = 0;
  for (const v of views) {
    if (v.state === 'done') {
      if (v.reason === 'reached_call') states.doneByCall += 1;
      else if (v.reason === 'reached_whatsapp' && v.detail === 'answered_in_chat') states.doneAnsweredInChat += 1;
      else if (v.reason === 'reached_whatsapp') states.doneByWhatsApp += 1;
      else {
        states.doneSavedOrRegistered += 1;
        if (v.reason === 'registered') doneDetail.registered += 1;
        else doneDetail.savedResult += 1;
      }
      continue;
    }
    if (v.state === 'closed') {
      states.closedCouldNotReach += 1;
      continue;
    }
    if (v.state === 'waiting') states.waitingForTheirReply += 1;
    else if (v.state === 'tried') states.triedNoAnswer += 1;
    else {
      states.open += 1;
      if (v.noReply24h) openDetail.noReplyIn24h += 1;
      else if (v.touchedByStaff && v.ringedAfterOurTouch) openDetail.rangAgainAfterOurTouch += 1;
      else openDetail.neverTouched += 1;
    }
    if (isParkCandidate(v, now)) parked += 1;
    if (v.lane === 'customer') customers += 1;
    if (v.ringsInWorkingHours > 0) inHours += 1;
    else outside += 1;
  }
  const done = states.doneByCall + states.doneByWhatsApp + states.doneAnsweredInChat + states.doneSavedOrRegistered;
  const stillWaiting = states.waitingForTheirReply + states.triedNoAnswer + states.open;
  return {
    asOf: now.toISOString(),
    readOnly: true,
    switchOn,
    people: views.length,
    rings,
    states,
    done,
    stillWaiting,
    doneDetail,
    openDetail,
    parkedPreview: parked,
    waitingAfterParking: stillWaiting - parked,
    customersWaiting: customers,
    stillWaitingInWorkingHours: inHours,
    stillWaitingOutsideWorkingHours: outside,
  };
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

  /**
   * The shift clock of the new rule: the company shift from Settings (PricingPolicy.shiftStart / shiftEnd), Monday to Saturday.
   * Read straight from the policy; no policy or an unreadable shift gives the default of Settings, 9:30 AM to 6:30 PM.
   */
  async workClock(now: Date): Promise<WorkClock> {
    const policy = await this.prisma.pricingPolicy.findFirst({
      where: { effectiveFrom: { lte: now } },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      select: { shiftStart: true, shiftEnd: true },
    });
    return shiftClock(policy?.shiftStart, policy?.shiftEnd);
  }

  /**
   * One view per person (last 10 digits) for the given tasks' numbers, reading the history of the last 30 days.
   * With the switch off (or `rule: 'old'`) the reading is exactly the one of 23 Dec 2026; with the switch on (or `rule: 'new'`)
   * it is the rule of 27 Dec 2026: answered in chat, one wait per ring, saved result or registration, chats through the
   * record, the company shift as the clock, customers.
   */
  async viewPeople(seedTasks: Array<Pick<OpenTask, 'phone'>>, now: Date, opts: ViewOptions = {}): Promise<Map<string, PersonView>> {
    const mode: ReachRuleMode = opts.rule ?? ((await this.isOn()) ? 'new' : 'old');
    const isNew = mode === 'new';
    const clock: WorkClock = isNew ? await this.workClock(now) : OFFICE_CLOCK;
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
    const { facts, details } = await new MissedCallInsight(this.prisma).facts(tens, since, true, undefined, { reachRule: isNew });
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
      for (const c of f?.calls ?? []) {
        if (!c.outbound) events.push({ kind: 'live_call', at: c.at });
        else events.push(isNew ? { kind: 'our_call', at: c.at, answered: c.answered, noAnswerOutcome: c.noAnswerOutcome === true } : { kind: 'our_call', at: c.at, answered: c.answered });
      }
      for (const at of f?.staffMessages ?? []) events.push({ kind: 'staff_message', at });
      for (const at of f?.inbound ?? []) events.push({ kind: 'reply', at });
      if (isNew) {
        for (const at of f?.outcomes ?? []) events.push({ kind: 'outcome', at });
        for (const at of f?.registeredAt ?? []) events.push({ kind: 'registered', at });
      }
      const seekerStatus = d?.seekerStatus ?? null;
      const paid = d?.payment === 'paid_499' || d?.payment === 'paid_99';
      const fixed: StaticScoreFacts = {
        registeredWithConsent: Boolean(d?.kind === 'job_seeker' && seekerStatus && seekerStatus !== 'lead'),
        furtherAlong: Boolean(d?.kind === 'job_seeker' && seekerStatus && !['lead', 'consented'].includes(seekerStatus)),
        paidBusinessOrPartner: paid || d?.kind === 'business' || d?.kind === 'referral',
      };
      const customer = paid || d?.kind === 'business' || Boolean(d?.kind === 'job_seeker' && seekerStatus && seekerStatus !== 'lead');
      const r = isNew ? deriveReachV2(events, now, fixed, { clock, customer }) : deriveReach(events, now, fixed);
      const score = backlogScore({ rings: r.rings, wroteOnWhatsApp: r.wroteOnWhatsApp, ...fixed }, now, clock);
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
        bucket: isNew && customer ? 'top' : bucketOf(score),
        priority: base,
        effectivePriority: isNew ? effectivePriority(base, untouched, now, clock) : effectivePriority(base, untouched, now),
        kind: d?.kind ?? null,
        registered: fixed.registeredWithConsent,
        trade,
        wroteOnWhatsApp: r.wroteOnWhatsApp,
        askedForCall: asked,
        inCallPile: isNew
          ? inCallPileV2({ state: r.state, chatOwnerId: f?.chatAssignedStaffId ?? null, wroteUnanswered: r.wroteOnWhatsApp, firstWroteAt: r.firstWroteAt, ringsAfterOurMessage: r.ringsAfterOurTouch, askedForCall: asked }, now, clock)
          : inCallPile({ chatOwnerId: f?.chatAssignedStaffId ?? null, chatAlive, ringsAfterOurMessage: r.ringsAfterOurTouch, askedForCall: asked }),
        stickyOwnerId: touchedBy?.assignedToStaffId ?? null,
        chatOwnerId: f?.chatAssignedStaffId ?? null,
        rule: mode,
        lane: customer ? 'customer' : 'lead',
        detail: r.detail,
        noReply24h: r.noReply24h,
        inChats: Boolean(f?.chatId),
        firstWroteAt: r.firstWroteAt,
        ringDays: perDay.size,
        ringsInWorkingHours: r.rings.filter((ring) => clock.isOpen(ring)).length,
        ringsOutsideWorkingHours: r.rings.filter((ring) => !clock.isOpen(ring)).length,
        callBackClockStartsAt: r.firstRingAt ? (clock.isOpen(r.firstRingAt) ? r.firstRingAt : clock.nextOpenAt(r.firstRingAt)) : null,
        touchedByStaff: r.firstTouchAt !== null,
        ringedAfterOurTouch: r.ringedAfterOurTouch,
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

  /** How many open missed calls are read per page by the sweep and the dry run (a property so a test can make it small). */
  openPageSize = OPEN_PAGE_SIZE;

  /**
   * Every open missed call (pending or with an agent) as id and number, read in pages until none is left: the old sweep read
   * the first 2,000 and stopped, and there were 2,188 open. `extraWhere` narrows it (the dry run leaves banned callers out).
   */
  async readAllOpen(extraWhere: Prisma.CallbackTaskWhereInput = {}): Promise<Array<Pick<OpenTask, 'id' | 'phone'>>> {
    const out: Array<Pick<OpenTask, 'id' | 'phone'>> = [];
    let cursor: string | null = null;
    while (out.length < OPEN_HARD_CAP) {
      const page: Array<Pick<OpenTask, 'id' | 'phone'>> = await this.prisma.callbackTask.findMany({
        where: { AND: [{ status: { in: OPEN } }, extraWhere] },
        select: { id: true, phone: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: this.openPageSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      out.push(...page);
      if (page.length < this.openPageSize) break;
      cursor = page[page.length - 1].id;
    }
    return out;
  }

  /** `viewPeople` for any number of people: read in chunks, so no single query holds the whole list. */
  async viewPeopleInChunks(seeds: Array<Pick<OpenTask, 'phone'>>, now: Date, opts: ViewOptions = {}): Promise<Map<string, PersonView>> {
    const tens = [...new Set(seeds.map((t) => lastTen(t.phone)).filter((t) => t.length === 10))];
    const out = new Map<string, PersonView>();
    for (let i = 0; i < tens.length; i += PEOPLE_CHUNK) {
      const part = await this.viewPeople(tens.slice(i, i + PEOPLE_CHUNK).map((t) => ({ phone: t })), now, opts);
      for (const [ten, view] of part) out.set(ten, view);
    }
    return out;
  }

  /** Closes the open missed calls of people who were reached (call, WhatsApp, a saved result, registered) or could not be reached. Switch must be on. */
  async sweep(now: Date): Promise<{ reached: number; couldNotReach: number }> {
    if (!(await this.isOn())) return { reached: 0, couldNotReach: 0 };
    const open = await this.readAllOpen();
    if (open.length === 0) return { reached: 0, couldNotReach: 0 };
    const views = await this.viewPeopleInChunks(open, now, { rule: 'new' });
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
        reason: 'Reach rule: reached (call, WhatsApp, a saved result or registered) or could not be reached after the tries for their lead',
      });
      this.logger.log(`Reach rule closed ${reached} reached, ${couldNotReach} could not reach`);
    }
    return { reached, couldNotReach };
  }

  /**
   * The dry run (design PR 6): what the new rule would do to every person with an open missed call right now. READ-ONLY: it
   * writes nothing, not a row, not an audit line, and it works with the switch off. A banned caller is left out, as on the Calls
   * screen. Counts of people only, no numbers and no names.
   */
  async dryRun(now: Date): Promise<ReachDryRun> {
    const open = await this.readAllOpen(await notBannedCaller(this.prisma));
    const views = await this.viewPeopleInChunks(open, now, { rule: 'new' });
    return summariseDryRun([...views.values()], open.length, now, await this.isOn());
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
