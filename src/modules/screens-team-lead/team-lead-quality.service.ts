import { shownNumber } from '../../common/phone/shown-number';
import { notFutureJoiner } from '../staff/future-joiner';
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { qualityAuditorScopeIds } from '../../common/rbac/quality-scope';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QualityBellsService } from '../quality-feedback/quality-bells.service';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { Actor, Member, TeamLeadScreensService } from './team-lead-screens.service';
import { TeamLeadChecksService } from './team-lead-checks.service';
import { weekStartKey } from './quality-periods';
import { loadQualitySettings } from './quality-settings';
import {
  AUDIT_TYPE_LABELS,
  AuditType,
  COACHING_ACTIONS,
  NOTICE_ITEM,
  QUALITY_FORM_VERSION,
  QUALITY_PASS_MARK,
  QualityAuditKind,
  QualitySettings,
  auditTypeOf,
  QUALITY_DEAD_CALL_SEC,
  QUALITY_MEDIUM_CALL_SEC,
  QUALITY_SHORT_CALL_SEC,
  QualityFormError,
  containsPhoneNumber,
  parseAnswers,
  maskPhonesInText,
  parseCritical,
  qualityForm,
  scoreAudit,
} from './quality';

const DAY_MS = 24 * 3600 * 1000;
const PAGE_SIZE = 50;
const MAX_RANGE_DAYS = 93;
/** Phone interviews (3-way, nobody from Laboura talks) are left out of every count and audit. */
const PHONE_INTERVIEW = 'phone_interview';
const NOT_PHONE_INTERVIEW: Prisma.CallRecordWhereInput = { OR: [{ purpose: null }, { purpose: { not: PHONE_INTERVIEW } }] };
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const OUTCOMES = ['interested', 'accepted_offer', 'rejected_offer', 'callback_requested', 'not_interested', 'working_now', 'wrong_number', 'do_not_call', 'busy', 'switched_off', 'other'];
/** Old length keys, still accepted so nothing built on them breaks. */
const LENGTHS: Record<string, [number, number | null]> = { under30: [0, 30], '30to180': [30, 180], '180to600': [180, 600], over600: [600, null] };
/** The call-length filters (9 Dec 2026): answered calls by talk time. `dead` also takes an answered call with no length. */
const LENGTH_BANDS: Record<string, [number, number | null]> = {
  dead: [0, QUALITY_DEAD_CALL_SEC],
  short: [QUALITY_DEAD_CALL_SEC, QUALITY_SHORT_CALL_SEC],
  medium: [QUALITY_SHORT_CALL_SEC, QUALITY_MEDIUM_CALL_SEC],
  long: [QUALITY_MEDIUM_CALL_SEC, null],
};
const AUDITABLE_ROLES = ['call_agent', 'field_agent', 'team_lead'];

/** One person in an auditor's scope: an agent (Team Lead and Manager) or a Team Lead (Manager only). */
export interface ScopeMember extends Member {
  /** The Team Lead's name for an agent seen by a Manager; null otherwise. */
  teamLeadName: string | null;
}

interface Scope {
  /** Shown on the board: active people. */
  members: ScopeMember[];
  /** Whose calls the actor may open and audit: the members plus, for a Manager, people who have left his tree's teams. */
  ids: Set<string>;
}

/** Which call-length band a talk time is in, for answered calls (`null` talk time counts as dead). */
export function lengthBand(durationSec: number | null): 'dead' | 'short' | 'medium' | 'long' {
  const sec = durationSec ?? 0;
  if (sec < QUALITY_DEAD_CALL_SEC) return 'dead';
  if (sec < QUALITY_SHORT_CALL_SEC) return 'short';
  if (sec < QUALITY_MEDIUM_CALL_SEC) return 'medium';
  return 'long';
}

