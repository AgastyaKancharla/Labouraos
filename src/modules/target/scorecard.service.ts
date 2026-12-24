import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ReachRuleService } from '../missed-call-rule/reach-rule.service';
import { isHoldingAccount } from '../missed-call-rule/holding-account';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { DEFAULT_BUSINESS_TIMEZONE, getCalendarPartsInTimezone, getPeriodBoundaries } from '../../common/time/period-boundary';
import { LIVE_REFUND_STATUSES } from '../../common/money/current-guarantee-refund';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';
import { PricingService } from '../pricing/pricing.service';
import { shiftFor } from '../attendance/staff-shift';
import { FieldAgentMetricsService } from './field-agent-metrics.service';
import { CallScorecardMetricsService, MetricsContext, RawCallMetrics } from './call-scorecard-metrics.service';
import { ScorecardTargetService } from './scorecard-target.service';
import {
  CALL_METRICS,
  CallMetricDef,
  POINTS_METRIC,
  PassResult,
  Rag,
  Standing,
  TargetMap,
  WeekSummary,
  computePoints,
  effectiveTarget,
  evaluatePass,
  judge,
  pct,
  targetKey,
} from './scorecard-targets';
import {
  OffDay,
  ScorecardPeriod,
  addDays,
  calendarMonth,
  elapsedWorkingDays,
  istDayStart,
  istYmd,
  makeOffDay,
  mondayOf,
  probationDay,
  probationEnd,
  probationWeekOn,
  probationWeeks,
  scorecardStartYmd,
  workingDaysIn,
} from './scorecard-weeks';

/**
 * Agent scorecards. Field agents: month by month, measure only (owner, 19 Dec 2026). Call agents (owner, 20-21 Dec 2026):
 * ONE card of 10 metrics (replacing the old "call agent 1 / matchmaker" split), judged against targets stored as data
 * (`ScorecardTarget`): the 4 Monday-Saturday probation weeks counted from the joining date, then calendar months ("measure
 * only" while a month has no target). Every figure comes from records; nothing is typed by an agent and nothing is money.
 * Finance, HR and the Quality Auditor never see scorecards.
 */
export type ScorecardKind = 'call_agent' | 'field';
export type MetricUnit = 'count' | 'percent' | 'minutes' | 'score';

export interface ScorecardMetric {
  key: string;
  label: string;
  unit: MetricUnit;
  better: 'higher' | 'lower';
  /** Null: nothing to measure yet this period (e.g. no audited call). */
  value: number | null;
  /** How many records the figure rests on (a % of 2 means little). */
  basis?: number;
}

/** A call agent's metric against its target. */
export interface CallMetricCell extends ScorecardMetric {
  n: number;
  per: 'day' | 'week' | 'period';
  gate: boolean;
  target: { min: number; max: number; storedMin: number | null; storedMax: number | null; leadCap: number | null; workingDays: number | null } | null;
  standing: Standing;
  rag: Rag;
}

export interface CallWeekColumn {
  period: string;
  index: number;
  label: string;
  startYmd: string;
  endYmd: string;
  finished: boolean;
  current: boolean;
  metrics: Array<{ key: string; value: number | null; target: { min: number; max: number } | null; standing: Standing; rag: Rag }>;
  points: number;
  pointsTarget: number | null;
  coaching: boolean;
}

export interface AgentScorecard {
  staffId: string;
  code: string;
  name: string;
  kind: ScorecardKind;
  teamLeadId: string | null;
  metrics: Array<ScorecardMetric | CallMetricCell>;
  /** Place in his own team on the main metric (1 = first), among agents with the same scorecard. */
  rank: { position: number; of: number; metric: string };
  /** Call agents only. */
  period?: ScorecardPeriod;
  periodLabel?: string;
  fromYmd?: string;
  toYmd?: string;
  /** `joinedOn`: his real joining date; `startsOn`: the day his scorecard probation counts from (`SCORECARD_START_YMD`). */
  probation?: { day: number; of: number; joinedOn: string; startsOn: string; endsOn: string } | null;
  pointsDetail?: { value: number; target: number | null; onboardingCapped: boolean };
  /** The full card only (own card, or a senior opening one agent). */
  weeks?: CallWeekColumn[];
  pass?: PassResult;
  today?: { date: string; jobSeekersOnboarded: number; jobSeekerPayments: number; businessPayments: number; interviewsHeld: number; perDayTarget: { min: number; max: number } | null };
}

export interface ScorecardAnswer {
  /** Calendar month asked for (or this month). */
  month: string;
  /** The Monday-Saturday week the tables show (call agents on probation). */
  calendarWeek: { startYmd: string; endYmd: string };
  /** True when no figure on the answer has a target (all measure only). */
  measureOnly: boolean;
  scope: 'self' | 'team' | 'tree' | 'all';
  agents: AgentScorecard[];
  /** For agents: the team ranking (names and the one figure only). */
  ranking?: Array<{ position: number; name: string; value: number | null; me: boolean }>;
  rankingLabel?: string;
  /** Team Lead and above: one total row per scorecard kind over the agents shown. */
  totals?: Array<{ kind: ScorecardKind; agents: number; metrics: ScorecardMetric[] }>;
}

