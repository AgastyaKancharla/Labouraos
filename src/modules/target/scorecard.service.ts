import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { DEFAULT_BUSINESS_TIMEZONE, getCalendarPartsInTimezone, getPeriodBoundaries } from '../../common/time/period-boundary';
import { LIVE_REFUND_STATUSES } from '../../common/money/current-guarantee-refund';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';
import { PricingService } from '../pricing/pricing.service';
import { CallAgentMetricsService } from './call-agent-metrics.service';
import { FieldAgentMetricsService } from './field-agent-metrics.service';

/**
 * Agent scorecards (owner, 19 Dec 2026: the metrics finalised on 11 Dec, "build them as written"). Month 1 is measure
 * only: no target, no pass or fail, nothing here changes pay or status. Every figure comes from records; nothing is typed
 * by an agent. Finance never sees them; a Manager sees no rupee figure (there is none here).
 *
 * Three scorecards, by the agent's work:
 * - Call agent 1, job seeker calls (`StaffProfile.callTrack` job_seeker, or not set): job seekers activated (owner,
 *   19 Dec 2026: "activated the moment we save his details"), speed to first reply, sign-ups in wanted trades, refund rate,
 *   lost to 3 hits, call quality.
 * - Call agent 2, the matchmaker (callTrack business): interviews confirmed, show-up rate, placements joined and paid,
 *   people near refund, fee paid within 24 hours, call quality.
 * - Field agent: placements closed, new paying shops, confirmed vacancies at paying shops, shop ₹499 refunds, repeat shops,
 *   active referral partners, replacements inside 15 days.
 */
export type ScorecardKind = 'call_supply' | 'call_matchmaker' | 'field';
export type MetricUnit = 'count' | 'percent' | 'minutes' | 'score';

export interface ScorecardMetric {
  key: string;
  label: string;
  unit: MetricUnit;
  better: 'higher' | 'lower';
  /** Null: nothing to measure yet this month (e.g. no audited call). */
  value: number | null;
  /** How many records the figure rests on (a % of 2 means little). */
  basis?: number;
}

export interface AgentScorecard {
  staffId: string;
  code: string;
  name: string;
  kind: ScorecardKind;
  teamLeadId: string | null;
  metrics: ScorecardMetric[];
  /** Place in his own team on the main metric (1 = first), among agents with the same scorecard. */
  rank: { position: number; of: number; metric: string };
}

