import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceDaysService, DayRow } from '../attendance/attendance-days.service';
import { AttendanceReportsService } from '../attendance/attendance-reports.service';
import { DAY_MS, DateRange, istDayKey, percent } from '../ceo-portal/ceo-common';
import { paceFor } from '../ceo-portal/ceo-team.service';
import { Forecast, MonthWindow, forecast, monthOf, monthWeeks, monthWindow, outOfHundred, outOfTen } from './manager-common';
import { ManagerTree, ManagerTreeService, WorkCounts } from './manager-tree.service';
import { CompanyPlanService, PLAN_METRICS, PlanMetricKey, PlanValues, emptyPlan, sumOrNull, valuesOf } from '../company-plan/company-plan.service';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';
import { creditedTo, paidAndIdCheckedIn } from '../target/work-credit';
import { FlagEscalationService } from '../requests/flag-escalation.service';
import { ScorecardService } from '../target/scorecard.service';

/** IST calendar day of an instant, as the Date value an @db.Date column holds. */
export function dbDate(instant: Date): Date {
  return new Date(`${istDayKey(instant)}T00:00:00.000Z`);
}

/** The plan metrics on Home and Plan vs actual. Only three have a stored target (guide, Monthly targets). */
export type PlanMetric = 'placed' | 'paid' | 'leftWithin30' | 'businessesSignedUp' | 'vacancies' | 'interviewsDone' | 'registered';

export const PLAN_LABELS: Record<PlanMetric, { label: string; hint: string }> = {
  placed: { label: 'People placed in jobs', hint: 'Joined the job · each one earns a placement fee' },
  // 14 Dec 2026 (QA, BUG-MGR-01): this hint is served only to the Manager portal, which never sees
  // money (AGENTS.md §7); a literal rupee figure here used to come back from the Manager answer as
  // "₹ (hidden)" once the money-visibility interceptor hid it. Word it with no rupee figure at all.
  paid: { label: 'Paid and ID checked', hint: 'Paid the registration fee and the ID check passed (the 30 days started), for the agent each job seeker belongs to' },
  leftWithin30: { label: 'Placed people who left within 30 days', hint: 'Each one can mean a free replacement or a refund' },
  businessesSignedUp: { label: 'Businesses signed up', hint: 'Owner confirmed by OTP' },
  vacancies: { label: 'New job openings added', hint: 'Vacancies businesses gave us' },
  interviewsDone: { label: 'Interviews done', hint: 'Job seeker met the owner' },
  registered: { label: 'Job seekers registered', hint: 'Profile made by an agent' },
};

/** A target for every plan metric (null = no target). */
export type PlanTargets = PlanValues;

/** Where a metric's target comes from (MG-Home, MG-Plan footnote). */
export type PlanSource = 'team_split' | 'company_plan' | 'agent_targets' | null;

export interface PlanRow extends Forecast {
  metric: PlanMetric;
  label: string;
  hint: string;
  lowerIsBetter: boolean;
}

export interface AttendanceTotals {
  people: number;
  workedDays: number;
  expectedDays: number;
  percent: number | null;
  lateLogins: number;
  lateMinutes: number;
  lostSeconds: number;
  productionSeconds: number;
}


/** Hours lost on a day: shortfall not made up, plus idle time. */
/**
 * A week's share of a monthly target: target × days ÷ days in the month, rounded — but never 0
 * when the month has a target (5 Dec, Manager plan S8: a monthly 2 used to give a weekly 0 that
 * read "Reached" with nothing done). No target stays null.
 */
export function weekShare(target: number | null, days: number, daysInMonth: number): number | null {
  if (target === null) return null;
  if (target <= 0) return 0;
  return Math.max(1, Math.round((target * days) / daysInMonth));
}

/**
 * Monday-to-Sunday weeks (IST), newest last, the last one being the week `end` falls in
 * (so far, up to `end`) — the same weeks as the kept Monday reports (5 Dec, browser test B2:
 * live rows were rolling 7-day windows ending today).
 */