/**
 * A call agent's scorecard for his current period, for the screens that are not the Scorecards page (owner, 21 Dec 2026:
 * "the new metrics and target — update them in whole software"): the CEO's targets board and leaderboard, the Manager's
 * and Team Lead's target and agent screens, HR Performance, the agent's own Home and My targets. It is the SAME card
 * the Scorecards page shows (one calculation, `ScorecardService.callSummaries`), cut down to what a table row needs.
 * Counts and points only, never money.
 */
export interface CallScorecardSummary {
  staffId: string;
  period: ScorecardPeriod;
  /** "Week 1 · 2026-12-21 to 2026-12-26" or "2027-02". */
  periodLabel: string;
  fromYmd: string;
  toYmd: string;
  probation: AgentScorecard['probation'];
  points: number;
  pointsTarget: number | null;
  /** Points as a whole percent of the points target (null: measure only). */
  pointsPercent: number | null;
  /** Points against the points target: the same red / amber / green as the Scorecards page. */
  rag: Rag;
  standing: Standing;
  /** Of the 10 metrics: how many have a target, how many are on target or ahead, how many behind. */
  withTarget: number;
  onTarget: number;
  behind: number;
  /** The 10 metrics and points, as on the Scorecards page. */
  metrics: CallMetricCell[];
}

/** A call agent's day so far, in scorecard words (the Team Lead's Today page and Day report). Counts only. */
export interface CallDayCounts {
  date: string;
  jobSeekersOnboarded: number;
  jobSeekerPayments: number;
  businessOnboarded: number;
  businessPayments: number;
  interviewsHeld: number;
  chatsIn5Percent: number | null;
  missedCallsIn30Percent: number | null;
  /** 23 Dec 2026: people reached of the people whose missed calls were handed to the agent today (beside the 30-minute first-try gate). */
  missedPeopleReached: number;
  missedPeopleTotal: number;
  recordsCompletePercent: number | null;
  /** Answered calls and chat rounds of the day with no outcome recorded yet. */
  recordsOpen: number;
  /** Metric 1's per-day target in his probation week (null: measure only). */
  perDayTarget: { min: number; max: number } | null;
}

/** The old boards' pace word for a scorecard colour: green on pace, amber or red behind, no colour = no target. */
export function paceOfRag(rag: Rag): 'on_pace' | 'behind' | 'no_target' {
  return rag === 'green' ? 'on_pace' : rag === null ? 'no_target' : 'behind';
}

/** A summary without the 10 metric cells, for one row of a table. */
export type CallScorecardBrief = Omit<CallScorecardSummary, 'metrics'>;

export function scorecardBrief(s: CallScorecardSummary): CallScorecardBrief {
  const brief: Partial<CallScorecardSummary> = { ...s };
  delete brief.metrics;
  return brief as CallScorecardBrief;
}

/** The IST date a board for `[from, to]` reads the scorecard on: its last day, never after today. */
export function scorecardAsOf(to: Date, now: Date): string {
  return istYmd(new Date(Math.min(to.getTime(), now.getTime())));
}

const PAID = ['succeeded', 'completed'];
const SHOP_PAYMENT_TYPES = ['first_hire_fee', 'placement_fee'];
const MAIN_METRIC: Record<ScorecardKind, string> = { call_agent: POINTS_METRIC, field: 'placementsClosed' };
const POINTS_LABEL = 'Points';

/** The middle value (null for none). */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** A share in whole percent (null when nothing to divide). */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** Audits count once each; a critical fail is 0 (the rule of every other quality figure). */
export function auditAverage(audits: Array<{ score: number; criticalFails: string[] }>): number | null {
  if (audits.length === 0) return null;
  const sum = audits.reduce((s, a) => s + (a.criticalFails.length > 0 ? 0 : a.score), 0);
  return Math.round(sum / audits.length);
}

/** Positions on one metric: best first; ties by staff code so a rank never flips on refresh; no value last. */
export function rankBy(rows: Array<{ code: string; value: number | null }>, better: 'higher' | 'lower'): Map<string, number> {
  const sorted = [...rows].sort((a, b) => {
    if (a.value === null && b.value === null) return a.code.localeCompare(b.code);
    if (a.value === null) return 1;
    if (b.value === null) return -1;
    if (a.value !== b.value) return better === 'higher' ? b.value - a.value : a.value - b.value;
    return a.code.localeCompare(b.code);
  });
  return new Map(sorted.map((r, i) => [r.code, i + 1]));
}

