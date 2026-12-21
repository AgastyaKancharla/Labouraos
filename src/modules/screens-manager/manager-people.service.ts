import { workQueuesOf } from '../staff/work-queue-lookup';
import { dayTally, leaveHalvesOf } from '../attendance/leave-units';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AttendanceDaysService } from '../attendance/attendance-days.service';
import { LeaveService } from '../attendance/leave.service';
import { DAY_MS, DateRange, average, istDayKey, istStartOfDay, percent, weekBuckets } from '../ceo-portal/ceo-common';
import { countsAs } from '../ceo-portal/ceo-ops.service';
import { paceFor, staffState } from '../ceo-portal/ceo-team.service';
import { forecast, monthWindow, outOfHundred } from './manager-common';
import { ManagerPlanService, dbDate, lostSeconds } from './manager-plan.service';
import { ManagerTree, ManagerTreeService, TreePerson } from './manager-tree.service';
import { FlagEscalationService } from '../requests/flag-escalation.service';
import { CallScorecardSummary, ScorecardService, paceOfRag, scorecardBrief } from '../target/scorecard.service';

type Actor = { id: string; role: string };

/**
 * A team's call agents on their scorecards (owner, 21 Dec 2026): how many, and how many are green / amber / red on
 * their points target for their current period, or measure only. Counts only.
 */
export function scorecardRollup(cards: CallScorecardSummary[]) {
  return {
    agents: cards.length,
    green: cards.filter((c) => c.rag === 'green').length,
    amber: cards.filter((c) => c.rag === 'amber').length,
    red: cards.filter((c) => c.rag === 'red').length,
    measureOnly: cards.filter((c) => c.rag === null).length,
  };
}

export const NOTE_KINDS = ['note', 'written_warning'] as const;
const MAX_NOTE_LENGTH = 1000;

/**
 * People screens of the Manager portal: Teams (MG-Teams), one Team Lead's
 * scorecard (MG-TL), Agents (MG-Agents), one agent (MG-Agent), Staff &
 * access (MG-Staff), Attendance (MG-Attendance) and coaching notes. A
 * Manager sees only their own reporting tree; no salaries and no money.
 */
