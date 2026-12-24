import { workQueuesOf } from '../staff/work-queue-lookup';
import { notFutureJoiner } from '../staff/future-joiner';
import { paidAndIdCheckedBy, placedBy, registeredBy, sumOf } from '../target/work-credit';
import { OwnTeam } from '../../common/rbac/own-team';
import { teamLabel } from '../ceo-portal/ceo-team.service';
import { leaveHalvesOf } from '../attendance/leave-units';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { AttendanceReportsService } from '../attendance/attendance-reports.service';
import { AttendanceService } from '../attendance/attendance.service';
import { LeaveService } from '../attendance/leave.service';
import { placementOf } from '../attendance/request-routing';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { CallAgentMetricsService } from '../target/call-agent-metrics.service';
import { FieldAgentMetricsService } from '../target/field-agent-metrics.service';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { paceRow, PaceRow } from './pace';
import { CompanyPlanService, valuesOf } from '../company-plan/company-plan.service';
import { shownLeaveKind } from '../attendance/leave-kind-visibility';
import { CallScorecardBrief, CallScorecardSummary, ScorecardService, auditAverage, scorecardBrief } from '../target/scorecard.service';

/**
 * A call agent's row on the Team Lead's targets (owner, 21 Dec 2026): his scorecard points against the points target of
 * his current period (probation week, or the month after probation), coloured like the Scorecards page. The month's
 * "per day" and "at this speed" do not apply to a week, so the projection is the points so far.
 */
export function scorecardPaceRow(card: CallScorecardSummary | null, daysLeft: number): PaceRow {
  const target = card?.pointsTarget ?? null;
  const done = card?.points ?? 0;
  if (!card || target === null) return { target: null, done, stillToDo: null, needPerDay: null, doingPerDay: 0, daysLeft, projection: done, verdict: null, onTrack: null };
  const word = card.rag === 'green' ? (card.standing === 'ahead' ? 'Ahead' : 'On target') : card.rag === 'amber' ? 'A little behind' : 'Behind';
  return { target, done, stillToDo: Math.max(0, target - done), needPerDay: null, doingPerDay: 0, daysLeft, projection: done, verdict: `${word} · ${card.periodLabel.split(' · ')[0]}`, onTrack: card.rag === 'green' };
}

export interface Actor {
  id: string;
  role: string;
}

export interface Member {
  id: string;
  code: string;
  name: string;
  /** Owner account (owner decision 14 Nov): in the lists, not in targets, rankings or attendance. */
  isOwnerAccount: boolean;
  role: string;
}

const AGENT_ROLES = ['call_agent', 'field_agent'];
const DAY_MS = 24 * 3600 * 1000;

/**
 * Read endpoints for the Team Lead portal (designs T-*): everything scoped to
 * the Team Lead's own team (the agents who report to them), counts only, no
 * rupees. Phone numbers are masked by the global PiiMaskingInterceptor.
 */