export function mondayWeeks(from: Date, end: Date, max = 12): Array<{ start: string; from: Date; to: Date }> {
  const mondayKey = (d: Date) => {
    const key = istDayKey(d);
    const day = new Date(`${key}T00:00:00.000Z`);
    return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
  };
  const ist = (key: string) => new Date(new Date(`${key}T00:00:00.000Z`).getTime() - 5.5 * 3600 * 1000);
  const first = ist(mondayKey(from)).getTime();
  const last = ist(mondayKey(end)).getTime();
  const out: Array<{ start: string; from: Date; to: Date }> = [];
  for (let t = last; t >= first && out.length < max; t -= 7 * DAY_MS) {
    const weekFrom = new Date(t);
    const weekTo = new Date(Math.min(t + 7 * DAY_MS - 1, end.getTime()));
    out.unshift({ start: new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10), from: weekFrom, to: weekTo });
  }
  return out;
}

/** Signed in today (working now, or logged out since): what "At work" means on every Manager screen. */
export function cameToWork(status: string | null | undefined): boolean {
  return Boolean(status) && !['not_logged_in', 'on_leave'].includes(status as string);
}

export function lostSeconds(d: Pick<DayRow, 'shortfallSeconds' | 'makeUpSeconds' | 'idleSeconds'>): number {
  return Math.max(0, d.shortfallSeconds - d.makeUpSeconds) + d.idleSeconds;
}

/**
 * Plan vs actual for a Manager's tree (designs MG-Home, MG-Plan, MG-Reports):
 * the month's targets, done so far, still to do, per day, where we end at
 * this speed and "Will we make it?" — in counts, never rupees (guide,
 * "Manager home — Key numbers"). The plan is the sum of the agents' monthly
 * targets the CEO and Managers set (the Target table); metrics without a
 * stored target show what was done with no target.
 */