function single(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be text`);
  return value;
}

function last4(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export interface QualityRange {
  from: string;
  to: string;
  start: Date;
  end: Date;
  days: number;
}

/**
 * T-Quality and MG-Quality (call audit, 9 Dec 2026 plan): the counts per agent, each agent's calls with filters, one
 * call with its audit, and saving an audit with the weighted form (quality.ts). Nothing is picked for the auditor: he
 * chooses calls from the list. A Team Lead sees only his own team's agents, a Manager his whole tree (Team Leads too);
 * another team's or tree's call is 404, nobody audits his own calls (403), only the CEO audits a Manager's calls, and
 * every audit is audit-logged.
 *
 * One audit per person per call (owner decision, 9 Dec 2026; replaces "the first auditor owns the audit"): a call may be
 * audited by several people, each saves and changes only his OWN audit (a body `auditId` that is someone else's is 409),
 * every audit stores its `auditType` (the auditor's role when he saved it) and a revision history, and an audit with an
 * open review cannot be edited. Every call list answer carries the "Audited" badge data, `audits`, one row per audit.
 */
@Injectable()
export class TeamLeadQualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly audit: AuditService,
    private readonly screens: TeamLeadScreensService,
    private readonly checks: TeamLeadChecksService,
    private readonly bells: QualityBellsService,
  ) {}

  /** The quality settings in force (CEO settings, or the defaults in quality.ts). */
  settings(now: Date = this.clock.now()): Promise<QualitySettings> {
    return loadQualitySettings(this.prisma, now);
  }

  /** The Monday (IST day key) of the week a day key is in. */
  private weekStartKey(dayKey: string): string {
    return weekStartKey(dayKey);
  }

  /**
   * Who the actor audits. Team Lead: his agents. Manager: everyone in his tree except himself. Quality Auditor: the
   * agents and Team Leads under the one Manager he reports to (never the Manager, never himself). Anyone else: refused.
   */
  async scope(actor: Actor): Promise<Scope> {
    if (actor.role === 'team_lead') {
      const members = (await this.screens.members(actor)).map((m) => ({ ...m, teamLeadName: null }));
      return { members, ids: new Set(members.map((m) => m.id)) };
    }
    // 19 Dec 2026 (owner): the CEO scores recordings from his Call center. He audits everyone, Managers too
    // ("only the CEO audits a Manager's calls"), never himself; owner accounts and Finance/HR are not call staff.
    if (actor.role === 'ceo') {
      const rows = await this.prisma.staff.findMany({
        where: { id: { not: actor.id }, role: { in: [...AUDITABLE_ROLES, 'manager'] }, status: { not: 'deactivated' } },
        select: { id: true, code: true, name: true, role: true, isOwnerAccount: true, reportsToId: true },
        orderBy: [{ role: 'desc' }, { name: 'asc' }],
      });
      const leadName = new Map(rows.filter((r) => r.role === 'team_lead').map((r) => [r.id, r.name]));
      const members = rows.map((r) => ({ id: r.id, code: r.code, name: r.name, role: r.role, isOwnerAccount: r.isOwnerAccount, teamLeadName: r.role === 'team_lead' || r.role === 'manager' ? null : (leadName.get(r.reportsToId ?? '') ?? null) }));
      return { members, ids: new Set(rows.map((r) => r.id)) };
    }
    if (actor.role !== 'manager' && actor.role !== 'quality_auditor') throw new ForbiddenException('Call audits are for Team Leads, Managers and Quality Auditors');
    const tree = actor.role === 'manager' ? (await managerTreeIds(this.prisma, actor.id)).filter((id) => id !== actor.id) : await qualityAuditorScopeIds(this.prisma, actor.id);
    const rows = await this.prisma.staff.findMany({
      where: { id: { in: tree }, role: { in: AUDITABLE_ROLES } },
      select: { id: true, code: true, name: true, role: true, isOwnerAccount: true, status: true, reportsToId: true },
      orderBy: [{ role: 'desc' }, { name: 'asc' }],
    });
    const leadName = new Map(rows.filter((r) => r.role === 'team_lead').map((r) => [r.id, r.name]));
    const members = rows
      .filter((r) => r.status !== 'deactivated')
      .map((r) => ({ id: r.id, code: r.code, name: r.name, role: r.role, isOwnerAccount: r.isOwnerAccount, teamLeadName: r.role === 'team_lead' ? null : (leadName.get(r.reportsToId ?? '') ?? null) }));
    return { members, ids: new Set(rows.map((r) => r.id)) };
  }

  private async requireMember(actor: Actor, staffId: string): Promise<ScopeMember> {
    const member = (await this.scope(actor)).members.find((m) => m.id === staffId);
    if (!member) throw new NotFoundException(actor.role === 'team_lead' ? 'Not an agent in your team' : actor.role === 'manager' ? 'Not a person in your teams' : 'Not a person in your Manager\'s teams');
    return member;
  }

  /** from / to are IST day keys (inclusive). Default: this week, Monday to today. */
  range(fromRaw: unknown, toRaw: unknown): QualityRange {
    const now = this.clock.now();
    const today = istDayKey(now);
    const from = single(fromRaw, 'from');
    const to = single(toRaw, 'to');
    if ((from && !DAY_KEY.test(from)) || (to && !DAY_KEY.test(to))) throw new BadRequestException('from and to are dates like 2026-12-09');
    const fromKey = from ?? this.weekStartKey(today);
    const toKey = to ?? today;
    const start = istStartOfDay(fromKey);
    const end = new Date(istStartOfDay(toKey).getTime() + DAY_MS);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('from and to must be real dates');
    if (end.getTime() <= start.getTime()) throw new BadRequestException('"to" is before "from"');
    const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
    if (days > MAX_RANGE_DAYS) throw new BadRequestException(`Pick at most ${MAX_RANGE_DAYS} days`);
    return { from: fromKey, to: toKey, start, end, days };
  }

  // -------------------------------------------------------------- averages by kind of audit (read-only)

  /**
   * "By audit type" (audit feedback plan 4.4): per person, the average score of the audits he received from a Team Lead,
   * a Quality Auditor and a Manager (a CEO audit counts with the Manager's), and overall. A critical fail counts as 0.
   * Manager: his own tree; CEO: everyone. Read-only, no bell, no export. `staffId` narrows it to one person (404 if he is
   * not in the viewer's scope).
   */
  async byType(actor: Actor, query: { from?: unknown; to?: unknown; staffId?: unknown }) {
    if (actor.role !== 'manager' && actor.role !== 'ceo') throw new ForbiddenException('Only a Manager or the CEO sees the averages by audit type');
    const range = this.range(query.from, query.to);
    let members: { id: string; code: string | null; name: string; role: string; teamLeadName: string | null; teamLeadId: string | null }[];
    if (actor.role === 'manager') {
      const tree = (await managerTreeIds(this.prisma, actor.id)).filter((id) => id !== actor.id);
      members = await this.byTypeMembers(tree);
    } else {
      const everyone = await this.prisma.staff.findMany({ where: { role: { in: AUDITABLE_ROLES }, status: { not: 'deactivated' }, ...notFutureJoiner() }, select: { id: true } });
      members = await this.byTypeMembers(everyone.map((r) => r.id));
    }
    const wanted = single(query.staffId, 'staffId');
    if (wanted) {
      members = members.filter((m) => m.id === wanted);
      if (!members.length) throw new NotFoundException('Not a person in your scope');
    }
    const ids = members.map((m) => m.id);
    const audits = ids.length
      ? await this.prisma.callQualityScore.findMany({
          where: { staffId: { in: ids }, createdAt: { gte: range.start, lt: range.end } },
          select: { staffId: true, score: true, criticalFails: true, auditType: true },
        })
      : [];
    const kindOf = (t: string | null): 'team_lead' | 'quality_auditor' | 'manager' | null => (t === 'team_lead' ? 'team_lead' : t === 'quality_auditor' ? 'quality_auditor' : t === 'manager' || t === 'ceo' ? 'manager' : null);
    const points = (a: { score: number; criticalFails: string[] }) => (a.criticalFails.length > 0 ? 0 : a.score);
    const avg = (list: { score: number; criticalFails: string[] }[]) => ({ n: list.length, avg: list.length ? Math.round(list.reduce((sum, a) => sum + points(a), 0) / list.length) : null });
    const rowFor = (list: typeof audits) => ({
      teamLead: avg(list.filter((a) => kindOf(a.auditType) === 'team_lead')),
      auditor: avg(list.filter((a) => kindOf(a.auditType) === 'quality_auditor')),
      manager: avg(list.filter((a) => kindOf(a.auditType) === 'manager')),
      overall: avg(list),
    });
    const person = (m: (typeof members)[number]) => ({ staff: { id: m.id, code: m.code, name: m.name, role: m.role }, ...rowFor(audits.filter((a) => a.staffId === m.id)) });
    const leads = members.filter((m) => m.role === 'team_lead');
    const groupKeys = [...new Set([...leads.map((l) => l.id), ...members.filter((m) => m.role !== 'team_lead').map((m) => m.teamLeadId ?? 'none')])];
    const teams = groupKeys.map((key) => {
      const lead = leads.find((l) => l.id === key) ?? null;
      const agents = members.filter((m) => m.role !== 'team_lead' && (m.teamLeadId ?? 'none') === key);
      const teamAudits = audits.filter((a) => agents.some((m) => m.id === a.staffId));
      return {
        teamLead: lead ? { id: lead.id, name: lead.name, ...rowFor(audits.filter((a) => a.staffId === lead.id)) } : null,
        agents: agents.map(person),
        team: rowFor(teamAudits),
      };
    });
    return { range: { from: range.from, to: range.to }, teams };
  }

  private async byTypeMembers(candidateIds: string[]) {
    const rows = await this.prisma.staff.findMany({
      where: { id: { in: candidateIds }, role: { in: AUDITABLE_ROLES }, status: { not: 'deactivated' }, ...notFutureJoiner() },
      select: { id: true, code: true, name: true, role: true, reportsToId: true },
      orderBy: [{ role: 'desc' }, { name: 'asc' }],
    });
    const leadName = new Map(rows.filter((r) => r.role === 'team_lead').map((r) => [r.id, r.name]));
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, role: r.role, teamLeadId: r.role === 'team_lead' ? null : (leadName.has(r.reportsToId ?? '') ? r.reportsToId : null), teamLeadName: r.role === 'team_lead' ? null : (leadName.get(r.reportsToId ?? '') ?? null) }));
  }

  // -------------------------------------------------------------- the team board

  async board(actor: Actor, query: { from?: unknown; to?: unknown }) {
    const { members: team } = await this.scope(actor);
    const ids = team.map((m) => m.id);
    const range = this.range(query.from, query.to);
    const now = this.clock.now();
    const kind = actor.role as QualityAuditKind;
    const settings = await this.settings(now);
    const targetDef = settings.targets[kind];
    const todayKey = istDayKey(now);
    // Team Lead: his own audits this week (Mon to Sun); Manager: his own spot checks this month.
    const weekStart = istStartOfDay(targetDef.period === 'week' ? this.weekStartKey(todayKey) : `${todayKey.slice(0, 8)}01`);
    const calls = await this.prisma.callRecord.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: range.start, lt: range.end }, ...NOT_PHONE_INTERVIEW },
      select: { staffId: true, direction: true, answered: true, durationSec: true, agentOutcome: true },
    });
    const audits = await this.prisma.callQualityScore.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: range.start, lt: range.end } },
      select: { staffId: true, score: true, criticalFails: true },
    });
    // The weekly target (this IST week Monday to Sunday, whatever dates are picked): audits each person received, from anyone.
    // A CEO audit counts toward the Manager's monthly spot check (owner decision 9 Dec 2026).
    const weekAudits = await this.prisma.callQualityScore.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: weekStart }, OR: kind === 'manager' ? [{ scoredByStaffId: actor.id }, { auditType: 'ceo' }] : [{ scoredByStaffId: actor.id }] },
      select: { staffId: true, scoredByStaffId: true },
    });
    const openFlags = await this.prisma.reviewFlag.findMany({ where: { kind: 'call_flagged', status: 'open', raisedForStaffId: { in: ids } }, select: { raisedForStaffId: true } });
    const dialpad = await this.prisma.fieldDialpadCall.findMany({
      where: { staffId: { in: ids }, startedAt: { gte: range.start, lt: range.end } },
      select: { staffId: true, madeCall: true },
    });
    const weeklyTarget = targetDef.perPerson;
    const agents = team.map((member) => {
      const mine = calls.filter((c) => c.staffId === member.id);
      const answered = mine.filter((c) => c.answered);
      const done = audits.filter((a) => a.staffId === member.id);
      const pad = dialpad.filter((d) => d.staffId === member.id);
      const weekDone = weekAudits.filter((a) => a.staffId === member.id).length;
      const bands = answered.map((c) => lengthBand(c.durationSec));
      return {
        staff: { id: member.id, code: member.code, name: member.name, role: member.role },
        teamLead: member.teamLeadName,
        calls: mine.length,
        in: mine.filter((c) => c.direction === 'inbound').length,
        out: mine.filter((c) => c.direction === 'outbound').length,
        notAnswered: mine.filter((c) => c.direction === 'outbound' && (!c.answered || c.agentOutcome === 'busy' || c.agentOutcome === 'switched_off')).length,
        unanswered: mine.filter((c) => !c.answered).length,
        answered: answered.length,
        dead: bands.filter((b) => b === 'dead').length,
        short: bands.filter((b) => b === 'short').length,
        medium: bands.filter((b) => b === 'medium').length,
        long: bands.filter((b) => b === 'long').length,
        avgTalkSec: answered.length ? Math.round(answered.reduce((sum, c) => sum + (c.durationSec ?? 0), 0) / answered.length) : null,
        audited: done.length,
        auditsDone: weekDone,
        auditsTarget: weeklyTarget,
        auditsLeft: Math.max(0, weeklyTarget - weekDone),
        score: done.length ? Math.round(done.reduce((sum, a) => sum + a.score, 0) / done.length) : null,
        criticalFails: done.filter((a) => a.criticalFails.length > 0).length,
        openFlags: openFlags.filter((f) => f.raisedForStaffId === member.id).length,
        dialpad: member.role === 'field_agent' ? { total: pad.length, made: pad.filter((d) => d.madeCall === true).length, notMade: pad.filter((d) => d.madeCall === false).length } : null,
      };
    });
    const scored = audits.filter((a) => ids.includes(a.staffId));
    // The target counts people who carry targets: owner accounts are in the lists, not in the target (owner decision 14 Nov).
    const tracked = team.filter((m) => !m.isOwnerAccount).map((m) => m.id);
    const weekDoneTracked = weekAudits.filter((a) => tracked.includes(a.staffId)).length;
    const weekTarget = weeklyTarget * tracked.length;
    // Critical fails of the month, newest first, with a link to the call (the Manager's list).
    const failRows = await this.prisma.callQualityScore.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: istStartOfDay(`${istDayKey(now).slice(0, 8)}01`) }, NOT: { criticalFails: { isEmpty: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      select: { callRecordId: true, staffId: true, score: true, criticalFails: true, updatedAt: true },
    });
    const failCalls = failRows.length ? await this.prisma.callRecord.findMany({ where: { id: { in: failRows.map((r) => r.callRecordId) } }, select: { id: true, code: true } }) : [];
    return {
      form: { ...qualityForm(), targets: settings.targets },
      range: { from: range.from, to: range.to },
      summary: {
        /** Audits still to do in the target period (the sidebar badge and T-Home): target minus done, never below 0. */
        auditsLeft: Math.max(0, weekTarget - weekDoneTracked),
        auditsTarget: weekTarget,
        auditsDone: weekDoneTracked,
        perAgentTarget: weeklyTarget,
        /** What the target counts: the viewer's own audits, per person, in a Monday-Sunday week or a calendar month. */
        targetPeriod: targetDef.period,
        auditKind: kind,
        agents: team.length,
        calls: agents.reduce((sum, a) => sum + a.calls, 0),
        in: agents.reduce((sum, a) => sum + a.in, 0),
        out: agents.reduce((sum, a) => sum + a.out, 0),
        audited: scored.length,
        teamScore: scored.length ? Math.round(scored.reduce((sum, a) => sum + a.score, 0) / scored.length) : null,
        criticalFails: scored.filter((a) => a.criticalFails.length > 0).length,
      },
      agents,
      criticalFailList: failRows.map((r) => ({
        callId: r.callRecordId,
        callCode: failCalls.find((c) => c.id === r.callRecordId)?.code ?? null,
        agent: team.find((m) => m.id === r.staffId)?.name ?? null,
        score: r.score,
        criticalFails: r.criticalFails,
        at: r.updatedAt.toISOString(),
      })),
    };
  }

  // -------------------------------------------------------------- one agent's calls

  async agentCalls(actor: Actor, staffId: string, q: Record<string, unknown>) {
    const member = await this.requireMember(actor, staffId);
    return this.callList(actor, [staffId], member, q);
  }

  /**
   * The Quality Auditor's audit queue (9 Dec 2026): recorded calls by anyone in his scope that he has not audited
   * himself, newest first, with the same filters as one agent's list. `agentId` narrows it to one person (404 outside
   * his scope). The "Audited" badge on a row says who else already audited it. Default dates: this month so far.
   */
  async queue(actor: Actor, q: Record<string, unknown>) {
    const { ids } = await this.scope(actor);
    const agentId = single(q.agentId, 'agentId');
    if (agentId && !ids.has(agentId)) throw new NotFoundException('Not a person in your Manager\'s teams');
    const today = istDayKey(this.clock.now());
    const wanted = { ...q, from: single(q.from, 'from') ?? `${today.slice(0, 8)}01`, to: single(q.to, 'to') ?? today, recording: 'yes', audited: single(q.audited, 'audited') ?? 'not_by_me' };
    return this.callList(actor, agentId ? [agentId] : [...ids], null, wanted);
  }

  private async callList(actor: Actor, staffIds: string[], member: ScopeMember | null, q: Record<string, unknown>) {
    const range = this.range(q.from, q.to);
    const direction = single(q.direction, 'direction');
    const answered = single(q.answered, 'answered');
    const outcome = single(q.outcome, 'outcome');
    const len = single(q.len, 'len');
    const type = single(q.type, 'type');
    const audited = single(q.audited, 'audited');
    const recording = single(q.recording, 'recording');
    const page = Math.max(1, Number.parseInt(single(q.page, 'page') ?? '1', 10) || 1);
    if (direction && !['inbound', 'outbound'].includes(direction)) throw new BadRequestException('direction is inbound or outbound');
    if (answered && !['yes', 'no'].includes(answered)) throw new BadRequestException('answered is yes or no');
    if (outcome && !OUTCOMES.includes(outcome)) throw new BadRequestException('Unknown outcome');
    if (len && !LENGTHS[len] && !LENGTH_BANDS[len]) throw new BadRequestException('len is dead, short, medium or long');
    if (type && !['job_seeker', 'business', 'referral'].includes(type)) throw new BadRequestException('type is job_seeker, business or referral');
    if (audited && !['audited', 'not_audited', 'critical_fail', 'by_me', 'not_by_me'].includes(audited)) throw new BadRequestException('audited is audited, not_audited, critical_fail, by_me or not_by_me');
    if (recording && !['yes', 'no'].includes(recording)) throw new BadRequestException('recording is yes or no');

    const and: Prisma.CallRecordWhereInput[] = [NOT_PHONE_INTERVIEW];
    if (direction) and.push({ direction });
    if (answered) and.push({ answered: answered === 'yes' });
    if (outcome) and.push({ agentOutcome: outcome });
    if (type) and.push({ subjectType: type });
    if (len && LENGTH_BANDS[len]) {
      // The new bands look at answered calls only; "dead" also takes an answered call with no length.
      const [min, max] = LENGTH_BANDS[len];
      const span: Prisma.IntNullableFilter = max === null ? { gte: min } : { gte: min, lt: max };
      and.push({ answered: true });
      and.push(len === 'dead' ? { OR: [{ durationSec: null }, { durationSec: span }] } : { durationSec: span });
    } else if (len) {
      const [min, max] = LENGTHS[len];
      and.push({ durationSec: max === null ? { gte: min } : { gte: min, lt: max } });
    }
    if (recording === 'yes') and.push({ recordingStoragePath: { not: null }, recordingDeletedAt: null });
    if (recording === 'no') and.push({ OR: [{ recordingStoragePath: null }, { recordingDeletedAt: { not: null } }] });
    if (audited) {
      // by_me / not_by_me (Quality Auditor's queue, 9 Dec 2026): only the audits this person wrote.
      const mine = audited === 'by_me' || audited === 'not_by_me';
      const rows = await this.prisma.callQualityScore.findMany({ where: { staffId: { in: staffIds }, ...(mine ? { scoredByStaffId: actor.id } : {}) }, select: { callRecordId: true, criticalFails: true } });
      const wanted = audited === 'critical_fail' ? rows.filter((r) => r.criticalFails.length > 0) : rows;
      const idList = wanted.map((r) => r.callRecordId);
      and.push(audited === 'not_audited' || audited === 'not_by_me' ? { id: { notIn: idList } } : { id: { in: idList } });
    }
    const where: Prisma.CallRecordWhereInput = { staffId: { in: staffIds }, createdAt: { gte: range.start, lt: range.end }, AND: and };
    const [total, rows] = await Promise.all([
      this.prisma.callRecord.count({ where }),
      this.prisma.callRecord.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ]);
    const audits = await this.auditBriefs(rows.map((r) => r.id), actor.id);
    const subjects = await this.screens.subjectNames(rows);
    const phones = await this.phonesOf(rows);
    const dialpad = member?.role === 'field_agent' ? await this.dialpadNotes(member.id, range) : null;
    const agents = member ? new Map<string, { id: string; name: string; role: string }>() : await this.nameOf(rows.map((r) => r.staffId as string).filter(Boolean));
    return {
      staff: member,
      range: { from: range.from, to: range.to },
      page,
      pageSize: PAGE_SIZE,
      total,
      rows: rows.map((r) => {
        const mine = audits.get(r.id) ?? [];
        const recorded = Boolean(r.recordingStoragePath) && !r.recordingDeletedAt;
        return {
          id: r.id,
          code: r.code,
          agent: member ? null : (agents.get(r.staffId as string) ?? null),
          at: (r.startedAt ?? r.createdAt).toISOString(),
          direction: r.direction,
          with: subjects.get(`${r.subjectType}:${r.subjectId}`) ?? null,
          callType: r.subjectType,
          phoneLast4: last4(phones.get(`${r.subjectType}:${r.subjectId}`)),
          phone: phones.get(`${r.subjectType}:${r.subjectId}`) ? shownNumber(phones.get(`${r.subjectType}:${r.subjectId}`)) : null,
          durationSec: r.durationSec,
          answered: r.answered,
          outcome: r.agentOutcome,
          hasRecording: recorded,
          noRecordingReason: recorded ? null : this.noRecordingReason(r),
          // The "Audited" badge: one entry per audit (who, which kind, when), oldest first. `audit` is the viewer's own
          // audit when he has one, else the oldest; kept for screens built before several audits per call.
          audits: mine,
          auditedByMe: mine.some((a) => a.byMe),
          audit: mine.find((a) => a.byMe) ?? mine[0] ?? null,
        };
      }),
      dialpad,
    };
  }

  /**
   * The badge data for calls: every audit of each call, oldest first, with who wrote it, its kind and date.
   * One entry per audit; each audit counts once. No comments here (the list is a badge, not the audit).
   */
  async auditBriefs(callIds: string[], viewerId: string) {
    const out = new Map<string, Array<{ id: string; score: number; criticalFail: boolean; by: string | null; byRole: string | null; auditType: string | null; auditLabel: string | null; at: string; byMe: boolean; isRecheck: boolean }>>();
    if (!callIds.length) return out;
    const rows = await this.prisma.callQualityScore.findMany({
      where: { callRecordId: { in: callIds } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, callRecordId: true, score: true, criticalFails: true, scoredByStaffId: true, auditType: true, createdAt: true, isRecheck: true },
    });
    const names = await this.nameOf(rows.map((r) => r.scoredByStaffId));
    for (const r of rows) {
      const who = names.get(r.scoredByStaffId);
      const type = (r.auditType ?? auditTypeOf(who?.role ?? '')) as AuditType | null;
      const list = out.get(r.callRecordId) ?? [];
      list.push({
        id: r.id,
        score: r.score,
        criticalFail: r.criticalFails.length > 0,
        by: who?.name ?? null,
        byRole: who?.role ?? null,
        auditType: type,
        auditLabel: type ? AUDIT_TYPE_LABELS[type] : null,
        at: r.createdAt.toISOString(),
        byMe: r.scoredByStaffId === viewerId,
        isRecheck: r.isRecheck,
      });
      out.set(r.callRecordId, list);
    }
    return out;
  }

  private noRecordingReason(r: { direction: string | null; answered: boolean; recordingDeletedAt: Date | null }): string {
    if (r.recordingDeletedAt) return 'Deleted after 1 year';
    if (r.direction === 'inbound') return 'Incoming calls are not recorded';
    if (!r.answered) return 'Not answered';
    return 'No recording';
  }

  /** Field agents' dial-pad calls: not recorded, so only the agent's own note is shown (no number, no audit). */
  private async dialpadNotes(staffId: string, range: QualityRange) {
    const rows = await this.prisma.fieldDialpadCall.findMany({ where: { staffId, startedAt: { gte: range.start, lt: range.end } }, orderBy: { startedAt: 'desc' }, take: 50 });
    return rows.map((d) => ({ id: d.id, at: d.startedAt.toISOString(), madeCall: d.madeCall, outcome: d.outcome, note: d.note }));
  }

  /** Last 4 digits of the person each call was with. Never a full number. */
  private async phonesOf(rows: Array<{ subjectType: string | null; subjectId: string | null }>): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    const ofType = (type: string) => rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId as string);
    const seekers = ofType('job_seeker');
    const businesses = ofType('business');
    const partners = ofType('referral');
    if (seekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, phone: true } })) out.set(`job_seeker:${s.id}`, s.phone ?? null);
    if (businesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, phone: true } })) out.set(`business:${b.id}`, b.phone ?? null);
    if (partners.length) for (const p of await this.prisma.referral.findMany({ where: { id: { in: partners } }, select: { id: true, phone: true } })) out.set(`referral:${p.id}`, p.phone ?? null);
    return out;
  }

  // -------------------------------------------------------------- one call

  /** Names (and roles) of the people who wrote audits. */
  private async nameOf(ids: string[]): Promise<Map<string, { id: string; name: string; role: string }>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, role: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** The call's scope check: own call 403, a call outside his team (Team Lead) or tree (Manager) 404. */
  private async requireCall(actor: Actor, callId: string) {
    const call = await this.prisma.callRecord.findUnique({ where: { id: callId } });
    const notYours = actor.role === 'team_lead' ? 'Not a call by your team' : actor.role === 'manager' ? 'Not a call by someone in your teams' : actor.role === 'ceo' ? 'Not a call by a call agent, field agent, Team Lead or Manager' : 'Not a call by someone in your Manager\'s teams';
    if (!call) throw new NotFoundException(notYours);
    if (call.staffId === actor.id) {
      throw new ForbiddenException(actor.role === 'manager' ? 'You cannot audit your own calls. Only the CEO audits a Manager\'s calls.' : actor.role === 'ceo' ? 'You cannot audit your own calls.' : 'You cannot audit your own calls. Your Manager audits them.');
    }
    const { ids } = await this.scope(actor);
    if (!call.staffId || !ids.has(call.staffId)) throw new NotFoundException(notYours);
    return call;
  }

  /** Why this call cannot be audited, or null. */
  private cannotAudit(call: { purpose: string | null; recordingStoragePath: string | null; recordingDeletedAt: Date | null }): string | null {
    if (call.purpose === PHONE_INTERVIEW) return 'Phone interviews are not audited';
    if (!call.recordingStoragePath || call.recordingDeletedAt) return 'This call has no recording to audit';
    return null;
  }

  async callDetail(actor: Actor, callId: string) {
    const call = await this.requireCall(actor, callId);
    const agent = (await this.nameOf([call.staffId as string])).get(call.staffId as string) ?? null;
    const scores = await this.prisma.callQualityScore.findMany({ where: { callRecordId: call.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { review: { select: { status: true } } } });
    const subjects = await this.screens.subjectNames([call]);
    const phones = await this.phonesOf([call]);
    const blocked = this.cannotAudit(call);
    const auditors = await this.nameOf(scores.map((x) => x.scoredByStaffId));
    const key = `${call.subjectType}:${call.subjectId}`;
    // Every audit of the call, oldest first. Each person edits only his own; the others are read-only.
    const audits = scores.map((score) => {
      const auditor = auditors.get(score.scoredByStaffId) ?? null;
      const type = (score.auditType ?? auditTypeOf(auditor?.role ?? '')) as AuditType | null;
      const reviewOpen = score.review ? ['open', 'with_manager'].includes(score.review.status) : false;
      return {
        id: score.id,
        formVersion: score.formVersion,
        score: score.score,
        answers: score.answers,
        criticalFails: score.criticalFails,
        criticalNotes: score.criticalNotes,
        note: score.note,
        strengths: score.strengths,
        coachingAction: score.coachingAction,
        followUpOn: score.followUpOn?.toISOString() ?? null,
        flagged: score.flagged,
        auditedBy: auditor ? { id: auditor.id, name: auditor.name, role: auditor.role } : null,
        auditType: type,
        auditLabel: type ? AUDIT_TYPE_LABELS[type] : null,
        byMe: score.scoredByStaffId === actor.id,
        canEdit: blocked === null && score.scoredByStaffId === actor.id && !reviewOpen,
        reviewOpen,
        revision: score.revision,
        originalScore: score.originalScore,
        isRecheck: score.isRecheck,
        oldChecks: score.formVersion === null ? score.checks : null,
        createdAt: score.createdAt.toISOString(),
        at: score.updatedAt.toISOString(),
      };
    });
    const own = audits.find((a) => a.byMe) ?? null;
    return {
      form: qualityForm(),
      call: {
        id: call.id,
        code: call.code,
        agent,
        at: (call.startedAt ?? call.createdAt).toISOString(),
        direction: call.direction,
        purpose: call.purpose,
        callType: call.subjectType,
        with: subjects.get(key) ?? null,
        phoneLast4: last4(phones.get(key)),
        phone: phones.get(key) ? shownNumber(phones.get(key)) : null,
        durationSec: call.durationSec,
        answered: call.answered,
        outcome: call.agentOutcome,
        agentNote: maskPhonesInText(call.agentOutcomeReason),
        hasRecording: Boolean(call.recordingStoragePath) && !call.recordingDeletedAt,
        // TeleCMI plays no notice on outgoing calls, so the agent must say it (first thing to check).
        noticePlayedByPhone: call.announcementPlayed,
        agentMustSayNotice: call.direction !== 'inbound',
      },
      // Audited calls are not blocked (owner decision, 9 Dec 2026): everyone in scope saves his own audit of the call.
      canAudit: blocked === null,
      cannotAuditReason: blocked,
      /** The viewer's own audit (the one he can edit), or null; every audit, his and others', is in `audits`. */
      audit: own,
      audits,
    };
  }

  // -------------------------------------------------------------- my audits

  /**
   * "My audits" (Quality Auditor, 9 Dec 2026): the audits the actor wrote in one IST month, newest first, with the
   * agent, the call code, the score, a critical-fail mark and whether he changed it afterwards. Only his own rows
   * (`scoredByStaffId`): nobody reads another auditor's list. `month` is `2026-12`; default the current IST month.
   */
  async myAudits(actor: Actor, q: { month?: unknown; page?: unknown }) {
    if (actor.role !== 'quality_auditor' && actor.role !== 'team_lead' && actor.role !== 'manager') throw new ForbiddenException('Only people who audit calls have a list of their audits');
    const now = this.clock.now();
    const month = single(q.month, 'month') ?? istDayKey(now).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('month is like 2026-12');
    const page = Math.max(1, Number.parseInt(single(q.page, 'page') ?? '1', 10) || 1);
    const start = istStartOfDay(`${month}-01`);
    const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
    const end = istStartOfDay(next.toISOString().slice(0, 10));
    const where: Prisma.CallQualityScoreWhereInput = { scoredByStaffId: actor.id, createdAt: { gte: start, lt: end } };
    const [total, all, rows] = await Promise.all([
      this.prisma.callQualityScore.count({ where }),
      this.prisma.callQualityScore.findMany({ where, select: { score: true, criticalFails: true } }),
      this.prisma.callQualityScore.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: { id: true, callRecordId: true, staffId: true, score: true, criticalFails: true, createdAt: true } }),
    ]);
    const calls = rows.length ? await this.prisma.callRecord.findMany({ where: { id: { in: rows.map((r) => r.callRecordId) } }, select: { id: true, code: true, direction: true, durationSec: true } }) : [];
    const agents = await this.nameOf(rows.map((r) => r.staffId));
    const changed = calls.length ? await this.prisma.auditLog.findMany({ where: { actorId: actor.id, action: { endsWith: '.call_audit_changed' }, entityType: 'call_record', entityCode: { in: calls.map((c) => c.code) } }, select: { entityCode: true } }) : [];
    const changedCodes = new Set(changed.map((c) => c.entityCode));
    return {
      month,
      page,
      pageSize: PAGE_SIZE,
      total,
      summary: {
        audits: total,
        avgScore: all.length ? Math.round(all.reduce((sum, a) => sum + a.score, 0) / all.length) : null,
        criticalFails: all.filter((a) => a.criticalFails.length > 0).length,
      },
      rows: rows.map((r) => {
        const call = calls.find((c) => c.id === r.callRecordId);
        return {
          auditId: r.id,
          callId: r.callRecordId,
          callCode: call?.code ?? null,
          direction: call?.direction ?? null,
          durationSec: call?.durationSec ?? null,
          agent: agents.get(r.staffId) ?? null,
          at: r.createdAt.toISOString(),
          score: r.score,
          criticalFail: r.criticalFails.length > 0,
          changed: call ? changedCodes.has(call.code) : false,
        };
      }),
    };
  }

  // -------------------------------------------------------------- saving an audit

  async saveAudit(actor: Actor, callId: string, body: Record<string, unknown>) {
    const call = await this.requireCall(actor, callId);
    const blocked = this.cannotAudit(call);
    if (blocked) throw new BadRequestException(blocked);
    const auditType = auditTypeOf(actor.role);
    if (!auditType) throw new ForbiddenException('Call audits are for Team Leads and Managers');
    let answers;
    let critical;
    let result;
    try {
      answers = parseAnswers(body?.answers);
      critical = parseCritical(body?.criticalFails, body?.criticalNotes);
      result = scoreAudit(answers, critical.fails);
    } catch (e) {
      if (e instanceof QualityFormError) throw new BadRequestException(e.message);
      throw e;
    }
    if (critical.fails.includes(NOTICE_ITEM) && call.direction === 'inbound') throw new BadRequestException('The recording notice is for outgoing calls only');
    const text = (value: unknown, name: string, max: number): string | null => {
      if (value === undefined || value === null) return null;
      if (typeof value !== 'string') throw new BadRequestException(`${name} must be text`);
      return value.trim().slice(0, max) || null;
    };
    const note = text(body?.note, 'note', 1000);
    const strengths = text(body?.strengths, 'strengths', 300);
    const reason = text(body?.reason, 'reason', 300);
    if (body?.isRecheck !== undefined && typeof body.isRecheck !== 'boolean') throw new BadRequestException('isRecheck is true or false');
    const isRecheck = body?.isRecheck === true;
    const coachingAction = text(body?.coachingAction, 'coachingAction', 40) ?? 'none';
    if (!(COACHING_ACTIONS as readonly string[]).includes(coachingAction)) throw new BadRequestException('Unknown coaching action');
    for (const [name, value] of [['note', note], ['strengths', strengths], ['reason', reason], ...Object.entries(critical.notes)] as Array<[string, string | null]>) {
      if (value && containsPhoneNumber(value)) throw new BadRequestException(`Do not write a phone number in the ${name}`);
    }
    if ((result.criticalFail || result.scoreWithoutFail < QUALITY_PASS_MARK) && !note) throw new BadRequestException('Write what the agent should do differently');
    let followUpOn: Date | null = null;
    if (body?.followUpOn !== undefined && body.followUpOn !== null && body.followUpOn !== '') {
      if (typeof body.followUpOn !== 'string' || !DAY_KEY.test(body.followUpOn)) throw new BadRequestException('followUpOn is a date like 2026-12-16');
      followUpOn = istStartOfDay(body.followUpOn);
    }

    // One audit per person per call. A body `auditId` names the audit he means to change: it must be on this call
    // and his own (someone else's is 409; each person changes only his own audit).
    const auditId = single(body?.auditId, 'auditId');
    if (auditId) {
      const named = await this.prisma.callQualityScore.findUnique({ where: { id: auditId }, select: { callRecordId: true, scoredByStaffId: true } });
      if (!named || named.callRecordId !== call.id) throw new NotFoundException('That audit is not on this call');
      if (named.scoredByStaffId !== actor.id) throw new ConflictException('That audit was written by someone else. Only the person who wrote it can change it. Save your own audit of this call instead.');
    }
    const before = await this.prisma.callQualityScore.findUnique({ where: { callRecordId_scoredByStaffId: { callRecordId: call.id, scoredByStaffId: actor.id } } });
    if (before && !reason) throw new BadRequestException('You already audited this call: say why you are changing it');
    if (before) {
      // While the agent's review of this audit is open the score is decided there, not by editing it.
      const review = await this.prisma.callQualityReview.findUnique({ where: { callQualityScoreId: before.id }, select: { status: true } });
      if (review && ['open', 'with_manager'].includes(review.status)) throw new ConflictException('A review of this audit is open: decide the review instead of editing the audit.');
    }
    const flagged = result.criticalFail || before?.flagged === true;
    const now = this.clock.now();
    const callType = call.subjectType;
    const edited = Boolean(before);
    let saved;
    try {
      saved = await this.prisma.$transaction(async (tx) => {
        if (!before) {
          const created = await tx.callQualityScore.create({
            data: {
              callRecordId: call.id,
              staffId: call.staffId as string,
              scoredByStaffId: actor.id,
              checks: [],
              score: result.score,
              note,
              flagged,
              formVersion: QUALITY_FORM_VERSION,
              answers,
              criticalFails: critical.fails,
              criticalNotes: critical.notes,
              callType,
              strengths,
              coachingAction,
              followUpOn,
              sharedAt: now,
              auditType,
              revision: 1,
              isRecheck,
              createdAt: now,
            },
          });
          await tx.callQualityRevision.create({
            data: { callQualityScoreId: created.id, revision: 1, answers, criticalFails: critical.fails, criticalNotes: critical.notes, score: result.score, changedByStaffId: actor.id, changedByRole: actor.role, reason: 'First audit', source: 'edit', createdAt: now },
          });
          return created;
        }
        // The history keeps the first score: audits saved before revisions existed get their first revision now.
        const firstRevision = await tx.callQualityRevision.findFirst({ where: { callQualityScoreId: before.id }, select: { id: true } });
        if (!firstRevision) {
          await tx.callQualityRevision.create({
            data: {
              callQualityScoreId: before.id,
              revision: before.revision,
              answers: before.answers === null ? Prisma.JsonNull : (before.answers as Prisma.InputJsonValue),
              criticalFails: before.criticalFails,
              criticalNotes: before.criticalNotes === null ? Prisma.JsonNull : (before.criticalNotes as Prisma.InputJsonValue),
              score: before.score,
              changedByStaffId: before.scoredByStaffId,
              changedByRole: before.auditType ?? actor.role,
              reason: 'First audit',
              source: 'edit',
              createdAt: before.createdAt,
            },
          });
        }
        const revision = before.revision + 1;
        const updated = await tx.callQualityScore.update({
          where: { id: before.id },
          data: {
            checks: [],
            score: result.score,
            note,
            flagged,
            formVersion: QUALITY_FORM_VERSION,
            answers,
            criticalFails: critical.fails,
            criticalNotes: critical.notes,
            callType,
            strengths,
            coachingAction,
            followUpOn,
            revision,
            originalScore: before.originalScore ?? before.score,
            auditType: before.auditType ?? auditType,
          },
        });
        await tx.callQualityRevision.create({
          data: { callQualityScoreId: before.id, revision, answers, criticalFails: critical.fails, criticalNotes: critical.notes, score: result.score, changedByStaffId: actor.id, changedByRole: actor.role, reason: reason as string, source: 'edit', createdAt: now },
        });
        return updated;
      });
    } catch (e) {
      // The same person saving his first audit of one call twice at the same moment (or two edits at once): the second is told to look again.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('You already audited this call a moment ago. Open it again and change it with a reason.');
      throw e;
    }
    // A critical fail goes to the Manager at once (one open flag per call); a Manager's own goes to the CEO.
    let flagId: string | null = null;
    if (result.criticalFail) {
      const open = await this.prisma.reviewFlag.findFirst({ where: { kind: 'call_flagged', subjectType: 'call_record', subjectId: call.id, status: 'open' }, select: { id: true } });
      flagId =
        open?.id ??
        (await this.checks.raiseForManager(actor, 'call_flagged', 'call_record', call.id, call.staffId, {
          callCode: call.code,
          score: result.score,
          criticalFails: critical.fails,
          note: `Critical fail: ${critical.fails.join(', ')}`,
        }));
    }
    await this.audit.log({
      actorId: actor.id,
      action: edited ? `${actor.role}.call_audit_changed` : `${actor.role}.call_audited`,
      entityType: 'call_record',
      entityCode: call.code,
      before: before ? { formVersion: before.formVersion, score: before.score, criticalFails: before.criticalFails, revision: before.revision } : undefined,
      after: { formVersion: QUALITY_FORM_VERSION, score: result.score, band: result.band, criticalFails: critical.fails, flagId, auditType, revision: saved.revision },
      reason: reason ?? undefined,
    });
    // The bells (the agent, his Team Lead, the coaching To-do): a bell never blocks the audit.
    const auditor = (await this.nameOf([actor.id])).get(actor.id);
    await this.bells.onAuditSaved({
      id: saved.id,
      callRecordId: call.id,
      callCode: call.code,
      callAt: call.startedAt ?? call.createdAt,
      agentId: call.staffId as string,
      auditorId: actor.id,
      auditorName: auditor?.name ?? 'Your reviewer',
      auditorRole: actor.role,
      score: result.score,
      criticalFails: critical.fails,
    });
    return { id: saved.id, callId: call.id, score: result.score, band: result.band, criticalFail: result.criticalFail, flagged, flagId, auditType, revision: saved.revision };
  }

  /** The old six-tick route: closed now that form version 2 is live. */
  oldScoreClosed(): never {
    throw new GoneException('The six-tick score is closed. Use the new audit form (POST /team-lead/quality/calls/:callId/audit).');
  }
}