@Injectable()
export class TeamLeadScreensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly clock: AttendanceClock,
    private readonly reports: AttendanceReportsService,
    private readonly attendanceService: AttendanceService,
    private readonly leave: LeaveService,
    private readonly callMetrics: CallAgentMetricsService,
    private readonly fieldMetrics: FieldAgentMetricsService,
    /** The team plan (automatic split, 17 Nov): the team's targets when set. */
    @Optional() private readonly plans?: CompanyPlanService,
    /** Scorecard targets everywhere (owner, 21 Dec 2026): call agents' rows come from their scorecard. */
    @Optional() private readonly scorecards?: ScorecardService,
  ) {}

  // -------------------------------------------------------------- the team

  /** The Team Lead's agents (active, not deactivated, already joined), in code order. */
  async members(actor: Actor): Promise<Member[]> {
    this.assertTeamLead(actor);
    // The shared own-team definition (OwnTeam), the Team Lead left out.
    const under = (await new OwnTeam(this.prisma).memberIds(actor.id)).filter((id) => id !== actor.id);
    return this.prisma.staff.findMany({
      where: { id: { in: under }, role: { in: AGENT_ROLES }, status: { not: 'deactivated' }, ...notFutureJoiner() },
      select: { id: true, code: true, name: true, role: true, isOwnerAccount: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
  }

  /** The team without owner accounts: who carries targets, is ranked and has attendance (owner decision 14 Nov). */
  async trackedMembers(actor: Actor): Promise<Member[]> {
    return (await this.members(actor)).filter((row) => !row.isOwnerAccount);
  }

  async requireMember(actor: Actor, staffId: string): Promise<Member> {
    const team = await this.members(actor);
    const member = team.find((row) => row.id === staffId);
    if (!member) throw new NotFoundException('Not an agent in your team');
    return member;
  }

  /** T-Agents "Who reports to you", the sidebar name and the greeting line. */
  async team(actor: Actor) {
    this.assertTeamLead(actor);
    const me = await this.prisma.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, code: true, name: true, role: true, teamName: true } });
    const chain = await this.scope.chainOf(actor.id);
    return {
      lead: { id: me.id, code: me.code, name: me.name, role: me.role },
      // B16 (5 Dec): the same name the Manager's screens show ("Team <first name>" until the CEO names it), never "Your team".
      teamName: teamLabel(me),
      manager: chain.manager,
      members: await this.members(actor),
    };
  }

  // --------------------------------------------------------------- today

  /** Today so far per agent and for the team (T-Home tiles and live board). */
  /**
   * T-Home "Today". 5 Dec (Team Lead plan S-2/S-3): one rule with Reports — the totals are the
   * agents plus the Team Lead's own work (a "You" row), and every number is credited to one person
   * only (work-credit.ts): paid = paid and ID checked, by the agent the job seeker belongs to; an
   * interview to the agent who booked it, else the business's account agent.
   */
  async today(actor: Actor) {
    const team = await this.members(actor);
    const now = this.clock.now();
    const from = istStartOfDay(istDayKey(now));
    const to = now;
    const ids = team.map((row) => row.id);
    const people = [...ids, actor.id];
    const [calls, registered, paid, visits, agreements, interviews, leadRow] = await Promise.all([
      this.prisma.callRecord.groupBy({ by: ['staffId'], where: { staffId: { in: people }, createdAt: { gte: from, lte: to } }, _count: true }),
      registeredBy(this.prisma, people, from, to),
      paidAndIdCheckedBy(this.prisma, people, from, to),
      this.prisma.businessVisit.groupBy({ by: ['staffId'], where: { staffId: { in: people }, visitedAt: { gte: from, lte: to } }, _count: true }),
      this.prisma.businessAgreement.findMany({ where: { signedAt: { gte: from, lte: to }, business: { accountAgentId: { in: people } } }, select: { businessId: true, business: { select: { accountAgentId: true } } } }),
      this.prisma.interview.findMany({
        where: { slotStartsAt: { gte: from, lt: new Date(from.getTime() + DAY_MS) }, status: { notIn: ['cancelled', 'declined', 'rescheduled'] }, OR: [{ proposedByStaffId: { in: people } }, { business: { accountAgentId: { in: people } } }] },
        select: { id: true, proposedByStaffId: true, business: { select: { accountAgentId: true } } },
      }),
      this.prisma.staff.findUnique({ where: { id: actor.id }, select: { id: true, code: true, name: true, role: true, isOwnerAccount: true } }),
    ]);
    const count = (rows: Array<{ _count: number; [key: string]: unknown }>, key: string, id: string) =>
      rows.find((row) => row[key] === id)?._count ?? 0;
    const interviewOwner = (row: (typeof interviews)[number]) =>
      row.proposedByStaffId && people.includes(row.proposedByStaffId) ? row.proposedByStaffId : row.business.accountAgentId;
    const rowFor = (member: Member) => ({
      staff: member,
      calls: count(calls as never, 'staffId', member.id),
      registered: registered.get(member.id) ?? 0,
      paid: paid.get(member.id) ?? 0,
      visits: count(visits as never, 'staffId', member.id),
      businesses: new Set(agreements.filter((row) => row.business.accountAgentId === member.id).map((row) => row.businessId)).size,
      interviews: interviews.filter((row) => interviewOwner(row) === member.id).length,
    });
    const byAgent = team.map(rowFor);
    // The Team Lead's own work, shown as its own row and counted in the totals (as Reports does).
    const lead = rowFor(leadRow ?? { id: actor.id, code: '', name: 'You', role: 'team_lead', isOwnerAccount: false });
    const all = [...byAgent, lead];
    const sum = (key: 'calls' | 'registered' | 'paid' | 'visits' | 'businesses' | 'interviews') => all.reduce((total, row) => total + row[key], 0);
    return {
      asOf: now.toISOString(),
      /** Agents plus the Team Lead's own work (the "lead" row). */
      totals: {
        calls: sum('calls'),
        registered: sum('registered'),
        paid: sum('paid'),
        visits: sum('visits'),
        businesses: sum('businesses'),
        interviews: sum('interviews'),
      },
      agents: byAgent,
      lead,
      rules: {
        paid: 'Paid the fee (Rs 99 now + Rs 400 later) and ID checked (the 30 days started today), for the agent each job seeker belongs to',
        interviews: 'Each interview once: the agent who booked it, else the business’s field agent',
      },
    };
  }

  // ------------------------------------------------------------- targets

  /**
   * The team's month in the Manager's plain format (target, done, still to
   * do, per day, at this speed, will we make it?) and each agent's main target.
   */
  async targets(actor: Actor) {
    const { allAgents, ...board } = await this.targetBoard(actor);
    // Owner accounts carry no targets and stay out of the team's progress (owner decision 14 Nov).
    return { ...board, agents: allAgents.filter((row) => !row.staff.isOwnerAccount).map((row) => ({ ...row, scorecardFull: undefined })) };
  }

  private async targetBoard(actor: Actor) {
    const all = await this.members(actor);
    const team = all.filter((row) => !row.isOwnerAccount);
    const now = this.clock.now();
    const today = istDayKey(now);
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dayOfMonth = Number(today.slice(8, 10));
    const monthFrom = istStartOfDay(`${today.slice(0, 8)}01`);
    const ids = team.map((row) => row.id);
    const people = [...ids, actor.id];
    const targets = await this.prisma.target.findMany({ where: { staffId: { in: ids }, year, month } });
    const agents: Array<{ staff: Member; mainLabel: string; target: number | null; done: number; second: { label: string; done: number; target: number | null }; scorecard: CallScorecardBrief | null; scorecardFull: CallScorecardSummary | null } & PaceRow> = [];
    let placedTarget: number | null = null;
    const cards = this.scorecards ? await this.scorecards.callSummaries(all.filter((m) => m.role === 'call_agent' && !m.isOwnerAccount).map((m) => m.id), { now }) : new Map<string, CallScorecardSummary>();
    for (const member of all) {
      const owner = member.isOwnerAccount;
      const target = owner ? null : (targets.find((row) => row.staffId === member.id) ?? null);
      if (member.role === 'call_agent') {
        // Owner, 21 Dec 2026: call agents are judged on the scorecard; the old monthly target row is not read for them.
        const card = cards.get(member.id) ?? null;
        agents.push({
          staff: member,
          mainLabel: card ? `Scorecard points · ${card.periodLabel.split(' · ')[0]}` : 'Scorecard points',
          second: { label: 'Scorecard metrics on target', done: card?.onTarget ?? 0, target: card?.withTarget ?? null },
          scorecard: card ? scorecardBrief(card) : null,
          scorecardFull: card,
          ...scorecardPaceRow(card, daysInMonth - dayOfMonth),
        });
      } else {
        const metrics = await this.fieldMetrics.getFieldAgentMetrics(member.id, year, month, undefined, now);
        const t = target?.placementsClosed ?? null;
        if (t !== null && !owner) placedTarget = (placedTarget ?? 0) + t;
        agents.push({
          staff: member,
          mainLabel: 'People placed',
          second: { label: 'Repeat businesses', done: metrics.metrics.repeatBusinesses, target: target?.repeatBusinesses ?? null },
          scorecard: null,
          scorecardFull: null,
          ...paceRow(t, metrics.metrics.placementsClosed, dayOfMonth, daysInMonth),
        });
      }
    }
    const [paidDone, signedRows, interviewsDone, registeredDone, teamPlaced] = await Promise.all([
      // Rev 211: the registration credit counts when the ID check passes and his 30 days start, not at payment.
      // 5 Dec: the same rule as each agent's target (work-credit.ts), so the team is the sum of its people.
      paidAndIdCheckedBy(this.prisma, people, monthFrom, now).then(sumOf),
      this.prisma.businessAgreement.findMany({ where: { signedAt: { gte: monthFrom, lte: now }, business: { accountAgentId: { in: people } } }, select: { businessId: true } }),
      this.prisma.interview.count({
        where: { status: 'completed', slotStartsAt: { gte: monthFrom, lte: now }, OR: [{ proposedByStaffId: { in: people } }, { business: { accountAgentId: { in: people } } }] },
      }),
      registeredBy(this.prisma, people, monthFrom, now).then(sumOf),
      // People placed by anyone in the team (call agents and the Team Lead too), each placement once.
      placedBy(this.prisma, people, monthFrom, now).then(sumOf),
    ]);
    // The team plan's numbers when set (automatic split, 17 Nov); else the agents' targets added up.
    const plan = this.plans ? valuesOf((await this.plans.teamPlans(year, month, [actor.id]))[0]) : null;
    const teamRows = [
      { key: 'placed', label: 'People placed in jobs', hint: 'Joined and fee paid (a ₹499 first hire counts) · by whoever in the team closed it', ...paceRow(plan?.placed ?? placedTarget, teamPlaced, dayOfMonth, daysInMonth) },
      { key: 'paid', label: 'Paid the registration fee (Rs 99 now + Rs 400 later) and ID verified', hint: 'Counts when the ID check passes and the 30 days start', ...paceRow(plan?.paid ?? null, paidDone, dayOfMonth, daysInMonth) },
      { key: 'businesses', label: 'Businesses signed up', hint: 'Owner confirmed by OTP', ...paceRow(plan?.businessesSignedUp ?? null, new Set(signedRows.map((row) => row.businessId)).size, dayOfMonth, daysInMonth) },
      { key: 'interviews', label: 'Interviews done', hint: 'Job seeker met the owner', ...paceRow(plan?.interviewsDone ?? null, interviewsDone, dayOfMonth, daysInMonth) },
      { key: 'registered', label: 'Job seekers registered', hint: 'Profile made by an agent', ...paceRow(plan?.registered ?? null, registeredDone, dayOfMonth, daysInMonth) },
    ];
    return { year, month, dayOfMonth, daysInMonth, daysLeft: daysInMonth - dayOfMonth, team: teamRows, allAgents: agents };
  }

  // -------------------------------------------------------------- agents

  /**
   * The ONE quality figure on Team Lead screens (Team Lead redesign, owner 21 Dec 2026; audit point 12): a call
   * agent's is his scorecard's metric 10 for his current period (shared audits, a critical fail counts as 0). It used
   * to be a second number, the month's plain average of every audit, shared or not, with a critical fail at its
   * face value, so the two could disagree. A field agent has no scorecard quality metric: his figure is the same
   * rule (`auditAverage`) over this month's shared audits.
   */
  private async qualityFigures(agents: Array<{ staff: Member; scorecardFull: CallScorecardSummary | null }>, monthStart: Date): Promise<Map<string, number | null>> {
    const out = new Map<string, number | null>();
    for (const row of agents) {
      if (row.staff.role === 'call_agent') out.set(row.staff.id, row.scorecardFull?.metrics.find((m) => m.key === 'quality')?.value ?? null);
    }
    const fieldIds = agents.filter((row) => row.staff.role !== 'call_agent').map((row) => row.staff.id);
    if (fieldIds.length) {
      const audits = await this.prisma.callQualityScore.findMany({
        where: { staffId: { in: fieldIds }, createdAt: { gte: monthStart }, sharedAt: { not: null } },
        select: { staffId: true, score: true, criticalFails: true },
      });
      for (const id of fieldIds) out.set(id, auditAverage(audits.filter((a) => a.staffId === id)));
    }
    return out;
  }

  /**
   * T-Agents (Team › People): one row per agent. The target board is built once and the agents' attendance and leave
   * are read side by side (it was one agent after another, each with its own quality query).
   */
  async agents(actor: Actor) {
    const { allAgents, ...board } = await this.targetBoard(actor);
    const tracked = allAgents.filter((row) => !row.staff.isOwnerAccount);
    const now = this.clock.now();
    const today = istDayKey(now);
    const monthFrom = `${today.slice(0, 8)}01`;
    const quality = await this.qualityFigures(tracked, istStartOfDay(monthFrom));
    const rows = await Promise.all(
      tracked.map(async (row) => {
        const [report, balance] = await Promise.all([this.reports.personReport(actor, row.staff.id, monthFrom, today), this.leave.balance(row.staff.id)]);
        const workingDays = report.days.filter((day) => day.dayType !== 'off' && day.date <= today);
        const present = workingDays.filter((day) => ['full', 'half', 'open'].includes(day.dayType) || day.loginAt).length;
        return {
          staff: row.staff,
          main: { label: row.mainLabel, target: row.target, done: row.done, projection: row.projection, verdict: row.verdict, onTrack: row.onTrack },
          scorecard: row.scorecard,
          attendance: { present, workingDays: workingDays.length },
          lateLogins: { count: report.lateLogins.count, minutes: report.lateLogins.days.reduce((sum, day) => sum + day.minutes, 0) },
          leaveLeft: balance.casual.left + balance.emergency.left,
          callQuality: quality.get(row.staff.id) ?? null,
        };
      }),
    );
    return { dayOfMonth: board.dayOfMonth, daysInMonth: board.daysInMonth, rows };
  }

  /** T-Agent: one agent's month. */
  async agent(actor: Actor, staffId: string) {
    const member = await this.requireMember(actor, staffId);
    const { allAgents, ...board } = await this.targetBoard(actor);
    const row = allAgents.find((item) => item.staff.id === staffId)!;
    const now = this.clock.now();
    const today = istDayKey(now);
    const monthFrom = `${today.slice(0, 8)}01`;
    const monthStart = istStartOfDay(monthFrom);
    const report = await this.reports.personReport(actor, staffId, monthFrom, today);
    const balance = await this.leave.balance(staffId);
    const scores = await this.prisma.callQualityScore.findMany({ where: { staffId }, orderBy: { createdAt: 'desc' }, take: 20 });
    const calls = scores.length
      ? await this.prisma.callRecord.findMany({ where: { id: { in: scores.map((s) => s.callRecordId) } }, select: { id: true, code: true, startedAt: true, createdAt: true, durationSec: true, subjectType: true, subjectId: true } })
      : [];
    const subjects = await this.subjectNames(calls);
    const quality = await this.qualityFigures([row], monthStart);
    const notes = await this.prisma.staffCoachingNote.findMany({ where: { staffId }, orderBy: { createdAt: 'desc' }, take: 30 });
    const authors = await this.briefs(notes.map((note) => note.authorStaffId));
    const pendingTargetChanges = await this.prisma.staffRequest.findMany({ where: { kind: 'target_change', staffId, status: 'pending' }, select: { id: true, details: true, createdAt: true } });
    // Team Lead redesign (21 Dec 2026, audit point 11): a call agent's 10 metrics are on his scorecard card (`scorecard`
    // below, the same card as the Scorecards page); they are no longer repeated here as a second "Targets" table.
    const metricRows =
      member.role === 'call_agent'
        ? []
        : [
            { metric: 'placementsClosed', label: row.mainLabel, ...paceRow(row.target, row.done, board.dayOfMonth, board.daysInMonth) },
            { metric: 'repeatBusinesses', label: row.second.label, ...paceRow(row.second.target, row.second.done, board.dayOfMonth, board.daysInMonth) },
          ];
    return {
      staff: member,
      /** Work queue (21 Dec 2026), call agents only. */
      workQueue: (await workQueuesOf(this.prisma, [staffId])).get(staffId) ?? null,
      main: { label: row.mainLabel, target: row.target, done: row.done, projection: row.projection, verdict: row.verdict },
      scorecard: row.scorecardFull,
      lateLogins: { count: report.lateLogins.count, minutes: report.lateLogins.days.reduce((sum, day) => sum + day.minutes, 0) },
      leaveLeft: { casual: balance.casual.left, emergency: balance.emergency.left, total: balance.casual.left + balance.emergency.left },
      callQuality: quality.get(staffId) ?? null,
      targets: metricRows,
      pendingTargetChanges: pendingTargetChanges.map((item) => ({ id: item.id, ref: `target_change.${item.id}`, details: item.details, createdAt: item.createdAt.toISOString() })),
      attendance: report.days.map((day) => ({
        id: day.id,
        date: day.date,
        dayType: day.dayType,
        loginAt: day.loginAt,
        lateMinutes: day.lateMinutes,
        productionSeconds: day.productionSeconds,
        changed: Boolean(day.change),
        leaveKind: day.leaveKind,
      })),
      scoredCalls: scores.map((score) => {
        const call = calls.find((item) => item.id === score.callRecordId);
        return {
          callId: score.callRecordId,
          at: (call?.startedAt ?? call?.createdAt ?? score.createdAt).toISOString(),
          with: call ? subjects.get(`${call.subjectType}:${call.subjectId}`) ?? null : null,
          durationSec: call?.durationSec ?? null,
          score: score.score,
          note: score.note,
        };
      }),
      notes: notes.map((note) => ({ id: note.id, kind: note.kind, text: note.text, at: note.createdAt.toISOString(), author: authors.get(note.authorStaffId) ?? null, byYou: note.authorStaffId === actor.id })),
    };
  }

  // ---------------------------------------------------------- attendance

  /** T-Attendance: the team's day (today with the live status, or any past day). */
  async attendance(actor: Actor, dateText?: string) {
    // Owner accounts have no attendance (owner decision 14 Nov).
    const team = await this.trackedMembers(actor);
    const now = this.clock.now();
    const today = istDayKey(now);
    const date = dateText && /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? dateText : today;
    if (date > today) throw new BadRequestException('Pick today or an earlier day');
    const days = await this.prisma.attendanceDay.findMany({
      where: { staffId: { in: team.map((row) => row.id) }, date: new Date(`${date}T00:00:00.000Z`) },
    });
    const live = date === today ? await this.reports.liveBoard(actor) : null;
    const month = date.slice(0, 7);
    const changes = await this.prisma.attendanceDay.groupBy({
      by: ['staffId'],
      where: { staffId: { in: team.map((row) => row.id) }, date: { gte: new Date(`${month}-01T00:00:00.000Z`), lte: new Date(`${date}T00:00:00.000Z`) }, dayTypeChangedAt: { not: null } },
      _count: true,
    });
    const rows = await Promise.all(
      team.map(async (member) => {
        const day = days.find((row) => row.staffId === member.id) ?? null;
        const now2 = live?.people.find((row) => row.staff.id === member.id) ?? null;
        // A day still open (today, not yet closed) has its late minutes worked out live from the
        // login and the shift, not only the stored value: that value is only ever as fresh as the
        // last write (login, a correction, or the night job that closes the day), so a Team Lead
        // watching an in-progress day could see "On time" until something else wrote to the row.
        const lateMinutes = day ? await this.attendanceService.liveLateMinutes(member.id, day) : 0;
        return {
          staff: member,
          dayId: day?.id ?? null,
          dayType: day?.dayType ?? null,
          loginAt: day?.loginAt?.toISOString() ?? null,
          logoutAt: day?.logoutAt?.toISOString() ?? null,
          lateMinutes,
          productionSeconds: now2 ? now2.productionSeconds : (day?.productionSeconds ?? 0),
          breakSeconds: now2 ? now2.breakSeconds : (day?.breakSeconds ?? 0),
          overBreak: now2?.overBreak ?? false,
          shortfallSeconds: day?.shortfallSeconds ?? 0,
          idleSeconds: now2 ? now2.idleSeconds : (day?.idleSeconds ?? 0),
          startOfDaySeconds: now2 ? now2.startOfDaySeconds : (day?.startOfDaySeconds ?? 0),
          status: now2?.status ?? null,
          since: now2?.since ?? null,
          changesThisMonth: changes.find((row) => row.staffId === member.id)?._count ?? 0,
        };
      }),
    );
    const lost = rows.reduce((sum, row) => sum + row.shortfallSeconds + row.idleSeconds, 0);
    return {
      date,
      isToday: date === today,
      summary: {
        atWork: rows.filter((row) => row.loginAt).length,
        people: rows.length,
        late: rows.filter((row) => row.lateMinutes > 0).length,
        overBreak: rows.filter((row) => row.overBreak).length,
        secondsLost: lost,
      },
      rows,
    };
  }

  // --------------------------------------------------------------- leave

  /** T-Leave: who is off in the next two weeks, every request and where it is, and balances. */
  async leaveBoard(actor: Actor) {
    // Owner accounts have no leave (owner decision 14 Nov).
    const team = await this.trackedMembers(actor);
    const now = this.clock.now();
    const today = istDayKey(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const until = new Date(todayDate.getTime() + 14 * DAY_MS);
    const people = [...team.map((row) => row.id), actor.id];
    const requests = await this.prisma.leaveRequest.findMany({
      where: { staffId: { in: people }, toDate: { gte: todayDate }, fromDate: { lte: until }, status: { in: ['pending', 'approved'] } },
      include: { staff: { select: { id: true, code: true, name: true, role: true } } },
      orderBy: { fromDate: 'asc' },
    });
    const deciders = await this.briefs(requests.map((row) => row.decidedByStaffId).filter((x): x is string => Boolean(x)));
    const chain = await this.scope.chainOf(actor.id);
    const schedule = requests.map((row) => {
      const placement = placementOf(row, now);
      let where: string;
      if (row.status === 'approved') {
        const by = row.decidedByStaffId ? deciders.get(row.decidedByStaffId) : null;
        where = by ? (by.id === actor.id ? 'Approved by you' : `Approved by ${by.name}`) : 'Approved';
      } else if (placement.withTeamLead && placement.withManager) {
        where = `Waiting · you and ${chain.manager?.name ?? 'the Manager'}`;
      } else if (placement.withTeamLead) {
        where = 'Waiting · you';
      } else {
        where = `With ${chain.manager?.name ?? 'the Manager'} (Manager)`;
      }
      return {
        id: row.id,
        ref: `leave.${row.id}`,
        staff: row.staff,
        isYou: row.staffId === actor.id,
        // Menstrual leave reads "paid_other" to everyone but her, the CEO and HR (leave-kind-visibility.ts).
        kind: shownLeaveKind(row.kind, actor, row.staffId),
        fromDate: row.fromDate.toISOString().slice(0, 10),
        toDate: row.toDate.toISOString().slice(0, 10),
        days: row.days,
        /** "first" or "second" for a half day of leave; null for full days. */
        half: row.half ?? null,
        status: row.status,
        where,
        waitingForYou: row.status === 'pending' && placement.withTeamLead && row.staffId !== actor.id,
      };
    });
    const month = today.slice(0, 7);
    const monthFrom = new Date(`${month}-01T00:00:00.000Z`);
    const monthTo = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
    const balances = [];
    for (const member of team) {
      const balance = await this.leave.balance(member.id);
      // Whole and half days: a half day of leave uses half a day (owner decision 12 Nov).
      const used = await this.prisma.attendanceDay.findMany({
        where: { staffId: member.id, OR: [{ dayType: 'leave' }, { leaveHalf: { not: null } }, { otherLeaveRequestId: { not: null } }], date: { gte: monthFrom, lte: monthTo } },
        select: { dayType: true, leaveKind: true, leaveUnpaid: true, leaveHalf: true, leavePartUnpaid: true, otherLeaveRequestId: true },
      });
      const usedOf = (kind: string) => used.filter((row) => (row.leaveKind ?? 'casual') === kind).reduce((sum, row) => sum + leaveHalvesOf(row).total, 0) / 2;
      balances.push({ staff: member, plannedLeft: balance.casual.left, emergencyLeft: balance.emergency.left, plannedUsedThisMonth: usedOf('casual'), emergencyUsedThisMonth: usedOf('emergency') });
    }
    // A half day of leave today is a half day, not a day off (owner decision 12 Nov).
    const approvedToday = schedule.filter((row) => row.status === 'approved' && row.fromDate <= today && row.toDate >= today);
    // Counted per person: both halves of today (or a full day) is off; one half is a half day.
    const halvesToday = new Map<string, number>();
    for (const row of approvedToday) halvesToday.set(row.staff.id, (halvesToday.get(row.staff.id) ?? 0) + (row.half ? 1 : 2));
    const offToday = [...halvesToday.values()].filter((halves) => halves >= 2).length;
    const halfDayToday = [...halvesToday.values()].filter((halves) => halves === 1).length;
    const week = istDayKey(new Date(now.getTime() + 7 * DAY_MS));
    return {
      today,
      manager: chain.manager,
      summary: {
        offToday,
        halfDayToday,
        offNext7Days: new Set(schedule.filter((row) => row.status === 'approved' && row.fromDate <= week && row.toDate >= today).map((row) => row.staff.id)).size,
        waitingForYou: schedule.filter((row) => row.waitingForYou).length,
        pastThreePlanned: balances.filter((row) => row.plannedUsedThisMonth > 3).length,
      },
      schedule,
      balances,
    };
  }

  // ------------------------------------------------------------- reports

  /** T-Reports: one row per day in the range, and this week / last week. */
  async reportDays(actor: Actor, fromText?: string, toText?: string) {
    const team = await this.members(actor);
    const now = this.clock.now();
    const today = istDayKey(now);
    const to = toText && /^\d{4}-\d{2}-\d{2}$/.test(toText) ? (toText > today ? today : toText) : today;
    const from = fromText && /^\d{4}-\d{2}-\d{2}$/.test(fromText) ? fromText : to;
    if (from > to) throw new BadRequestException('from is after to');
    const span = (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS;
    if (span > 92) throw new BadRequestException('A report covers at most three months');
    // Work counts include owner accounts (they are reports); attendance and the
    // week's best agent leave them out (owner decision 14 Nov).
    const ids = team.filter((row) => !row.isOwnerAccount).map((row) => row.id);
    const people = [...team.map((row) => row.id), actor.id];
    const rows = [];
    for (let t = new Date(`${to}T00:00:00Z`).getTime(); t >= new Date(`${from}T00:00:00Z`).getTime(); t -= DAY_MS) {
      const day = new Date(t).toISOString().slice(0, 10);
      rows.push(await this.dayCounts(people, ids, day, now));
    }
    const weekStart = (key: string) => {
      const d = new Date(`${key}T00:00:00Z`);
      return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
    };
    const thisWeek = await this.weekSummary(actor, people, ids, weekStart(today), today, now);
    const lastStart = new Date(new Date(`${weekStart(today)}T00:00:00Z`).getTime() - 7 * DAY_MS).toISOString().slice(0, 10);
    const lastEnd = new Date(new Date(`${weekStart(today)}T00:00:00Z`).getTime() - DAY_MS).toISOString().slice(0, 10);
    const lastWeek = await this.weekSummary(actor, people, ids, lastStart, lastEnd, now);
    return { from, to, today, rows, thisWeek, lastWeek };
  }

  private async dayCounts(people: string[], ids: string[], day: string, now: Date) {
    const start = istStartOfDay(day);
    const end = new Date(Math.min(start.getTime() + DAY_MS, now.getTime()));
    const [calls, registered, paid, visits, interviews, attendance] = await Promise.all([
      this.prisma.callRecord.count({ where: { staffId: { in: people }, createdAt: { gte: start, lt: end } } }),
      registeredBy(this.prisma, people, start, new Date(end.getTime() - 1)).then(sumOf),
      // 5 Dec: the same "paid and ID checked" as Home and the targets (work-credit.ts).
      paidAndIdCheckedBy(this.prisma, people, start, new Date(end.getTime() - 1)).then(sumOf),
      this.prisma.businessVisit.count({ where: { staffId: { in: people }, visitedAt: { gte: start, lt: end } } }),
      this.prisma.interview.count({
        where: { slotStartsAt: { gte: start, lt: new Date(start.getTime() + DAY_MS) }, status: { notIn: ['cancelled', 'declined', 'rescheduled'] }, OR: [{ proposedByStaffId: { in: people } }, { business: { accountAgentId: { in: people } } }] },
      }),
      this.prisma.attendanceDay.findMany({ where: { staffId: { in: ids }, date: new Date(`${day}T00:00:00.000Z`) }, select: { loginAt: true, shortfallSeconds: true, idleSeconds: true } }),
    ]);
    return {
      date: day,
      soFar: day === istDayKey(now),
      calls,
      registered,
      paid,
      visits,
      interviews,
      atWork: attendance.filter((row) => row.loginAt).length,
      people: ids.length,
      secondsLost: attendance.reduce((sum, row) => sum + row.shortfallSeconds + row.idleSeconds, 0),
    };
  }

  private async weekSummary(actor: Actor, people: string[], ids: string[], from: string, to: string, now: Date) {
    const start = istStartOfDay(from);
    const end = new Date(Math.min(istStartOfDay(to).getTime() + DAY_MS, now.getTime()));
    const last = new Date(end.getTime() - 1);
    // 5 Dec (S-4): "People placed" is the target's rule (joined and fee paid, a ₹499-covered first
    // hire included), for anyone in the team who closed it — call agents too; "paid" is paid and ID checked.
    const [placed, paidBy, days] = await Promise.all([
      placedBy(this.prisma, people, start, last).then(sumOf),
      paidAndIdCheckedBy(this.prisma, people, start, last),
      this.prisma.attendanceDay.findMany({ where: { staffId: { in: ids }, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, select: { staffId: true, dayType: true, lateMinutes: true } }),
    ]);
    const working = days.filter((row) => row.dayType !== 'off' && row.dayType !== 'leave');
    const present = working.filter((row) => row.dayType !== 'absent').length;
    const best = [...paidBy.entries()].filter(([id]) => ids.includes(id)).sort((a, b) => b[1] - a[1])[0];
    const bestStaff = best ? await this.prisma.staff.findUnique({ where: { id: best[0] }, select: { id: true, name: true } }) : null;
    return {
      from,
      to,
      placed,
      paid: sumOf(paidBy),
      attendancePercent: working.length ? Math.round((present / working.length) * 100) : null,
      lateLogins: days.filter((row) => row.lateMinutes > 0).length,
      best: bestStaff && best ? { staff: bestStaff, paid: best[1] } : null,
    };
  }

  // --------------------------------------------------------- login codes

  /** T-LoginCodes: counts, locked accounts and people not signed in yet, in the team. */
  async access(actor: Actor) {
    const team = await this.members(actor);
    const ids = team.map((row) => row.id);
    const now = this.clock.now();
    const since = istStartOfDay(istDayKey(now));
    const [locked, invites, codesToday] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: ids }, lockedUntil: { gt: now } }, select: { id: true, code: true, name: true, role: true, lockedUntil: true, lockedReason: true, failedLoginCount: true } }),
      this.prisma.staff.findMany({ where: { id: { in: ids }, status: 'pending_invite' }, select: { id: true, code: true, name: true, role: true, tempPasswordExpiresAt: true } }),
      this.prisma.loginCodeRequest.count({ where: { staffId: { in: ids }, revealedAt: { gte: since } } }),
    ]);
    return {
      codesToday,
      locked: locked.map((row) => ({ ...row, lockedUntil: row.lockedUntil?.toISOString() ?? null })),
      // Not signed in yet; expired = their temporary password ran out (give a new one).
      invites: invites.map(({ tempPasswordExpiresAt, ...row }) => ({ ...row, expired: !tempPasswordExpiresAt || tempPasswordExpiresAt.getTime() <= now.getTime() })),
    };
  }

  // ------------------------------------------------------------- helpers

  assertTeamLead(actor: Actor) {
    if (actor.role !== 'team_lead') throw new ForbiddenException('This is the Team Lead portal');
  }

  async briefs(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    const rows = unique.length ? await this.prisma.staff.findMany({ where: { id: { in: unique } }, select: { id: true, code: true, name: true, role: true } }) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** "JS-00244 · Ramesh" / "Metro Mart · owner" for a call's subject (first name only, never a number). */
  async subjectNames(calls: Array<{ subjectType: string | null; subjectId: string | null }>) {
    const seekers = calls.filter((c) => c.subjectType === 'job_seeker' && c.subjectId).map((c) => c.subjectId as string);
    const businesses = calls.filter((c) => c.subjectType === 'business' && c.subjectId).map((c) => c.subjectId as string);
    const out = new Map<string, string>();
    if (seekers.length) {
      for (const row of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, code: true, name: true } })) {
        out.set(`job_seeker:${row.id}`, `${row.code} · ${row.name.split(' ')[0]}`);
      }
    }
    if (businesses.length) {
      for (const row of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, name: true } })) {
        out.set(`business:${row.id}`, `${row.name} · owner`);
      }
    }
    return out;
  }
}