@Injectable()
export class ManagerPlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tree: ManagerTreeService,
    private readonly days: AttendanceDaysService,
    private readonly reports: AttendanceReportsService,
    private readonly plans: CompanyPlanService,
    private readonly escalation: FlagEscalationService,
    private readonly scorecards: ScorecardService,
  ) {}

  /** The sum of these people's agent targets (paid, vacancies, placed, repeat businesses). */
  async targetsFor(ids: string[], m: Pick<MonthWindow, 'year' | 'month'>): Promise<PlanTargets> {
    return this.plans.agentSums(ids, m.year, m.month);
  }

  /**
   * One team's targets: the Manager's split of the CEO's plan where it is set,
   * otherwise the sum of the team's agent targets.
   */
  async teamTargets(leadId: string, ids: string[], m: Pick<MonthWindow, 'year' | 'month'>): Promise<PlanTargets> {
    const [split, agents] = await Promise.all([this.plans.teamPlans(m.year, m.month, [leadId]), this.targetsFor(ids, m)]);
    const values = valuesOf(split[0]);
    const out = emptyPlan();
    for (const key of PLAN_METRICS) out[key] = values[key] ?? agents[key];
    return out;
  }

  /**
   * The targets for a Manager's whole tree, per metric:
   * 1. the teams' split of the CEO's plan, when the Manager has split that metric
   *    (a team without a split number counts its agents' targets);
   * 2. else the CEO's plan itself, when the Manager's teams are the whole company;
   * 3. else the sum of the agents' targets.
   */
  async treeTargets(tree: ManagerTree, m: Pick<MonthWindow, 'year' | 'month'>): Promise<{ targets: PlanTargets; source: Record<PlanMetricKey, PlanSource> }> {
    const leadIds = tree.leads.map((l) => l.id);
    const [company, splits, allLeads, treeAgents] = await Promise.all([
      this.plans.company(m.year, m.month),
      leadIds.length ? this.plans.teamPlans(m.year, m.month, leadIds) : Promise.resolve([]),
      this.prisma.staff.count({ where: { role: 'team_lead', status: { not: 'deactivated' } } }),
      this.targetsFor(tree.ids, m),
    ]);
    const teamAgents = new Map<string, PlanValues>();
    for (const lead of tree.leads) teamAgents.set(lead.id, await this.targetsFor(this.tree.teamIds(tree, lead.id), m));
    const plan = company ? valuesOf(company) : null;
    const wholeCompany = leadIds.length > 0 && allLeads === leadIds.length;
    const targets = emptyPlan();
    const source = {} as Record<PlanMetricKey, PlanSource>;
    for (const key of PLAN_METRICS) {
      const split = tree.leads.map((l) => valuesOf(splits.find((x) => x.teamLeadId === l.id))[key]);
      if (split.some((v) => typeof v === 'number')) {
        targets[key] = sumOrNull(tree.leads.map((l, i) => split[i] ?? teamAgents.get(l.id)?.[key] ?? null));
        source[key] = 'team_split';
      } else if (wholeCompany && typeof plan?.[key] === 'number') {
        targets[key] = plan[key];
        source[key] = 'company_plan';
      } else {
        targets[key] = treeAgents[key];
        source[key] = treeAgents[key] === null ? null : 'agent_targets';
      }
    }
    return { targets, source };
  }

  planRows(counts: WorkCounts, targets: PlanTargets, m: MonthWindow): { bringMoney: PlanRow[]; leadToMoney: PlanRow[] } {
    const row = (metric: PlanMetric, done: number, target: number | null, lowerIsBetter = false): PlanRow => ({
      metric,
      ...PLAN_LABELS[metric],
      lowerIsBetter,
      ...forecast(done, target, m, lowerIsBetter),
    });
    return {
      bringMoney: [row('placed', counts.placed, targets.placed), row('paid', counts.paid, targets.paid), row('leftWithin30', counts.leftWithin30, targets.leftWithin30, true)],
      leadToMoney: [
        row('businessesSignedUp', counts.businessesSignedUp, targets.businessesSignedUp),
        row('vacancies', counts.vacancies, targets.vacancies),
        row('interviewsDone', counts.interviewsDone, targets.interviewsDone),
        row('registered', counts.registered, targets.registered),
      ],
    };
  }

  async attendanceTotals(ids: string[], from: Date, to: Date, now: Date): Promise<AttendanceTotals> {
    const today = dbDate(now);
    const end = dbDate(to).getTime() > today.getTime() ? today : dbDate(to);
    // Owner accounts have no attendance (owner decision 14 Nov).
    ids = ids.length ? (await this.prisma.staff.findMany({ where: { id: { in: ids }, ...NOT_OWNER_ACCOUNT }, select: { id: true } })).map((s) => s.id) : ids;
    const totals: AttendanceTotals = { people: ids.length, workedDays: 0, expectedDays: 0, percent: null, lateLogins: 0, lateMinutes: 0, lostSeconds: 0, productionSeconds: 0 };
    if (dbDate(from).getTime() > end.getTime()) return totals;
    for (const id of ids) {
      const rows = await this.days.rowsBetween(id, dbDate(from), end);
      for (const d of rows) {
        // A day with a half day of leave is half an expected day (owner decision 12 Nov).
        const share = d.leaveHalf && d.leaveKind ? 0.5 : 1;
        if (share === 0.5 || !['holiday', 'weekly_off', 'leave'].includes(d.dayType)) totals.expectedDays += share;
        if (d.loginAt) totals.workedDays += share;
        if (d.lateMinutes > 0) {
          totals.lateLogins += 1;
          totals.lateMinutes += d.lateMinutes;
        }
        totals.lostSeconds += lostSeconds(d);
        totals.productionSeconds += d.productionSeconds;
      }
    }
    totals.percent = totals.expectedDays ? Math.min(100, percent(totals.workedDays, totals.expectedDays)) : null;
    return totals;
  }

  /** MG-Home and MG-Plan: plan vs actual for the whole tree, each team and each week, plus where people are lost. */
  async overview(actor: { id: string; role: string }, range: DateRange, now: Date) {
    const tree = await this.tree.load(actor.id);
    const m = monthWindow(range.to, now);
    const monthRange = { from: m.from, to: now.getTime() < m.to.getTime() ? now : m.to };
    const [counts, planned, periodCounts] = await Promise.all([
      // Progress against the targets: owner accounts left out (owner decision 14 Nov).
      this.tree.counts(tree.trackedIds, monthRange),
      this.treeTargets(tree, m),
      this.tree.counts(tree.ids, range),
    ]);
    const targets = planned.targets;
    const { bringMoney, leadToMoney } = this.planRows(counts, targets, m);
    const withTarget = [...bringMoney, ...leadToMoney].filter((r) => r.verdict !== 'no_target');
    const shortRows = withTarget.filter((r) => r.verdict === 'short').sort((a, b) => (a.extra ?? 0) / (a.target || 1) - (b.extra ?? 0) / (b.target || 1));
    const gap = shortRows[0] ?? null;

    const byTeam = [];
    const live = await this.reports.liveBoard(actor);
    const liveById = new Map(live.people.map((p) => [p.staff.id, p]));
    for (const lead of tree.leads) {
      const ids = this.tree.teamIds(tree, lead.id);
      const tracked = this.tree.trackedTeamIds(tree, lead.id);
      const [c, t] = await Promise.all([this.tree.counts(tracked, monthRange), this.teamTargets(lead.id, tracked, m)]);
      // 5 Dec (Manager plan S3): "At work" = signed in today (also if logged out since), as on Attendance.
      const atWork = ids.filter((id) => cameToWork(liveById.get(id)?.status)).length;
      byTeam.push({
        teamLeadId: lead.id,
        team: lead.team,
        teamLead: lead.name,
        people: ids.length,
        atWork,
        rows: [
          { metric: 'placed' as const, label: 'People placed', ...forecast(c.placed, t.placed, m) },
          { metric: 'paid' as const, label: 'Paid and ID checked', ...forecast(c.paid, t.paid, m) },
          { metric: 'businessesSignedUp' as const, label: 'Businesses signed up', ...forecast(c.businessesSignedUp, t.businessesSignedUp, m) },
        ],
      });
    }

    const byWeek = [];
    for (const w of monthWeeks(m, now)) {
      const c = await this.tree.counts(tree.trackedIds, { from: w.from, to: w.to });
      const share = (target: number | null) => weekShare(target, Math.min(7, m.daysInMonth - Math.round((w.from.getTime() - m.from.getTime()) / DAY_MS)), m.daysInMonth);
      byWeek.push({
        label: w.label,
        soFar: w.soFar,
        registered: { done: c.registered, target: share(targets.registered) },
        paid: { done: c.paid, target: share(targets.paid) },
        businessesSignedUp: { done: c.businessesSignedUp, target: share(targets.businessesSignedUp) },
        placed: { done: c.placed, target: share(targets.placed) },
      });
    }

    // Where we lose people: each step "out of 100", over the selected period.
    const paidIds = await this.prisma.jobSeeker.findMany({
      // 5 Dec: "paid and ID checked", for the agent each job seeker belongs to (work-credit.ts).
      where: { AND: [creditedTo(tree.ids.length ? tree.ids : ['-']), paidAndIdCheckedIn({ gte: range.from, lte: range.to })] },
      select: { id: true },
    });
    const withInterview = paidIds.length
      ? await this.prisma.interview.findMany({ where: { jobSeekerId: { in: paidIds.map((p) => p.id) } }, distinct: ['jobSeekerId'], select: { jobSeekerId: true } })
      : [];
    const joinedLongAgo = await this.prisma.placement.findMany({
      where: {
        createdByStaffId: { in: tree.ids },
        joinedDate: { gte: new Date(range.from.getTime() - 30 * DAY_MS), lte: new Date(now.getTime() - 30 * DAY_MS) },
      },
      select: { joinedDate: true, dropoutReportedAt: true },
    });
    const stayed = joinedLongAgo.filter((p) => !p.dropoutReportedAt || (p.joinedDate && p.dropoutReportedAt.getTime() - p.joinedDate.getTime() > 30 * DAY_MS)).length;
    const stuckLinks = await this.prisma.jobSeeker.count({
      where: { registeredByStaffId: { in: tree.ids.length ? tree.ids : ['-'] }, status: { in: ['lead', 'consented'] }, paymentReceivedAt: null, anonymisedAt: null, createdAt: { lte: new Date(now.getTime() - DAY_MS), gte: new Date(now.getTime() - 30 * DAY_MS) } },
    });
    const losses = [
      // 14 Dec 2026 (QA BUG-MGR-02): of those registered in the period, how many of THAT SAME
      // cohort have since paid (registeredAndPaid) — never periodCounts.paid, an independent cohort
      // by guaranteeStartsAt that is not bounded by periodCounts.registered (it used to read "125 in 100").
      { step: 'Registered → paid the registration fee', now: outOfHundred(periodCounts.registeredAndPaid, periodCounts.registered), why: stuckLinks ? `${stuckLinks} registration links stuck over 24 h` : null },
      { step: 'Paid → had an interview', now: outOfHundred(withInterview.length, paidIds.length), why: null },
      { step: 'Interview → got the job', now: outOfHundred(periodCounts.offered, periodCounts.interviewsDone), why: null },
      { step: 'Got the job → still working after 30 days', now: outOfHundred(stayed, joinedLongAgo.length), why: null },
    ];

    const rates = [
      // Same cohort fix as losses[0] above: registeredAndPaid is a subset of registered, so this is
      // never more than 10 out of 10 (QA BUG-MGR-02, 14 Dec 2026).
      { key: 'registerToPay', label: 'Out of every 10 who register, how many pay', now: outOfTen(periodCounts.registeredAndPaid, periodCounts.registered), unit: 'out_of_10' },
      { key: 'interviewToJob', label: 'Out of every 10 interviews, how many get the job', now: outOfTen(periodCounts.offered, periodCounts.interviewsDone), unit: 'out_of_10' },
      { key: 'openingsFilled', label: 'Out of every 10 job openings we closed, how many we filled', now: outOfTen(periodCounts.vacanciesFilled, periodCounts.vacanciesClosed), unit: 'out_of_10' },
      { key: 'daysToFill', label: 'Days to fill a job opening', now: periodCounts.daysToFill, unit: 'days' },
    ];

    // 5 Dec (Manager browser test S16): a period across two or more months gets its own plan line —
    // each month's plan, for the days of the period in that month, added up — next to the work done
    // in the period. The month card above stays the end month's.
    const periodPlan = await this.periodPlan(tree, range, now, periodCounts);

    // Attendance today, for the Home tiles.
    const todayTotals = await this.attendanceTotals(tree.ids, now, now, now);
    const statuses = live.people.map((p) => p.status);
    const attendanceToday = {
      people: live.people.length,
      // 5 Dec (Manager plan S3): signed in today, as Attendance › Today counts it; "workingNow" is the live number.
      atWork: statuses.filter((s) => cameToWork(s)).length,
      workingNow: statuses.filter((s) => !['not_logged_in', 'logged_out', 'on_leave'].includes(s)).length,
      lateLogins: live.people.filter((p) => p.lateMinutes > 0).length,
      onLeave: statuses.filter((s) => s === 'on_leave').length,
      missing: statuses.filter((s) => s === 'not_logged_in').length,
      lostSeconds: todayTotals.lostSeconds,
    };

    // Watch list: agents behind pace, open quality flags.
    const behind = await this.agentsBehind(tree, m, now);
    // 14 Dec 2026 (QA BUG-MGR-03): the same scoped count the Flags page itself uses (FlagEscalationService),
    // which already excludes money/bypass flag kinds (never a Manager's to see) and includes
    // flags sent to him personally — the raw `raisedForStaffId: { in: tree.ids }` query this used
    // to run on its own disagreed with both the Flags page and the Teams table.
    const openFlags = await this.escalation.count(actor, { status: 'open' });

    return {
      manager: tree.manager,
      teams: tree.leads.map((l) => l.team),
      month: { year: m.year, month: m.month, key: m.key, dayOfMonth: m.dayOfMonth, daysInMonth: m.daysInMonth, daysLeft: m.daysLeft },
      period: { from: range.from.toISOString(), to: range.to.toISOString() },
      headline: {
        withTarget: withTarget.length,
        reached: withTarget.filter((r) => r.verdict === 'yes').length,
        short: shortRows.length,
        biggestGap: gap
          ? { metric: gap.metric, label: gap.label, atThisSpeed: gap.atThisSpeed, target: gap.target, needPerDay: gap.needPerDay, doingPerDay: gap.doingPerDay }
          : null,
      },
      bringMoney,
      leadToMoney,
      /** Where each target comes from: the teams' split, the CEO's plan, or the agents' targets. */
      planSource: planned.source,
      periodPlan,
      rates,
      byTeam,
      byWeek,
      losses,
      attendanceToday,
      watch: {
        agentsBehind: behind,
        openFlags,
      },
    };
  }

  /** Agents whose main target is behind pace (after the 10th, under 80% of pace). */
  async agentsBehind(tree: ManagerTree, m: MonthWindow, now: Date) {
    // Owner accounts carry no targets (owner decision 14 Nov).
    const agents = this.tree.targetAgents(tree);
    if (!agents.length) return [];
    const targets = await this.prisma.target.findMany({ where: { staffId: { in: agents.map((a) => a.id) }, year: m.year, month: m.month } });
    const out = [];
    const range = { from: m.from, to: now.getTime() < m.to.getTime() ? now : m.to };
    // Call agents (owner, 21 Dec 2026): behind = red on the points target of their scorecard period (under 80% of it).
    const cards = await this.scorecards.callSummaries(agents.filter((a) => a.role === 'call_agent').map((a) => a.id), { now });
    for (const agent of agents) {
      if (agent.role === 'call_agent') {
        const card = cards.get(agent.id);
        if (card?.rag === 'red') out.push({ staff: { id: agent.id, code: agent.code, name: agent.name, role: agent.role, isIntern: agent.isIntern }, team: agent.team, done: card.points, target: card.pointsTarget, metric: 'points', period: card.periodLabel });
        continue;
      }
      const t = targets.find((x) => x.staffId === agent.id);
      const goal = agent.role === 'field_agent' ? (t?.placementsClosed ?? null) : (t?.candidatesActivated ?? null);
      if (!goal) continue;
      const c = await this.tree.counts([agent.id], range);
      const done = agent.role === 'field_agent' ? c.placed : c.paid;
      if (paceFor(done, goal, m.dayOfMonth, m.daysInMonth) === 'behind') {
        out.push({ staff: { id: agent.id, code: agent.code, name: agent.name, role: agent.role, isIntern: agent.isIntern }, team: agent.team, done, target: goal as number | null, metric: 'placed', period: null as string | null });
      }
    }
    return out;
  }

  /**
   * The plan for a period that crosses months (null inside one month): for each month the
   * period touches, that month's target × the period's days in it ÷ the month's days, added up
   * (rounded once at the end), with the work done in the whole period. Every month of the range is
   * added, however long it is (Codex, PR 284: no silent stop at 13 months).
   */
  async periodPlan(tree: ManagerTree, range: DateRange, now: Date, done: WorkCounts) {
    const first = monthWindow(range.from, now);
    const last = monthWindow(range.to, now);
    if (first.key === last.key) return null;
    const keys: PlanMetricKey[] = ['placed', 'paid', 'businessesSignedUp', 'registered'];
    const sums: Record<string, number | null> = Object.fromEntries(keys.map((k) => [k, null]));
    const months: string[] = [];
    for (let idx = first.year * 12 + first.month - 1; idx <= last.year * 12 + last.month - 1; idx += 1) {
      const m = monthOf(Math.floor(idx / 12), (idx % 12) + 1, now);
      months.push(m.key);
      const from = Math.max(m.from.getTime(), range.from.getTime());
      const to = Math.min(m.to.getTime(), range.to.getTime());
      const share = Math.max(0, Math.round((to - from + 1) / DAY_MS)) / m.daysInMonth;
      const targets = (await this.treeTargets(tree, m)).targets;
      for (const k of keys) {
        const t = targets[k] as number | null | undefined;
        if (t === null || t === undefined) continue;
        sums[k] = (sums[k] ?? 0) + t * share;
      }
    }
    const row = (k: PlanMetricKey, label: string, value: number) => ({ metric: k, label, target: sums[k] === null ? null : Math.round(sums[k] as number), done: value });
    return {
      months,
      rows: [
        row('placed', 'People placed', done.placed),
        row('paid', 'Paid and ID checked', done.paid),
        row('businessesSignedUp', 'Businesses signed up', done.businessesSignedUp),
        row('registered', 'Job seekers registered', done.registered),
      ],
    };
  }

  /** One week's row of MG-Reports for these people (counts only). */
  private async weekRow(ids: string[], b: DateRange & { start?: string }, targets: PlanTargets, now: Date) {
    const m = monthWindow(b.to, now);
    const [c, att] = await Promise.all([this.tree.counts(ids, b), this.attendanceTotals(ids, b.from, b.to, now)]);
    const weeklyPlacements = weekShare(targets.placed, 7, m.daysInMonth);
    return {
      from: b.from.toISOString(),
      to: b.to.toISOString(),
      startDay: b.start ?? istDayKey(b.from),
      registered: c.registered,
      paid: c.paid,
      businessesSignedUp: c.businessesSignedUp,
      interviewsDone: c.interviewsDone,
      placed: c.placed,
      attendancePercent: att.percent,
      lostSeconds: att.lostSeconds,
      placementTarget: weeklyPlacements,
      // No target for the week (0) is not "Reached": the screen shows "—".
      reached: weeklyPlacements === null || weeklyPlacements === 0 ? null : c.placed >= weeklyPlacements,
    };
  }

  /** Each team's numbers for one week, with its best agent and the one who needs help. */
  private async teamWeeks(tree: ManagerTree, week: DateRange, now: Date) {
    const teams = [];
    const m = monthWindow(week.to, now);
    for (const lead of tree.leads) {
      const ids = this.tree.teamIds(tree, lead.id);
      const [c, att, targets] = await Promise.all([this.tree.counts(ids, week), this.attendanceTotals(ids, week.from, week.to, now), this.teamTargets(lead.id, this.tree.trackedTeamIds(tree, lead.id), m)]);
      // Best agent / needs help is a ranking: owner accounts left out (owner decision 14 Nov).
      const agents = this.tree.targetAgents(tree).filter((a) => a.teamLeadId === lead.id);
      const scored = [];
      for (const a of agents) {
        const ac = await this.tree.counts([a.id], week);
        scored.push({ staff: { id: a.id, name: a.name, role: a.role }, placed: ac.placed, paid: ac.paid, score: ac.placed * 10 + ac.paid });
      }
      scored.sort((x, y) => y.score - x.score);
      teams.push({
        teamLeadId: lead.id,
        team: lead.team,
        teamLead: lead.name,
        placed: c.placed,
        placementPlan: weekShare(targets.placed, 7, m.daysInMonth),
        paid: c.paid,
        attendancePercent: att.percent,
        lateLogins: att.lateLogins,
        best: scored[0] && scored[0].score > 0 ? scored[0] : null,
        needsHelp: scored.length > 1 ? scored[scored.length - 1] : null,
      });
    }
    return teams;
  }

  /** MG-Reports: one row per week (counts only), and each team's last week. */
  async weekly(actor: { id: string; role: string }, range: DateRange, now: Date) {
    const tree = await this.tree.load(actor.id);
    const end = range.to.getTime() > now.getTime() ? now : range.to;
    // Monday–Sunday weeks, newest first, this week so far on top — comparable with the kept reports.
    const buckets = mondayWeeks(range.from, end).reverse();
    const rows = [];
    for (const b of buckets) {
      const targets = (await this.treeTargets(tree, monthWindow(b.to, now))).targets;
      rows.push(await this.weekRow(tree.ids, b, targets, now));
    }
    // Last week: the Monday–Sunday week before this one.
    const last = mondayWeeks(new Date(now.getTime() - 7 * DAY_MS), new Date(now.getTime() - 7 * DAY_MS))[0];
    last.to = new Date(last.from.getTime() + 7 * DAY_MS - 1);
    const teams = await this.teamWeeks(tree, last, now);
    return { rows, lastWeek: { from: last.from.toISOString(), to: last.to.toISOString() }, teams };
  }

  /**
   * One finished week's MG-Reports content for a tree (the Monday report):
   * the same shape as `weekly`, with that week as the only row and the teams'
   * numbers for that week. `targets` overrides the tree's plan (the CEO's
   * whole-company report uses the company plan).
   */
  async weekReport(tree: ManagerTree, week: DateRange, now: Date, targets?: PlanTargets) {
    const plan = targets ?? (await this.treeTargets(tree, monthWindow(week.to, now))).targets;
    const row = await this.weekRow(tree.ids, week, plan, now);
    const teams = await this.teamWeeks(tree, week, now);
    return { rows: [row], lastWeek: { from: week.from.toISOString(), to: week.to.toISOString() }, teams };
  }
}