export interface ScorecardAnswer {
  month: string;
  measureOnly: true;
  scope: 'self' | 'team' | 'tree' | 'all';
  agents: AgentScorecard[];
  /** For agents: the team ranking on the main metric (names and that one figure only). */
  ranking?: Array<{ position: number; name: string; value: number | null; me: boolean }>;
  /** Team Lead and above: one total row per scorecard kind over the agents shown. */
  totals?: Array<{ kind: ScorecardKind; agents: number; metrics: ScorecardMetric[] }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PAID = ['succeeded', 'completed'];
const SHOP_PAYMENT_TYPES = ['first_hire_fee', 'placement_fee'];
const ACCEPTED_INTERVIEW = ['confirmed', 'completed', 'no_show', 'no_result', 'rescheduled'];
const MAIN_METRIC: Record<ScorecardKind, string> = {
  call_supply: 'jobSeekersActivated',
  call_matchmaker: 'placementsJoinedPaid',
  field: 'placementsClosed',
};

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

@Injectable()
export class ScorecardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly callMetrics: CallAgentMetricsService,
    private readonly fieldMetrics: FieldAgentMetricsService,
  ) {}

  async forViewer(actor: JwtPayload, query: { month?: string; staffId?: string }, now: Date = new Date()): Promise<ScorecardAnswer> {
    if (!['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('Scorecards are for agents, Team Leads, Managers and the CEO');
    }
    const { year, month, label } = this.monthOf(query.month, now);
    const period = getPeriodBoundaries(year, month, DEFAULT_BUSINESS_TIMEZONE);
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

    const staff = await this.prisma.staff.findMany({
      where: { id: { in: ids }, status: 'active', role: { in: ['call_agent', 'field_agent'] }, ...NOT_OWNER_ACCOUNT },
      select: { id: true, code: true, name: true, role: true, reportsToId: true },
      orderBy: { code: 'asc' },
    });
    const tracks = new Map(
      (await this.prisma.staffProfile.findMany({ where: { staffId: { in: staff.map((s) => s.id) } }, select: { staffId: true, callTrack: true } }))
        .map((p) => [p.staffId, p.callTrack]),
    );
    const cards: AgentScorecard[] = [];
    for (const s of staff) {
      const kind: ScorecardKind = s.role === 'field_agent' ? 'field' : tracks.get(s.id) === 'business' ? 'call_matchmaker' : 'call_supply';
      const metrics = kind === 'field' ? await this.fieldCard(s.id, year, month, range)
        : kind === 'call_matchmaker' ? await this.matchmakerCard(s.id, range)
        : await this.supplyCard(s.id, year, month, range);
      cards.push({ staffId: s.id, code: s.code, name: s.name, kind, teamLeadId: s.reportsToId, metrics, rank: { position: 0, of: 0, metric: MAIN_METRIC[kind] } });
    }
    // Ranks inside each team (same boss) and scorecard kind, on the main metric.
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

    if (scope === 'self') {
      const mine = cards.find((c) => c.staffId === peersOf);
      if (!mine) throw new NotFoundException('No scorecard for you yet');
      const team = cards.filter((c) => c.kind === mine.kind && c.teamLeadId === mine.teamLeadId).sort((a, b) => a.rank.position - b.rank.position);
      return {
        month: label,
        measureOnly: true,
        scope,
        agents: [mine],
        // Owner, 19 Dec 2026: agents see the team ranking: names and the main figure only, never a teammate's other numbers.
        ranking: team.map((c) => ({ position: c.rank.position, name: c.name, value: c.metrics.find((m) => m.key === c.rank.metric)?.value ?? null, me: c.staffId === mine.staffId })),
      };
    }
    const shown = query.staffId ? cards.filter((c) => c.staffId === query.staffId) : cards;
    return { month: label, measureOnly: true, scope, agents: shown, totals: totalsOf(shown) };
  }

  private monthOf(month: string | undefined, now: Date) {
    if (month !== undefined) {
      const m = /^(\d{4})-(\d{2})$/.exec(month);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new BadRequestException('month must be YYYY-MM');
      return { year: Number(m[1]), month: Number(m[2]), label: month };
    }
    const parts = getCalendarPartsInTimezone(now, DEFAULT_BUSINESS_TIMEZONE);
    return { year: parts.year, month: parts.month, label: `${parts.year}-${String(parts.month).padStart(2, '0')}` };
  }

  /** Call agent 1, job seeker calls. */
  private async supplyCard(staffId: string, year: number, month: number, r: { start: Date; end: Date; now: Date }): Promise<ScorecardMetric[]> {
    const inMonth = { gte: r.start, lt: r.end };
    // Owner, 19 Dec 2026: a job seeker counts as activated the moment his details are saved.
    const saved = await this.prisma.jobSeeker.findMany({
      where: { registeredByStaffId: staffId, createdAt: inMonth },
      select: { id: true, createdAt: true, trades: { where: { isPrimary: true }, select: { trade: true } } },
    });
    // Speed to first reply: a WhatsApp chat handed to him → his first message in it; a missed call handed to him → his first call back.
    const waits: number[] = [];
    const chats = await this.prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: staffId, assignedAt: inMonth },
      select: { id: true, assignedAt: true },
    });
    for (const c of chats) {
      const first = await this.prisma.whatsAppMessage.findFirst({
        where: { conversationId: c.id, direction: 'out', sentByStaffId: staffId, createdAt: { gte: c.assignedAt! } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      if (first) waits.push((first.createdAt.getTime() - c.assignedAt!.getTime()) / 60_000);
    }
    const missed = await this.prisma.callbackTask.findMany({
      where: { assignedToStaffId: staffId, assignedAt: inMonth, firstAttemptAt: { not: null } },
      select: { assignedAt: true, firstAttemptAt: true },
    });
    for (const t of missed) waits.push(Math.max(0, (t.firstAttemptAt!.getTime() - t.assignedAt!.getTime()) / 60_000));
    const speed = median(waits);
    // Sign-ups in wanted trades: the primary trade had a vacancy open when he was saved.
    let wanted = 0;
    for (const js of saved) {
      const trade = js.trades[0]?.trade;
      if (!trade) continue;
      // Review on #493: the vacancy must have been open AT that time (its status history), not open now.
      const open = await this.openTradeVacancyAt(trade, js.createdAt);
      if (open) wanted += 1;
    }
    const refund = await this.callMetrics.getCallAgentMetrics(staffId, year, month, undefined, r.now);
    // Lost to 3 hits: his job seekers whose third hit (not reversed) came this month.
    const hit3 = await this.prisma.jobSeeker.findMany({
      where: { registeredByStaffId: staffId, hitCount: { gte: 3 } },
      select: { hits: { where: { reversedAt: null, supersededAt: null }, orderBy: { recordedAt: 'asc' }, select: { recordedAt: true } } },
    });
    const lost = hit3.filter((js) => {
      const third = js.hits[2]?.recordedAt;
      return third && third >= r.start && third < r.end;
    }).length;
    return [
      { key: 'jobSeekersActivated', label: 'Job seekers activated', unit: 'count', better: 'higher', value: saved.length },
      { key: 'speedToFirstReply', label: 'Speed to first reply (minutes)', unit: 'minutes', better: 'lower', value: speed === null ? null : Math.round(speed), basis: waits.length },
      { key: 'wantedTradeSignups', label: 'Sign-ups in wanted trades', unit: 'percent', better: 'higher', value: percent(wanted, saved.length), basis: saved.length },
      { key: 'refundRate', label: 'Refund rate', unit: 'percent', better: 'lower', value: refund.metrics.refundRate === null ? null : Math.round(refund.metrics.refundRate * 100), basis: refund.details.refundRate.maturedCount },
      { key: 'lostToThreeHits', label: 'Lost to 3 hits', unit: 'count', better: 'lower', value: lost },
      await this.quality(staffId, r),
    ];
  }

  /** Call agent 2, the matchmaker: credit through the interviews he booked. */
  private async matchmakerCard(staffId: string, r: { start: Date; end: Date; now: Date }): Promise<ScorecardMetric[]> {
    const inMonth = { gte: r.start, lt: r.end };
    const confirmed = await this.prisma.interview.count({
      where: { proposedByStaffId: staffId, candidateRespondedAt: inMonth, status: { in: ACCEPTED_INTERVIEW } },
    });
    // Show-up: interviews of his this month whose slot is over and whose outcome is known (turned up or no-show).
    const held = await this.prisma.interview.findMany({
      where: { proposedByStaffId: staffId, slotStartsAt: { gte: r.start, lt: r.end < r.now ? r.end : r.now }, status: { in: ['completed', 'no_show'] } },
      select: { status: true },
    });
    const showed = held.filter((i) => i.status === 'completed').length;
    const placements = await this.prisma.placement.findMany({
      where: { interview: { proposedByStaffId: staffId }, status: { not: 'cancelled' } },
      select: { joinedDate: true, paidAt: true, selectedAt: true, firstHireCreditPaise: true },
    });
    const covered = (p: { paidAt: Date | null; firstHireCreditPaise: number }) => p.paidAt !== null || p.firstHireCreditPaise > 0;
    const joinedPaid = placements.filter((p) => p.joinedDate && p.joinedDate >= r.start && p.joinedDate < r.end && covered(p)).length;
    // Fee within 24 hours: selections this month that are at least 24 hours old (or already paid).
    const selections = placements.filter((p) => p.selectedAt && p.selectedAt >= r.start && p.selectedAt < r.end);
    const judged = selections.filter((p) => covered(p) || r.now.getTime() - p.selectedAt!.getTime() >= DAY_MS);
    const fast = judged.filter((p) => p.firstHireCreditPaise > 0 || (p.paidAt !== null && p.paidAt.getTime() - p.selectedAt!.getTime() <= DAY_MS)).length;
    // People near refund: job seekers he booked interviews for, in their 30 days, inside the refund warning window, not placed.
    const policy = await this.pricing.current();
    const windowDays = policy.refundPriorityWindowDays;
    const guaranteeMs = policy.jobSeekerGuaranteeDays * DAY_MS;
    const atRisk = await this.prisma.jobSeeker.count({
      where: {
        status: 'active',
        guaranteeStartsAt: { not: null, lte: new Date(r.now.getTime() - guaranteeMs + windowDays * DAY_MS), gt: new Date(r.now.getTime() - guaranteeMs) },
        interviews: { some: { proposedByStaffId: staffId } },
      },
    });
    return [
      { key: 'interviewsConfirmed', label: 'Interviews confirmed', unit: 'count', better: 'higher', value: confirmed },
      { key: 'showUpRate', label: 'Show-up rate', unit: 'percent', better: 'higher', value: percent(showed, held.length), basis: held.length },
      { key: 'placementsJoinedPaid', label: 'Placements joined and paid', unit: 'count', better: 'higher', value: joinedPaid },
      { key: 'peopleNearRefund', label: 'People near refund', unit: 'count', better: 'lower', value: atRisk },
      { key: 'feePaidWithin24h', label: 'Fee paid within 24 hours', unit: 'percent', better: 'higher', value: percent(fast, judged.length), basis: judged.length },
      await this.quality(staffId, r),
    ];
  }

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

  /** Was a vacancy of this trade open at that moment? Its status then is the last status change up to that moment, else the
   * "from" of its first later change, else its status now (never changed). */
  private async openTradeVacancyAt(trade: string, at: Date): Promise<boolean> {
    const vacancies = await this.prisma.vacancy.findMany({
      where: { tradeSkill: { equals: trade, mode: 'insensitive' }, createdAt: { lte: at } },
      select: { id: true, status: true },
    });
    if (vacancies.length === 0) return false;
    const history = await this.prisma.statusHistory.findMany({
      where: { subjectType: 'vacancy', subjectId: { in: vacancies.map((v) => v.id) } },
      orderBy: { changedAt: 'asc' },
      select: { subjectId: true, fromStatus: true, toStatus: true, changedAt: true },
    });
    return vacancies.some((v) => {
      const rows = history.filter((h) => h.subjectId === v.id);
      const before = rows.filter((h) => h.changedAt <= at);
      const then = before.length > 0 ? before[before.length - 1].toStatus : rows.length > 0 ? rows[0].fromStatus : v.status;
      return then === 'open';
    });
  }

  /** Call quality: his audits done this month (a critical fail is 0). */
  private async quality(staffId: string, r: { start: Date; end: Date }): Promise<ScorecardMetric> {
    const audits = await this.prisma.callQualityScore.findMany({
      where: { staffId, createdAt: { gte: r.start, lt: r.end } },
      select: { score: true, criticalFails: true },
    });
    return { key: 'callQuality', label: 'Call quality', unit: 'score', better: 'higher', value: auditAverage(audits), basis: audits.length };
  }
}

/** Team totals: counts add up; a percent, minutes or score is the average of the agents who have one. */
export function totalsOf(cards: AgentScorecard[]): NonNullable<ScorecardAnswer['totals']> {
  const kinds: ScorecardKind[] = ['call_supply', 'call_matchmaker', 'field'];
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