@Injectable()
export class ManagerPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tree: ManagerTreeService,
    private readonly plan: ManagerPlanService,
    private readonly days: AttendanceDaysService,
    private readonly leave: LeaveService,
    private readonly escalation: FlagEscalationService,
    private readonly scorecards: ScorecardService,
  ) {}

  /** Call agents' scorecards for their current period (owner, 21 Dec 2026), one batch for a list of agents. */
  private async cardsFor(agents: TreePerson[], now: Date): Promise<Map<string, CallScorecardSummary>> {
    return this.scorecards.callSummaries(agents.filter((a) => a.role === 'call_agent').map((a) => a.id), { now });
  }

  private monthRange(now: Date) {
    const m = monthWindow(now, now);
    return { m, range: { from: m.from, to: now } as DateRange };
  }

  /**
   * Main target for an agent: placements for field agents. Call agents (owner, 21 Dec 2026): scorecard points against
   * the points target of his current period (probation week or month), with the scorecard's colour as the pace; the
   * month forecast does not apply to a week, so `atThisSpeed` is null for them.
   */
  private async mainTarget(agent: TreePerson, m: { year: number; month: number; dayOfMonth: number; daysInMonth: number; daysLeft: number }, range: DateRange, cards?: Map<string, CallScorecardSummary>) {
    const [t, c] = await Promise.all([
      this.prisma.target.findUnique({ where: { staffId_year_month: { staffId: agent.id, year: m.year, month: m.month } } }),
      this.tree.counts([agent.id], range),
    ]);
    const field = agent.role === 'field_agent';
    if (!field) {
      const card = cards?.get(agent.id) ?? (await this.cardsFor([agent], range.to)).get(agent.id) ?? null;
      const target = card?.pointsTarget ?? null;
      const done = card?.points ?? 0;
      return {
        metric: 'points',
        done,
        target,
        percent: card?.pointsPercent ?? null,
        pace: paceOfRag(card?.rag ?? null) as string,
        forecast: { ...forecast(done, target, m), atThisSpeed: null as number | null },
        counts: c,
        targetRow: t,
        scorecard: card,
      };
    }
    const target = field ? (t?.placementsClosed ?? null) : (t?.candidatesActivated ?? null);
    const done = field ? c.placed : c.paid;
    return {
      metric: field ? 'placed' : 'paid',
      done,
      target,
      percent: target ? percent(done, target) : null,
      pace: paceFor(done, target, m.dayOfMonth, m.daysInMonth) as string,
      forecast: forecast(done, target, m) as ReturnType<typeof forecast> & { atThisSpeed: number | null },
      counts: c,
      targetRow: t,
      scorecard: null as CallScorecardSummary | null,
    };
  }

  /**
   * A Team Lead's requests: 5 Dec (Manager plan S10) "Requests waiting" counts every kind waiting
   * with the Team Lead — leave, corrections, hit removals and day changes routed to them, their
   * agents' new devices, and replacement claims on their team's businesses — not only leave.
   */
  private async requestStats(leadId: string, now: Date, teamIds: string[] = []) {
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const agents = teamIds.filter((id) => id !== leadId);
    const [pendingLeave, pendingCorrections, decidedLeave, decidedCorrections, claims, staffRequests, devices, openClaims] = await Promise.all([
      this.prisma.leaveRequest.count({ where: { status: 'pending', routedToStaffId: leadId } }),
      this.prisma.attendanceCorrection.count({ where: { status: 'pending', routedToStaffId: leadId } }),
      this.prisma.leaveRequest.findMany({ where: { decidedByStaffId: leadId, decidedAt: { gte: since } }, select: { createdAt: true, decidedAt: true } }),
      this.prisma.attendanceCorrection.findMany({ where: { decidedByStaffId: leadId, decidedAt: { gte: since } }, select: { createdAt: true, decidedAt: true } }),
      this.prisma.replacementClaim.findMany({ where: { decidedByStaffId: leadId, decidedAt: { gte: since } }, select: { decidedAt: true, decisionDueAt: true, reportedAt: true } }),
      this.prisma.staffRequest.count({ where: { status: 'pending', routedToRole: 'team_lead', routedToStaffId: leadId, forwardedAt: null } }),
      agents.length ? this.prisma.staffDevice.count({ where: { status: 'pending', staffId: { in: agents } } }) : 0,
      teamIds.length ? this.prisma.replacementClaim.count({ where: { decision: null, placement: { business: { accountAgentId: { in: teamIds } } } } }) : 0,
    ]);
    const hours = [...decidedLeave, ...decidedCorrections].map((r) => Math.round(((r.decidedAt as Date).getTime() - r.createdAt.getTime()) / 3_600_000));
    const onTime = claims.filter((c) => (c.decidedAt as Date).getTime() <= c.decisionDueAt.getTime()).length;
    const late = claims.filter((c) => (c.decidedAt as Date).getTime() > c.decisionDueAt.getTime());
    return {
      waiting: pendingLeave + pendingCorrections + staffRequests + devices + openClaims,
      waitingByKind: { leave: pendingLeave, corrections: pendingCorrections, otherRequests: staffRequests, devices, claims: openClaims },
      averageAnswerHours: average(hours),
      claimsDecided: claims.length,
      claimsOnTime: onTime,
      claimsLate: late.map((c) => Math.round(((c.decidedAt as Date).getTime() - c.reportedAt.getTime()) / 3_600_000)),
    };
  }

  /** MG-Teams: one scorecard per Team Lead, the reporting tree and the month's counts per team. */
  async teams(actor: Actor, now: Date) {
    const tree = await this.tree.load(actor.id);
    const { m, range } = this.monthRange(now);
    const week = weekBuckets(now, 1)[0];
    const scorecards = await this.cardsFor(this.tree.targetAgents(tree), now);
    const cards = [];
    const table = [];
    for (const lead of tree.leads) {
      const ids = this.tree.teamIds(tree, lead.id);
      const agents = tree.agents.filter((a) => a.teamLeadId === lead.id);
      const tracked = this.tree.trackedTeamIds(tree, lead.id);
      const [counts, targets, att, attWeek, req, flags] = await Promise.all([
        this.tree.counts(ids, range),
        this.plan.teamTargets(lead.id, tracked, m),
        this.plan.attendanceTotals(ids, m.from, now, now),
        this.plan.attendanceTotals(ids, week.from, week.to, now),
        this.requestStats(lead.id, now, ids),
        // 14 Dec 2026 (QA BUG-MGR-03): the same money/bypass kind exclusion the Command Center and
        // the Flags page use (FlagEscalationService), never this team's own raw count of every kind.
        this.escalation.countForPeople(actor, ids, 'open'),
      ]);
      const placed = forecast(counts.placed, targets.placed, m);
      cards.push({
        teamLeadId: lead.id,
        team: lead.team,
        teamLead: { id: lead.id, name: lead.name, code: lead.code },
        callAgents: agents.filter((a) => a.role === 'call_agent').length,
        fieldAgents: agents.filter((a) => a.role === 'field_agent').length,
        callScorecards: scorecardRollup(agents.map((a) => scorecards.get(a.id)).filter((x): x is CallScorecardSummary => Boolean(x))),
        placed,
        verdict: placed.verdict === 'no_target' ? 'no_target' : placed.verdict === 'yes' ? 'on_track' : 'behind',
        attendancePercent: att.percent,
        lostThisWeekSeconds: attWeek.lostSeconds,
        requestsWaiting: req.waiting,
        averageAnswerHours: req.averageAnswerHours,
        claimsDecided: req.claimsDecided,
        claimsOnTime: req.claimsOnTime,
      });
      table.push({
        teamLeadId: lead.id,
        team: lead.team,
        registered: counts.registered,
        paid: counts.paid,
        businessesSignedUp: counts.businessesSignedUp,
        interviewsDone: counts.interviewsDone,
        placed: counts.placed,
        lateLogins: att.lateLogins,
        openFlags: flags,
      });
    }
    return {
      manager: tree.manager,
      cards,
      reportingTree: tree.leads.map((lead) => ({
        teamLeadId: lead.id,
        team: lead.team,
        teamLead: lead.name,
        agents: tree.agents.filter((a) => a.teamLeadId === lead.id).map((a) => ({ id: a.id, name: a.name, role: a.role, isIntern: a.isIntern })),
      })),
      unassigned: tree.agents.filter((a) => !a.teamLeadId).map((a) => ({ id: a.id, name: a.name, role: a.role })),
      table,
    };
  }

  /** MG-TL: one Team Lead's scorecard — results, members, her own work and coaching notes. */
  async team(actor: Actor, leadId: string, now: Date) {
    const tree = await this.tree.load(actor.id);
    const lead = await this.tree.person(tree, leadId);
    if (lead.role !== 'team_lead') throw new BadRequestException('That person is not a Team Lead');
    const { m, range } = this.monthRange(now);
    const week = weekBuckets(now, 1)[0];
    const ids = this.tree.teamIds(tree, lead.id);
    // Members are a target and attendance scorecard: owner accounts left out (owner decision 14 Nov).
    const agents = this.tree.targetAgents(tree).filter((a) => a.teamLeadId === lead.id);
    const [counts, targets, att, attWeek, req, own, codes, visits, leaveRows, notes] = await Promise.all([
      this.tree.counts(ids, range),
      this.plan.teamTargets(lead.id, this.tree.trackedTeamIds(tree, lead.id), m),
      this.plan.attendanceTotals(ids, m.from, now, now),
      this.plan.attendanceTotals(ids, week.from, week.to, now),
      this.requestStats(lead.id, now, ids),
      this.plan.attendanceTotals([lead.id], m.from, now, now),
      this.prisma.loginCodeRequest.groupBy({ by: ['status'], where: { revealedByStaffId: lead.id, revealedAt: { gte: m.from, lte: now } }, _count: { _all: true } }),
      this.prisma.visitAssignment.groupBy({ by: ['status'], where: { assignedByStaffId: lead.id, createdAt: { gte: m.from, lte: now } }, _count: { _all: true } }),
      this.prisma.leaveRequest.findMany({ where: { staffId: lead.id, toDate: { gte: dbDate(m.from) } }, orderBy: { fromDate: 'asc' }, take: 5 }),
      this.notesFor(lead.id),
    ]);
    const members = [];
    const memberCards = await this.cardsFor(agents, now);
    for (const a of agents) {
      const main = await this.mainTarget(a, m, range, memberCards);
      const aAtt = await this.plan.attendanceTotals([a.id], m.from, now, now);
      const bal = await this.leave.balance(a.id);
      members.push({
        staff: { id: a.id, code: a.code, name: a.name, role: a.role, isIntern: a.isIntern },
        percent: main.percent,
        pace: main.pace,
        scorecard: main.scorecard ? scorecardBrief(main.scorecard) : null,
        lateLogins: aAtt.lateLogins,
        lateMinutes: aAtt.lateMinutes,
        // 5 Dec (Manager plan S4): planned + emergency, as on Agents and the Agent screen.
        leaveLeft: bal.casual.left + bal.emergency.left,
      });
    }
    const deciders = leaveRows.map((l) => l.decidedByStaffId).filter((x): x is string => Boolean(x));
    const names = deciders.length ? await this.prisma.staff.findMany({ where: { id: { in: deciders } }, select: { id: true, name: true } }) : [];
    const codesGiven = codes.reduce((s, c) => s + c._count._all, 0);
    const visitTotal = visits.reduce((s, v) => s + v._count._all, 0);
    const visitOpen = visits.filter((v) => ['pending', 'assigned'].includes(v.status)).reduce((s, v) => s + v._count._all, 0);
    return {
      teamLead: { id: lead.id, code: lead.code, name: lead.name },
      team: lead.team,
      placed: forecast(counts.placed, targets.placed, m),
      callScorecards: scorecardRollup([...memberCards.values()]),
      attendancePercent: att.percent,
      lostThisWeekSeconds: attWeek.lostSeconds,
      averageAnswerHours: req.averageAnswerHours,
      requestsWaiting: req.waiting,
      claimsDecided: req.claimsDecided,
      claimsOnTime: req.claimsOnTime,
      members,
      ownWork: {
        workedDays: own.workedDays,
        expectedDays: own.expectedDays,
        lateLogins: own.lateLogins,
        loginCodesGiven: codesGiven,
        visitsAssigned: visitTotal,
        visitsOpen: visitOpen,
        claimsLateHours: req.claimsLate,
        leave: leaveRows.map((l) => ({
          id: l.id,
          from: istDayKey(l.fromDate),
          to: istDayKey(l.toDate),
          status: l.status,
          decidedBy: names.find((n) => n.id === l.decidedByStaffId)?.name ?? null,
          decidedByYou: l.decidedByStaffId === actor.id,
        })),
      },
      notes,
      // Team Lead redesign (owner, 21 Dec 2026): the Team Lead's end-of-day notes, sent ones only, newest first.
      dayNotes: await this.dayNotes(lead.id),
    };
  }

  /** The last 14 end-of-day notes this Team Lead sent (the caller has already checked the Team Lead is in the Manager's tree). */
  private async dayNotes(leadId: string) {
    const rows = await this.prisma.teamLeadDayReport.findMany({ where: { staffId: leadId, sentAt: { not: null } }, orderBy: { date: 'desc' }, take: 14 });
    return rows.map((r) => ({
      id: r.id,
      date: r.date.toISOString().slice(0, 10),
      wentWell: r.wentWell,
      stuck: r.stuck,
      needFromManager: r.needFromManager,
      sentAt: r.sentAt!.toISOString(),
      sentLate: r.sentLate,
      counts: r.counts,
    }));
  }

  /** MG-Agents: every call and field agent in the tree, with their main target, attendance, leave and flags. */
  async agents(actor: Actor, now: Date) {
    const tree = await this.tree.load(actor.id);
    const { m, range } = this.monthRange(now);
    // A target, attendance and leave scorecard per agent: owner accounts left out (owner decision 14 Nov).
    const scored = this.tree.targetAgents(tree);
    const flags = scored.length
      ? await this.prisma.reviewFlag.groupBy({ by: ['raisedForStaffId'], where: { status: 'open', raisedForStaffId: { in: scored.map((a) => a.id) } }, _count: { _all: true } })
      : [];
    const rows = [];
    const cards = await this.cardsFor(scored, now);
    for (const a of scored) {
      const [main, att, bal] = await Promise.all([this.mainTarget(a, m, range, cards), this.plan.attendanceTotals([a.id], m.from, now, now), this.leave.balance(a.id)]);
      rows.push({
        staff: { id: a.id, code: a.code, name: a.name, role: a.role, isIntern: a.isIntern },
        team: a.team,
        teamLeadId: a.teamLeadId,
        main: { metric: main.metric, done: main.done, target: main.target, percent: main.percent, atThisSpeed: main.forecast.atThisSpeed },
        pace: main.pace,
        scorecard: main.scorecard ? scorecardBrief(main.scorecard) : null,
        attendancePercent: att.percent,
        lateLogins: att.lateLogins,
        lateMinutes: att.lateMinutes,
        leaveLeft: bal.casual.left + bal.emergency.left,
        openFlags: flags.find((f) => f.raisedForStaffId === a.id)?._count._all ?? 0,
      });
    }
    return { month: { year: m.year, month: m.month, dayOfMonth: m.dayOfMonth, daysInMonth: m.daysInMonth }, teams: tree.leads.map((l) => ({ id: l.id, team: l.team })), rows };
  }

  /** MG-Agent: one agent's targets and pace, this month's attendance, work quality and coaching notes. */
  /**
   * 5 Dec (Manager browser test S12): one agent's calls on a day (default today), newest first,
   * 200 at most — time, in or out, answered, length, who (code only) and whether a recording is
   * kept (it opens through GET /calls/:id/recording, audited there). Only an agent in his tree.
   */
  async agentCalls(actor: Actor, staffId: string, now: Date, dayText?: string) {
    const tree = await this.tree.load(actor.id);
    const a = await this.tree.person(tree, staffId);
    const day = dayText && /^\d{4}-\d{2}-\d{2}$/.test(dayText) ? dayText : istDayKey(now);
    const from = istStartOfDay(day);
    const rows = await this.prisma.callRecord.findMany({
      where: { staffId: a.id, createdAt: { gte: from, lt: new Date(from.getTime() + DAY_MS) } },
      select: { id: true, code: true, createdAt: true, direction: true, answered: true, durationSec: true, subjectType: true, subjectId: true, recordingStoragePath: true, recordingDeletedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const ids = (type: string) => rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId!);
    const [seekers, businesses, partners] = await Promise.all([
      ids('job_seeker').length ? this.prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: { id: true, code: true } }) : [],
      ids('business').length ? this.prisma.business.findMany({ where: { id: { in: ids('business') } }, select: { id: true, code: true } }) : [],
      ids('referral').length ? this.prisma.referral.findMany({ where: { id: { in: ids('referral') } }, select: { id: true, code: true } }) : [],
    ]);
    const codeOf = (type: string | null, id: string | null) =>
      (type === 'job_seeker' ? seekers : type === 'business' ? businesses : type === 'referral' ? partners : []).find((r) => r.id === id)?.code ?? null;
    return {
      date: day,
      calls: rows.map((r) => ({
        id: r.id,
        code: r.code,
        at: r.createdAt.toISOString(),
        direction: r.direction,
        answered: r.answered,
        durationSec: r.durationSec,
        subject: r.subjectType ? { type: r.subjectType, id: r.subjectId, code: codeOf(r.subjectType, r.subjectId) } : null,
        hasRecording: Boolean(r.recordingStoragePath && !r.recordingDeletedAt),
      })),
    };
  }

  async agent(actor: Actor, staffId: string, now: Date) {
    const tree = await this.tree.load(actor.id);
    const a = await this.tree.person(tree, staffId);
    if (a.role !== 'call_agent' && a.role !== 'field_agent') throw new BadRequestException('That person is not an agent');
    const { m, range } = this.monthRange(now);
    const [main, att, bal, notes, dayRows, calls, flagRows, followUps, stuck] = await Promise.all([
      this.mainTarget(a, m, range),
      this.plan.attendanceTotals([a.id], m.from, now, now),
      this.leave.balance(a.id),
      this.notesFor(a.id),
      this.days.rowsBetween(a.id, dbDate(m.from), dbDate(now)),
      this.prisma.callRecord.findMany({ where: { staffId: a.id, createdAt: { gte: m.from, lte: now } }, select: { answered: true, durationSec: true } }),
      this.prisma.reviewFlag.findMany({ where: { raisedForStaffId: a.id, raisedAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }, select: { kind: true, status: true }, orderBy: { raisedAt: 'desc' } }),
      this.prisma.followUpTask.count({ where: { assignedStaffId: a.id, status: 'pending', dueAt: { lt: now } } }),
      this.prisma.jobSeeker.count({ where: { registeredByStaffId: a.id, status: { in: ['lead', 'consented', 'pending_activation'] }, paymentReceivedAt: null, anonymisedAt: null, createdAt: { lte: new Date(now.getTime() - DAY_MS), gte: new Date(now.getTime() - 30 * DAY_MS) } } }),
    ]);
    const c = main.counts;
    const t = main.targetRow;
    const answered = calls.filter((x) => x.answered);
    const targets =
      a.role === 'call_agent'
        ? // Owner, 21 Dec 2026: a call agent's targets are his scorecard's 10 metrics and points for his current period.
          (main.scorecard?.metrics ?? []).map((cell) => ({
            key: cell.key,
            label: cell.label,
            target: cell.target ? cell.target.min : null,
            done: cell.value ?? 0,
            stillToDo: cell.target && cell.value !== null ? Math.max(0, cell.target.min - cell.value) : null,
            needPerDay: null,
            doingPerDay: 0,
            atThisSpeed: cell.value ?? 0,
            extra: null,
            verdict: cell.target === null ? 'no_target' : cell.rag === 'green' ? 'yes' : 'short',
            rag: cell.rag,
            unit: cell.unit,
          }))
        : [
            { key: 'placed', label: 'Placements closed', ...forecast(c.placed, t?.placementsClosed ?? null, m) },
            { key: 'paid', label: 'Paid and ID checked', ...forecast(c.paid, t?.candidatesActivated ?? null, m) },
            { key: 'businesses', label: 'Businesses signed up', ...forecast(c.businessesSignedUp, null, m) },
            { key: 'vacancies', label: 'Vacancies captured', ...forecast(c.vacancies, t?.vacanciesCaptured ?? null, m) },
          ];
    const flagCounts = new Map<string, { open: number; resolved: number }>();
    for (const f of flagRows) {
      const e = flagCounts.get(f.kind) ?? { open: 0, resolved: 0 };
      if (f.status === 'open') e.open += 1;
      else e.resolved += 1;
      flagCounts.set(f.kind, e);
    }
    return {
      /** Work queue (21 Dec 2026), call agents only. */
      workQueue: (await workQueuesOf(this.prisma, [a.id])).get(a.id) ?? null,
      staff: { id: a.id, code: a.code, name: a.name, role: a.role, isIntern: a.isIntern },
      team: a.team,
      teamLeadId: a.teamLeadId,
      teams: tree.leads.map((l) => ({ id: l.id, team: l.team, name: l.name })),
      month: { year: m.year, month: m.month, dayOfMonth: m.dayOfMonth, daysInMonth: m.daysInMonth },
      main: { metric: main.metric, done: main.done, target: main.target, atThisSpeed: main.forecast.atThisSpeed, pace: main.pace },
      scorecard: main.scorecard,
      lateLogins: att.lateLogins,
      lateMinutes: att.lateMinutes,
      lostSeconds: att.lostSeconds,
      leaveLeft: { casual: bal.casual.left, emergency: bal.emergency.left },
      // QA BUG-MGR-02 (14 Dec 2026): registeredAndPaid is bound to this same registered-in-month
      // cohort, never periodCounts.paid's independent guaranteeStartsAt cohort (see work-credit.ts).
      registerToPay: outOfHundred(c.registeredAndPaid, c.registered),
      targets,
      attendance: dayRows
        .filter((d) => !['weekly_off', 'holiday'].includes(d.dayType))
        .map((d) => ({ id: d.id, date: d.date, loginAt: d.loginAt, lateMinutes: d.lateMinutes, productionSeconds: d.productionSeconds, dayType: d.dayType, countsAs: countsAs(d), shortfallSeconds: Math.max(0, d.shortfallSeconds - d.makeUpSeconds) })),
      quality: {
        averageTalkSeconds: average(answered.map((x) => x.durationSec ?? 0)),
        callsThisMonth: calls.length,
        stuckRegistrations: stuck,
        followUpsOverdue: followUps,
        flags: [...flagCounts.entries()].map(([kind, n]) => ({ kind, ...n })),
      },
      notes,
    };
  }

  /** MG-Staff: everyone in the tree with role, team, who they report to and the account state. */
  async staff(actor: Actor, now: Date) {
    const tree = await this.tree.load(actor.id);
    const rows = tree.ids.length
      ? await this.prisma.staff.findMany({
          where: { id: { in: tree.ids } },
          select: {
            id: true,
            code: true,
            name: true,
            role: true,
            isIntern: true,
            status: true,
            lockedUntil: true,
            lockedByStaffId: true,
            lockedReason: true,
            failedLoginCount: true,
            reportsToId: true,
            teamLeadId: true,
            joinedOn: true,
            devices: { where: { status: { in: ['pending', 'approved'] } }, select: { id: true, label: true, platform: true, status: true, requestedAt: true } },
          },
        })
      : [];
    const bossIds = [...new Set(rows.map((r) => r.reportsToId).filter((x): x is string => Boolean(x)))];
    const bosses = bossIds.length ? await this.prisma.staff.findMany({ where: { id: { in: bossIds } }, select: { id: true, name: true, role: true } }) : [];
    const leavers = await this.tree.leavers(actor.id);
    // Why each person was deactivated: the newest "staff.deactivated" audit row's reason (the first one found per person).
    const leftReasons = new Map<string, string>();
    if (leavers.length) {
      const audits = await this.prisma.auditLog.findMany({
        where: { entityType: 'staff', action: 'staff.deactivated', entityCode: { in: leavers.map((p) => p.code) } },
        orderBy: { createdAt: 'desc' },
        select: { entityCode: true, reason: true },
      });
      for (const a of audits) if (a.entityCode && a.reason && !leftReasons.has(a.entityCode)) leftReasons.set(a.entityCode, a.reason);
    }
    const queues = await workQueuesOf(this.prisma, tree.ids);
    const order = (p: TreePerson) => `${p.team ?? 'zz'}|${p.role === 'team_lead' ? 0 : 1}|${p.name}`;
    const people = [...tree.people].sort((x, y) => order(x).localeCompare(order(y)));
    return {
      manager: tree.manager,
      rows: people.map((p) => {
        const r = rows.find((x) => x.id === p.id);
        const boss = r?.reportsToId ? bosses.find((b) => b.id === r.reportsToId) : null;
        const lockedByManager = Boolean(r?.lockedByStaffId);
        const timedLock = Boolean(r?.lockedUntil && r.lockedUntil.getTime() > now.getTime());
        const pendingDevice = r?.devices.find((d) => d.status === 'pending') ?? null;
        let state: string = r ? staffState({ status: r.status, lockedUntil: r.lockedUntil }, now) : 'active';
        if (lockedByManager) state = 'locked';
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          role: p.role,
          isIntern: p.isIntern,
          team: p.team,
          teamLeadId: p.teamLeadId,
          reportsTo: boss ? { id: boss.id, name: boss.name, role: boss.role, isYou: boss.id === actor.id } : null,
          state,
          locked: lockedByManager || timedLock
            ? { byManager: lockedByManager, until: timedLock ? (r?.lockedUntil as Date).toISOString() : null, reason: r?.lockedReason ?? (lockedByManager ? null : `${r?.failedLoginCount ?? 0} wrong passwords`) }
            : null,
          pendingDevice: pendingDevice ? { id: pendingDevice.id, label: pendingDevice.label, platform: pendingDevice.platform, requestedAt: pendingDevice.requestedAt?.toISOString() ?? null } : null,
          approvedDevices: (r?.devices ?? []).filter((d) => d.status === 'approved').map((d) => ({ id: d.id, label: d.label, platform: d.platform })),
          joinedOn: r?.joinedOn ? r.joinedOn.toISOString().slice(0, 10) : null,
          /** Work queue (21 Dec 2026), call agents only. */
          workQueue: queues.get(p.id) ?? null,
        };
      }),
      /** 5 Dec (Manager plan S7): people who left, for the "Left / inactive" filter and Reactivate. */
      leftRows: leavers.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        role: p.role,
        isIntern: p.isIntern,
        team: tree.people.find((x) => x.id === (p.teamLeadId ?? p.reportsToId))?.team ?? null,
        teamLeadId: p.teamLeadId,
        reportsTo: null,
        state: 'deactivated',
        locked: null,
        pendingDevice: null,
        approvedDevices: [],
        joinedOn: null,
        leftOn: p.deactivatedAt ? p.deactivatedAt.toISOString() : null,
        /** The reason typed when the account was deactivated (from the audit log; null when none was given). */
        leftReason: leftReasons.get(p.code) ?? null,
      })),
      /** Who a new person can report to: a Team Lead (for agents) or the Manager (for a new Team Lead). */
      // A Team Lead who has not signed in yet can already be chosen (labelled "(not signed in yet)").
      reportsToOptions: [
        ...tree.leads.map((l) => ({ id: l.id, name: l.name, role: 'team_lead', team: l.team, notSignedInYet: tree.people.find((p) => p.id === l.id)?.status === 'pending_invite' })),
        { id: tree.manager.id, name: tree.manager.name, role: 'manager', team: null, notSignedInYet: false },
      ],
      creatableRoles: ['team_lead', 'call_agent', 'field_agent'],
    };
  }

  /** MG-Attendance: everyone in the tree on one day (or totals for a longer period). */
  async attendance(actor: Actor, range: DateRange, now: Date) {
    const tree = await this.tree.load(actor.id);
    const from = dbDate(range.from);
    const to = dbDate(range.to);
    const single = from.getTime() === to.getTime();
    const today = dbDate(now);
    const rows = [];
    let lostToday = 0;
    // Owner accounts have no attendance (owner decision 14 Nov).
    const tracked = tree.people.filter((p) => !p.isOwnerAccount);
    for (const p of tracked) {
      const d = await this.days.rowsBetween(p.id, from, to);
      const day = single ? (d[0] ?? null) : null;
      rows.push({
        staff: { id: p.id, code: p.code, name: p.name, role: p.role, isIntern: p.isIntern },
        team: p.team,
        dayId: day?.id ?? null,
        loginAt: day?.loginAt ?? null,
        logoutAt: day?.logoutAt ?? null,
        dayType: day?.dayType ?? null,
        countsAs: single ? (day ? countsAs(day) : from.getTime() <= today.getTime() ? 'Not logged in' : '—') : null,
        change: day?.change ?? null,
        productionSeconds: d.reduce((s, x) => s + x.productionSeconds, 0),
        lateMinutes: d.reduce((s, x) => s + x.lateMinutes, 0),
        lateDays: d.filter((x) => x.lateMinutes > 0).length,
        // Whole and half days (a half day of leave is half leave, half a working day).
        fullDays: d.reduce((s, x) => s + dayTally(x).fullHalves / 2, 0),
        halfDays: d.reduce((s, x) => s + dayTally(x).halfDays, 0),
        absentDays: d.reduce((s, x) => s + dayTally(x, x.date < istDayKey(now)).absentHalves / 2, 0),
        leaveDays: d.reduce((s, x) => s + leaveHalvesOf(x).total / 2, 0),
        lostSeconds: d.reduce((s, x) => s + lostSeconds(x), 0),
      });
    }
    const todayRange = { from: istStartOfDay(istDayKey(now)), to: now };
    const week = weekBuckets(now, 1)[0];
    const [todayTotals, weekTotals] = await Promise.all([
      this.plan.attendanceTotals(tree.ids, todayRange.from, todayRange.to, now),
      this.plan.attendanceTotals(tree.ids, week.from, week.to, now),
    ]);
    lostToday = todayTotals.lostSeconds;
    return {
      from: istDayKey(range.from),
      to: istDayKey(range.to),
      singleDay: single,
      teams: tree.leads.map((l) => ({ id: l.id, team: l.team })),
      rows,
      summary: {
        people: tracked.length,
        atWork: single ? rows.filter((r) => r.loginAt).length : null,
        lateLogins: rows.reduce((s, r) => s + r.lateDays, 0),
        missing: single ? rows.filter((r) => r.countsAs === 'Not logged in' || r.dayType === 'absent').length : rows.reduce((s, r) => s + r.absentDays, 0),
        lostSeconds: rows.reduce((s, r) => s + r.lostSeconds, 0),
        lostTodaySeconds: lostToday,
        lostThisWeekSeconds: weekTotals.lostSeconds,
      },
    };
  }

  /** MG-LoginCodes: tiles and every code given to people in the tree in the period (the codes themselves are never stored). */
  async loginCodes(actor: Actor, range: DateRange, now: Date) {
    const tree = await this.tree.load(actor.id);
    const ids = tree.ids.length ? tree.ids : ['00000000-0000-0000-0000-000000000000'];
    // 5 Dec (browser test S15): "Codes given" follows the picked period (the field keeps its old name).
    const [waiting, codesToday, locked, given] = await Promise.all([
      this.prisma.loginCodeRequest.count({ where: { staffId: { in: ids }, status: 'pending', expiresAt: { gt: now } } }),
      this.prisma.loginCodeRequest.count({ where: { staffId: { in: ids }, revealedAt: { gte: range.from, lte: range.to.getTime() > now.getTime() ? now : range.to } } }),
      this.prisma.staff.count({ where: { id: { in: ids }, OR: [{ lockedUntil: { gt: now } }, { lockedByStaffId: { not: null } }] } }),
      this.prisma.loginCodeRequest.findMany({
        where: { staffId: { in: ids }, revealedAt: { gte: range.from, lte: range.to } },
        include: {
          staff: { select: { id: true, name: true, code: true } },
          revealedByStaff: { select: { id: true, name: true, role: true } },
          staffDevice: { select: { label: true } },
        },
        orderBy: { revealedAt: 'desc' },
        take: 500,
      }),
    ]);
    return {
      summary: { waiting, codesToday, locked },
      codes: given.map((r) => ({
        id: r.id,
        at: (r.revealedAt as Date).toISOString(),
        to: r.staff,
        givenBy: r.revealedByStaff ? { ...r.revealedByStaff, isYou: r.revealedByStaff.id === actor.id } : null,
        device: r.staffDevice.label,
        used: Boolean(r.usedAt),
      })),
    };
  }

  // ------------------------------------------------------------- notes

  async notesFor(staffId: string) {
    const rows = await this.prisma.staffCoachingNote.findMany({
      where: { staffId },
      include: { author: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({ id: r.id, kind: r.kind, text: r.text, createdAt: r.createdAt.toISOString(), author: r.author }));
  }

  /**
   * A coaching note or a written warning about someone in the Manager's tree
   * (guide, People: "coaching notes and warnings, seen by the agent's Team
   * Lead and Managers"; a Team Lead cannot give a written warning — the
   * Manager decides). Audit-logged without the note's text.
   */
  async addNote(actor: Actor, staffId: string, body: { kind?: unknown; text?: unknown }, now: Date) {
    const kind = body?.kind === undefined ? 'note' : body.kind;
    if (typeof kind !== 'string' || !(NOTE_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException("kind is 'note' or 'written_warning'");
    }
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) throw new BadRequestException(kind === 'written_warning' ? 'Write what the warning is for' : 'Write the note');
    if (text.length > MAX_NOTE_LENGTH) throw new BadRequestException(`A note is at most ${MAX_NOTE_LENGTH} characters`);
    const tree = await this.tree.load(actor.id);
    const person = await this.tree.person(tree, staffId);
    if (person.id === actor.id) throw new ForbiddenException('You cannot write a note about yourself');
    const note = await this.prisma.staffCoachingNote.create({
      data: { staffId: person.id, authorStaffId: actor.id, kind, text, createdAt: now },
    });
    await this.audit.log({
      actorId: actor.id,
      action: kind === 'written_warning' ? 'staff.written_warning_given' : 'staff.coaching_note_added',
      entityType: 'staff',
      entityCode: person.code,
      before: null,
      after: { coachingNoteId: note.id, kind },
    });
    return { id: note.id, kind: note.kind, text: note.text, createdAt: note.createdAt.toISOString() };
  }
}

export type { ManagerTree };