interface StaffRow {
  id: string;
  code: string;
  name: string;
  role: string;
  reportsToId: string | null;
  joinedOn: Date | null;
  createdAt: Date;
  shiftStart: string | null;
  shiftEnd: string | null;
}

/** What one agent is measured over: a probation week or a calendar month. */
interface Window {
  period: ScorecardPeriod;
  label: string;
  startYmd: string;
  endYmd: string;
  start: Date;
  end: Date;
}

@Injectable()
export class ScorecardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly fieldMetrics: FieldAgentMetricsService,
    private readonly callMetrics: CallScorecardMetricsService,
    private readonly targetService: ScorecardTargetService,
    @Optional() private readonly reach?: ReachRuleService,
  ) {}

  async forViewer(actor: JwtPayload, query: { month?: string; week?: string; staffId?: string }, now: Date = new Date()): Promise<ScorecardAnswer> {
    if (!['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('Scorecards are for agents, Team Leads, Managers and the CEO');
    }
    const todayYmd = istYmd(now);
    const monthAsked = query.month !== undefined ? this.monthOf(query.month) : null;
    let weekDate = todayYmd;
    if (query.week !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(query.week) || Number.isNaN(Date.parse(`${query.week}T00:00:00Z`))) throw new BadRequestException('week must be YYYY-MM-DD');
      weekDate = query.week;
    }
    const monthParts = monthAsked ?? this.monthOf(undefined, now);
    const period = getPeriodBoundaries(monthParts.year, monthParts.month, DEFAULT_BUSINESS_TIMEZONE);
    const range = { start: period.startUtc, end: period.endUtc, now };

    let scope: ScorecardAnswer['scope'];
    let ids: string[];
    let peersOf: string | null = null;
    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      scope = 'self';
      const me = await this.prisma.staff.findUnique({ where: { id: actor.sub }, select: { reportsToId: true } });
      if (!me) throw new NotFoundException('Staff not found');
      peersOf = actor.sub;
      // His team, for the ranking: everyone with the same boss (or only him when he has none).
      ids = me.reportsToId
        ? (await this.prisma.staff.findMany({ where: { reportsToId: me.reportsToId, status: 'active', role: actor.role, ...NOT_OWNER_ACCOUNT }, select: { id: true } })).map((s) => s.id)
        : [actor.sub];
      if (!ids.includes(actor.sub)) ids.push(actor.sub);
    } else if (actor.role === 'ceo') {
      scope = 'all';
      ids = (await this.prisma.staff.findMany({ where: { status: 'active', role: { in: ['call_agent', 'field_agent'] }, ...NOT_OWNER_ACCOUNT }, select: { id: true } })).map((s) => s.id);
    } else {
      scope = actor.role === 'team_lead' ? 'team' : 'tree';
      ids = await this.scope.peopleUnder(actor.sub);
    }
    if (query.staffId) {
      if (!ids.includes(query.staffId)) throw new NotFoundException('Agent not found');
      if (scope === 'self' && query.staffId !== actor.sub) throw new ForbiddenException('You can only open your own scorecard');
    }

    const staff: StaffRow[] = await this.prisma.staff.findMany({
      where: { id: { in: ids }, status: 'active', role: { in: ['call_agent', 'field_agent'] }, ...NOT_OWNER_ACCOUNT },
      select: { id: true, code: true, name: true, role: true, reportsToId: true, joinedOn: true, createdAt: true, shiftStart: true, shiftEnd: true },
      orderBy: { code: 'asc' },
    });

    const callStaff = staff.filter((s) => s.role === 'call_agent' && !isHoldingAccount(s));
    const cards: AgentScorecard[] = [];
    const calendarWeek = { startYmd: mondayOf(weekDate), endYmd: addDays(mondayOf(weekDate), 5) };
    if (callStaff.length) {
      const wanted = new Set(query.staffId ? [query.staffId] : scope === 'self' ? [actor.sub] : []);
      cards.push(...(await this.callCards(callStaff, { weekDate, monthAsked: monthAsked?.label ?? null, todayYmd, now, fullFor: wanted, fullAll: scope === 'self' || Boolean(query.staffId) })));
    }
    for (const s of staff.filter((x) => x.role === 'field_agent')) {
      cards.push({ staffId: s.id, code: s.code, name: s.name, kind: 'field', teamLeadId: s.reportsToId, metrics: await this.fieldCard(s.id, monthParts.year, monthParts.month, range), rank: { position: 0, of: 0, metric: MAIN_METRIC.field } });
    }
    // Ranks inside each team (same boss) and scorecard kind, on the main metric (call agents: points).
    const groups = new Map<string, AgentScorecard[]>();
    for (const c of cards) {
      const key = `${c.teamLeadId ?? '-'}|${c.kind}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    for (const group of groups.values()) {
      const main = (c: AgentScorecard) => c.metrics.find((m) => m.key === c.rank.metric)!;
      const positions = rankBy(group.map((c) => ({ code: c.code, value: main(c).value })), main(group[0]).better);
      for (const c of group) c.rank = { ...c.rank, position: positions.get(c.code) ?? 0, of: group.length };
    }
    const measureOnly = !cards.some((c) => c.metrics.some((m) => 'target' in m && m.target));

    if (scope === 'self') {
      const mine = cards.find((c) => c.staffId === peersOf);
      if (!mine) throw new NotFoundException('No scorecard for you yet');
      const team = cards.filter((c) => c.kind === mine.kind && c.teamLeadId === mine.teamLeadId).sort((a, b) => a.rank.position - b.rank.position);
      const label = mine.metrics.find((m) => m.key === mine.rank.metric)?.label ?? '';
      return {
        month: monthParts.label,
        calendarWeek,
        measureOnly,
        scope,
        agents: [mine],
        // Agents see the team ranking: names and the one figure only, never a teammate's other numbers.
        ranking: team.map((c) => ({ position: c.rank.position, name: c.name, value: c.metrics.find((m) => m.key === c.rank.metric)?.value ?? null, me: c.staffId === mine.staffId })),
        rankingLabel: label,
      };
    }
    const shown = query.staffId ? cards.filter((c) => c.staffId === query.staffId) : cards;
    return { month: monthParts.label, calendarWeek, measureOnly, scope, agents: shown, totals: totalsOf(shown) };
  }

  /**
   * The scorecard of each call agent among `staffIds` for the period he is in on `asOfYmd` (default: today, IST): his
   * probation week, or the calendar month once probation is over. Other roles and unknown ids are left out. No access
   * check here: the caller has already limited `staffIds` to the viewer's scope.
   */
  async callSummaries(staffIds: string[], opts: { asOfYmd?: string; now?: Date } = {}): Promise<Map<string, CallScorecardSummary>> {
    const out = new Map<string, CallScorecardSummary>();
    if (staffIds.length === 0) return out;
    const now = opts.now ?? new Date();
    const staff: StaffRow[] = await this.prisma.staff.findMany({
      where: { id: { in: [...new Set(staffIds)] }, role: 'call_agent' },
      select: { id: true, code: true, name: true, role: true, reportsToId: true, joinedOn: true, createdAt: true, shiftStart: true, shiftEnd: true },
      orderBy: { code: 'asc' },
    });
    if (staff.length === 0) return out;
    const todayYmd = istYmd(now);
    const cards = await this.callCards(staff, { weekDate: opts.asOfYmd ?? todayYmd, monthAsked: null, todayYmd, now, fullFor: new Set(), fullAll: false });
    for (const c of cards) {
      const cells = c.metrics as CallMetricCell[];
      const pointsCell = cells.find((m) => m.key === POINTS_METRIC)!;
      const ten = cells.filter((m) => m.key !== POINTS_METRIC);
      const withTarget = ten.filter((m) => m.target);
      const pointsTarget = c.pointsDetail?.target ?? null;
      const points = c.pointsDetail?.value ?? 0;
      out.set(c.staffId, {
        staffId: c.staffId,
        period: c.period!,
        periodLabel: c.periodLabel ?? '',
        fromYmd: c.fromYmd ?? '',
        toYmd: c.toYmd ?? '',
        probation: c.probation ?? null,
        points,
        pointsTarget,
        pointsPercent: pointsTarget ? Math.round((points / pointsTarget) * 100) : null,
        rag: pointsCell.rag,
        standing: pointsCell.standing,
        withTarget: withTarget.length,
        onTarget: withTarget.filter((m) => m.standing === 'on_target' || m.standing === 'ahead').length,
        behind: withTarget.filter((m) => m.standing === 'behind').length,
        metrics: cells,
      });
    }
    return out;
  }

  /**
   * Today so far for each call agent among `staffIds` (Team Lead redesign, owner 21 Dec 2026: the Today page's floor
   * cards). The SAME counting as the scorecard (`CallScorecardMetricsService.compute` over the IST day, one batch for
   * everyone), so a day's numbers add up to the week's. `recordsOpen` = answered calls and chat rounds of today with
   * no outcome yet (metric 9's gap). `clock` carries each agent's office hours (shift, weekly off, holidays) for the
   * 5-minute and 30-minute rules. Counts only, never money. No access check: the caller limits `staffIds`.
   */
  async callDayBoard(staffIds: string[], opts: { now?: Date } = {}): Promise<{ clock: MetricsContext; days: Map<string, CallDayCounts> }> {
    const now = opts.now ?? new Date();
    const todayYmd = istYmd(now);
    const policy = await this.pricing.current();
    const staff: StaffRow[] = staffIds.length
      ? await this.prisma.staff.findMany({
          where: { id: { in: [...new Set(staffIds)] } },
          select: { id: true, code: true, name: true, role: true, reportsToId: true, joinedOn: true, createdAt: true, shiftStart: true, shiftEnd: true },
        })
      : [];
    const dayStart = istDayStart(todayYmd);
    const dayEnd = istDayStart(addDays(todayYmd, 1));
    const holidays = new Set(
      (await this.prisma.holiday.findMany({ where: { date: { gte: new Date(dayStart.getTime() - 7 * 24 * 3600 * 1000), lt: dayEnd } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)),
    );
    const byId = new Map(staff.map((s) => [s.id, s]));
    const clock: MetricsContext = {
      now,
      off: makeOffDay(policy.weeklyOffDays, holidays),
      shiftOf: (id) => {
        const sh = shiftFor(byId.get(id) ?? null, policy);
        return { start: sh.start, end: sh.end };
      },
    };
    const days = new Map<string, CallDayCounts>();
    // Account CA-00005 holds all the chats; it is not scored.
    const callStaff = staff.filter((s) => s.role === 'call_agent' && !isHoldingAccount(s));
    if (callStaff.length === 0) return { clock, days };
    const targets = await this.targetService.load('call_agent');
    const raws = await this.callMetrics.compute(callStaff.map((s) => s.id), { start: dayStart, end: dayEnd }, clock);
    const people = this.reach ? await this.reach.reachedOfPeople(callStaff, { start: dayStart, end: dayEnd }, now) : new Map<string, { reached: number; total: number }>();
    for (const s of callStaff) {
      const raw = raws.get(s.id)!;
      const cur = probationWeekOn(this.joinedYmd(s), todayYmd);
      const row = cur ? targets.get(targetKey(cur.period, 'jobSeekersOnboarded')) : undefined;
      days.set(s.id, {
        date: todayYmd,
        jobSeekersOnboarded: raw.jobSeekersOnboarded,
        jobSeekerPayments: raw.jsPayStep1 + raw.jsPayStep2 + raw.jsPayStep3,
        businessOnboarded: raw.businessOnboarded,
        businessPayments: raw.bizFirstHire + raw.bizFullAtSelection + raw.bizBalance,
        interviewsHeld: raw.interviewsHeld,
        chatsIn5Percent: pct(raw.chatsFast, raw.chatsTotal),
        missedCallsIn30Percent: pct(raw.missedFast, raw.missedTotal),
        missedPeopleReached: people.get(s.id)?.reached ?? 0,
        missedPeopleTotal: people.get(s.id)?.total ?? 0,
        recordsCompletePercent: pct(raw.recordsDone, raw.recordsTotal),
        recordsOpen: Math.max(0, raw.recordsTotal - raw.recordsDone),
        perDayTarget: row && (row.min !== null || row.max !== null) ? { min: row.min ?? row.max ?? 0, max: row.max ?? row.min ?? 0 } : null,
      });
    }
    return { clock, days };
  }

  private monthOf(month: string | undefined, now: Date = new Date()) {
    if (month !== undefined) {
      const m = /^(\d{4})-(\d{2})$/.exec(month);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new BadRequestException('month must be YYYY-MM');
      return { year: Number(m[1]), month: Number(m[2]), label: month };
    }
    const parts = getCalendarPartsInTimezone(now, DEFAULT_BUSINESS_TIMEZONE);
    return { year: parts.year, month: parts.month, label: `${parts.year}-${String(parts.month).padStart(2, '0')}` };
  }

  // ---------- call agents ----------

  /** His real joining date (`joinedOn`, else when his account was made). */
  private realJoinedYmd(s: StaffRow): string {
    return istYmd(s.joinedOn ?? s.createdAt);
  }

  /** The day his probation weeks count from: the later of joining and the scorecard start (owner, 21 Dec 2026). */
  private joinedYmd(s: StaffRow): string {
    return scorecardStartYmd(this.realJoinedYmd(s));
  }

  /** The window an agent is measured over for the date/month asked. */
  private windowFor(s: StaffRow, a: { weekDate: string; monthAsked: string | null }): Window {
    if (a.monthAsked === null) {
      const w = probationWeekOn(this.joinedYmd(s), a.weekDate);
      if (w) return { period: w.period, label: w.label, startYmd: w.startYmd, endYmd: w.endYmd, start: w.start, end: w.end };
    }
    const m = calendarMonth(a.monthAsked ?? a.weekDate.slice(0, 7));
    return { period: 'month', label: m.label, startYmd: m.startYmd, endYmd: m.endYmd, start: m.start, end: m.end };
  }

  private async callCards(
    staff: StaffRow[],
    a: { weekDate: string; monthAsked: string | null; todayYmd: string; now: Date; fullFor: Set<string>; fullAll: boolean },
  ): Promise<AgentScorecard[]> {
    const policy = await this.pricing.current();
    const targets = await this.targetService.load('call_agent');
    const windows = new Map(staff.map((s) => [s.id, this.windowFor(s, a)]));
    const minStart = new Date(Math.min(...[...windows.values()].map((w) => w.start.getTime()), ...staff.map((s) => probationWeeks(this.joinedYmd(s))[0].start.getTime())));
    const maxEnd = new Date(Math.max(...[...windows.values()].map((w) => w.end.getTime()), ...staff.map((s) => probationWeeks(this.joinedYmd(s))[3].end.getTime())));
    const holidays = new Set(
      (await this.prisma.holiday.findMany({ where: { date: { gte: minStart, lt: maxEnd } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)),
    );
    const off = makeOffDay(policy.weeklyOffDays, holidays);
    const byId = new Map(staff.map((s) => [s.id, s]));
    const ctx: MetricsContext = {
      now: a.now,
      off,
      shiftOf: (id) => {
        const s = byId.get(id);
        const sh = shiftFor(s ?? null, policy);
        return { start: sh.start, end: sh.end };
      },
    };

    // One batch of queries per distinct window.
    const byWindow = new Map<string, { w: Window; ids: string[] }>();
    for (const s of staff) {
      const w = windows.get(s.id)!;
      const key = `${w.start.getTime()}-${w.end.getTime()}`;
      const g = byWindow.get(key) ?? { w, ids: [] };
      g.ids.push(s.id);
      byWindow.set(key, g);
    }
    const raws = new Map<string, RawCallMetrics>();
    for (const g of byWindow.values()) for (const [id, raw] of await this.callMetrics.compute(g.ids, { start: g.w.start, end: g.w.end }, ctx)) raws.set(id, raw);

    const cards: AgentScorecard[] = [];
    for (const s of staff) {
      const w = windows.get(s.id)!;
      const joined = this.joinedYmd(s);
      const built = this.assemble(raws.get(s.id)!, w, targets, off, a.todayYmd);
      const day = probationDay(joined, a.todayYmd);
      const card: AgentScorecard = {
        staffId: s.id,
        code: s.code,
        name: s.name,
        kind: 'call_agent',
        teamLeadId: s.reportsToId,
        metrics: built.cells,
        rank: { position: 0, of: 0, metric: POINTS_METRIC },
        period: w.period,
        periodLabel: w.period === 'month' ? w.label : `${w.label} · ${w.startYmd} to ${w.endYmd}`,
        fromYmd: w.startYmd,
        toYmd: w.endYmd,
        probation: day ? { day: day.day, of: day.of, joinedOn: this.realJoinedYmd(s), startsOn: joined, endsOn: probationEnd(joined) } : null,
        pointsDetail: { value: built.points.total, target: built.pointsTarget, onboardingCapped: built.points.onboardingCapped },
      };
      if (a.fullAll && a.fullFor.has(s.id)) await this.addFullCard(card, s, joined, targets, ctx, a);
      cards.push(card);
    }
    return cards;
  }

  /** The four probation weeks, the pass status and today's progress. */
  private async addFullCard(card: AgentScorecard, s: StaffRow, joined: string, targets: TargetMap, ctx: MetricsContext, a: { todayYmd: string; now: Date }) {
    const weeks = probationWeeks(joined);
    const columns: CallWeekColumn[] = [];
    const summaries: WeekSummary[] = [];
    for (const w of weeks) {
      const window: Window = { period: w.period, label: w.label, startYmd: w.startYmd, endYmd: w.endYmd, start: w.start, end: w.end };
      const raw = (await this.callMetrics.compute([s.id], { start: w.start, end: w.end }, ctx)).get(s.id)!;
      const built = this.assemble(raw, window, targets, ctx.off, a.todayYmd);
      const finished = a.todayYmd > w.endYmd;
      const coaching = w.index <= 2 && finished && built.pointsTarget !== null && built.points.total < built.pointsTarget;
      columns.push({
        period: w.period,
        index: w.index,
        label: w.label,
        startYmd: w.startYmd,
        endYmd: w.endYmd,
        finished,
        current: a.todayYmd >= w.startYmd && a.todayYmd <= addDays(w.endYmd, 1),
        metrics: built.cells.filter((c) => c.key !== POINTS_METRIC).map((c) => ({ key: c.key, value: c.value, target: 'target' in c && c.target ? { min: c.target.min, max: c.target.max } : null, standing: 'standing' in c ? c.standing : 'measure_only', rag: 'rag' in c ? c.rag : null })),
        points: built.points.total,
        pointsTarget: built.pointsTarget,
        coaching,
      });
      const values: WeekSummary['values'] = {};
      for (const c of built.cells) if (c.key !== POINTS_METRIC) values[c.key as keyof WeekSummary['values']] = c.value;
      summaries.push({
        index: w.index,
        values,
        counts: { jobSeekersOnboarded: raw.jobSeekersOnboarded, workingDays: elapsedWorkingDays(w, a.todayYmd, ctx.off), businessOnboarded: raw.businessOnboarded, businessLeads: raw.businessLeads },
        points: built.points.total,
        pointsTarget: built.pointsTarget,
        finished,
      });
    }
    card.weeks = columns;
    card.pass = evaluatePass(summaries, targets);
    const todayRaw = (await this.callMetrics.compute([s.id], { start: istDayStart(a.todayYmd), end: istDayStart(addDays(a.todayYmd, 1)) }, ctx)).get(s.id)!;
    const cur = probationWeekOn(joined, a.todayYmd);
    const row = cur ? targets.get(targetKey(cur.period, 'jobSeekersOnboarded')) : undefined;
    card.today = {
      date: a.todayYmd,
      jobSeekersOnboarded: todayRaw.jobSeekersOnboarded,
      jobSeekerPayments: todayRaw.jsPayStep1 + todayRaw.jsPayStep2 + todayRaw.jsPayStep3,
      businessPayments: todayRaw.bizFirstHire + todayRaw.bizFullAtSelection + todayRaw.bizBalance,
      interviewsHeld: todayRaw.interviewsHeld,
      perDayTarget: row && (row.min !== null || row.max !== null) ? { min: row.min ?? row.max ?? 0, max: row.max ?? row.min ?? 0 } : null,
    };
  }

  /** The 10 cells and the points for one agent over one window. */
  private assemble(raw: RawCallMetrics, w: Window, targets: TargetMap, off: OffDay, todayYmd: string) {
    const workingDays = w.period === 'month'
      ? workingDaysIn(w.startYmd, todayYmd < w.endYmd && todayYmd >= w.startYmd ? todayYmd : w.endYmd, off)
      : elapsedWorkingDays(w, todayYmd, off);
    const valueOf = (key: string): { value: number | null; basis?: number; leads: number } => {
      switch (key) {
        case 'jobSeekersOnboarded': return { value: raw.jobSeekersOnboarded, leads: raw.jsLeads, basis: raw.jsLeads };
        case 'jobSeekerPayments': return { value: raw.jsPayStep1 + raw.jsPayStep2 + raw.jsPayStep3, leads: 0 };
        case 'businessOnboarding': return { value: pct(raw.businessOnboarded, raw.businessLeads), basis: raw.businessLeads, leads: 0 };
        case 'businessPayments': return { value: raw.bizFirstHire + raw.bizFullAtSelection + raw.bizBalance, leads: raw.businessLeads, basis: raw.businessLeads };
        case 'interviewsHeld': return { value: raw.interviewsHeld, leads: 0 };
        case 'joinings': return { value: Math.round(raw.joinings * 10) / 10, leads: 0 };
        case 'chatsIn5': return { value: pct(raw.chatsFast, raw.chatsTotal), basis: raw.chatsTotal, leads: 0 };
        case 'missedCallsIn30': return { value: pct(raw.missedFast, raw.missedTotal), basis: raw.missedTotal, leads: 0 };
        case 'recordsComplete': return { value: pct(raw.recordsDone, raw.recordsTotal), basis: raw.recordsTotal, leads: 0 };
        default: return { value: raw.qualityAvg, basis: raw.qualityBasis, leads: 0 };
      }
    };
    const periodKey = w.period;
    const cells: CallMetricCell[] = CALL_METRICS.map((def: CallMetricDef) => {
      const v = valueOf(def.key);
      const eff = effectiveTarget(def, targets.get(targetKey(periodKey, def.key)), { workingDays, leads: v.leads });
      const j = judge(v.value, eff);
      return {
        key: def.key, n: def.n, label: def.label, unit: def.unit, better: 'higher', per: def.per, gate: def.gate,
        value: v.value, basis: v.basis,
        target: eff ? { min: eff.min, max: eff.max, storedMin: eff.stored.min, storedMax: eff.stored.max, leadCap: eff.leadCap, workingDays: eff.workingDays } : null,
        standing: j.standing, rag: j.rag,
      };
    });
    const pointsTarget = targets.get(targetKey(periodKey, POINTS_METRIC))?.min ?? null;
    const points = computePoints(
      {
        jobSeekersOnboarded: raw.jobSeekersOnboarded, jsPayStep1: raw.jsPayStep1, jsPayStep2: raw.jsPayStep2, jsPayStep3: raw.jsPayStep3,
        businessOnboarded: raw.businessOnboarded, bizFirstHire: raw.bizFirstHire, bizFullAtSelection: raw.bizFullAtSelection, bizBalance: raw.bizBalance,
        interviewsHeld: raw.interviewsHeld, joinings: raw.joinings,
      },
      pointsTarget,
    );
    const pj = judge(points.total, pointsTarget === null ? null : { min: pointsTarget, max: pointsTarget, stored: { min: pointsTarget, max: pointsTarget }, leadCap: null, workingDays: null });
    const pointsCell: CallMetricCell = {
      key: POINTS_METRIC, n: 11, label: POINTS_LABEL, unit: 'count', better: 'higher', per: 'week', gate: false, value: points.total,
      target: pointsTarget === null ? null : { min: pointsTarget, max: pointsTarget, storedMin: pointsTarget, storedMax: pointsTarget, leadCap: null, workingDays: null },
      standing: pj.standing, rag: pj.rag,
    };
    return { cells: [...cells, pointsCell], points, pointsTarget };
  }

  // ---------- field agents ----------

  /** Field agent. A shop is his when he is its account agent, or created it when it has none. */
  private async fieldCard(staffId: string, year: number, month: number, r: { start: Date; end: Date; now: Date }): Promise<ScorecardMetric[]> {
    const inMonth = { gte: r.start, lt: r.end };
    const base = await this.fieldMetrics.getFieldAgentMetrics(staffId, year, month, undefined, r.now);
    const shops = await this.prisma.business.findMany({
      where: { OR: [{ accountAgentId: staffId }, { accountAgentId: null, leadCreatedByStaffId: staffId }] },
      select: { id: true },
    });
    const shopIds = shops.map((s) => s.id);
    let newPaying = 0;
    const paying = new Set<string>();
    if (shopIds.length > 0) {
      const payments = await this.prisma.payment.findMany({
        where: { businessId: { in: shopIds }, type: { in: SHOP_PAYMENT_TYPES }, status: { in: PAID } },
        select: { businessId: true, confirmedAt: true, paidAt: true, createdAt: true },
      });
      const firstPaid = new Map<string, number>();
      for (const p of payments) {
        const at = (p.confirmedAt ?? p.paidAt ?? p.createdAt).getTime();
        if (at < r.now.getTime()) paying.add(p.businessId!);
        firstPaid.set(p.businessId!, Math.min(firstPaid.get(p.businessId!) ?? Infinity, at));
      }
      newPaying = [...firstPaid.values()].filter((t) => t >= r.start.getTime() && t < r.end.getTime()).length;
    }
    const confirmedAtPaying = paying.size > 0
      ? await this.prisma.vacancy.count({ where: { businessId: { in: [...paying] }, confirmedAt: inMonth } })
      : 0;
    const refunds = shopIds.length > 0
      ? await this.prisma.payment.count({ where: { businessId: { in: shopIds }, type: 'refund', refundKind: 'first_hire_unfilled', status: { in: [...LIVE_REFUND_STATUSES] }, createdAt: inMonth } })
      : 0;
    const partners = await this.prisma.referral.count({
      where: { registeredByStaffId: staffId, jobSeekers: { some: { createdAt: inMonth } } },
    });
    return [
      { key: 'placementsClosed', label: 'Placements closed', unit: 'count', better: 'higher', value: base.metrics.placementsClosed },
      { key: 'newPayingShops', label: 'New paying shops', unit: 'count', better: 'higher', value: newPaying },
      { key: 'confirmedVacanciesAtPayingShops', label: 'Confirmed vacancies at paying shops', unit: 'count', better: 'higher', value: confirmedAtPaying },
      { key: 'shopFirstHireRefunds', label: 'Shop ₹499 refunds', unit: 'count', better: 'lower', value: refunds },
      { key: 'repeatShops', label: 'Repeat shops', unit: 'count', better: 'higher', value: base.metrics.repeatBusinesses },
      { key: 'activeReferralPartners', label: 'Active referral partners', unit: 'count', better: 'higher', value: partners },
      { key: 'replacementsInside15Days', label: 'Replacements within 15 days', unit: 'count', better: 'higher', value: base.metrics.replacementsSecuredInside15Days },
    ];
  }
}

/** Team totals: counts add up; a percent, minutes or score is the average of the agents who have one. */
export function totalsOf(cards: AgentScorecard[]): NonNullable<ScorecardAnswer['totals']> {
  const kinds: ScorecardKind[] = ['call_agent', 'field'];
  return kinds
    .map((kind) => {
      const group = cards.filter((c) => c.kind === kind);
      if (group.length === 0) return null;
      const metrics = group[0].metrics.map((m) => {
        const values = group.map((c) => c.metrics.find((x) => x.key === m.key)?.value).filter((v): v is number => typeof v === 'number');
        const value = values.length === 0 ? null : m.unit === 'count' ? values.reduce((a, b) => a + b, 0) : Math.round(values.reduce((a, b) => a + b, 0) / values.length);
        return { key: m.key, label: m.label, unit: m.unit, better: m.better, value };
      });
      return { kind, agents: group.length, metrics };
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);
}
