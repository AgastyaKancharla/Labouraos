import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { Actor, TeamLeadScreensService } from './team-lead-screens.service';
import { TeamLeadChecksService } from './team-lead-checks.service';
import {
  COACHING_ACTIONS,
  NOTICE_ITEM,
  QUALITY_FORM_VERSION,
  QUALITY_PASS_MARK,
  QUALITY_WEEKLY_TARGET,
  QualityFormError,
  containsPhoneNumber,
  parseAnswers,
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
const CALLS_PICKED_PER_DAY = 3;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const OUTCOMES = ['interested', 'accepted_offer', 'rejected_offer', 'callback_requested', 'not_interested', 'working_now', 'wrong_number', 'do_not_call', 'busy', 'switched_off', 'other'];
const LENGTHS: Record<string, [number, number | null]> = { under30: [0, 30], '30to180': [30, 180], '180to600': [180, 600], over600: [600, null] };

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
 * T-Quality (Team Lead call audit, 9 Dec 2026 plan): the team's call counts per agent, each agent's calls with
 * filters, one call with its audit, and saving an audit with the weighted form (quality.ts). A Team Lead sees only
 * his own team (another team's call is 404), never audits his own calls (403), and every audit is audit-logged.
 */
@Injectable()
export class TeamLeadQualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly audit: AuditService,
    private readonly screens: TeamLeadScreensService,
    private readonly checks: TeamLeadChecksService,
  ) {}

  /** from / to are IST day keys (inclusive). Default: this week, Monday to today. */
  range(fromRaw: unknown, toRaw: unknown): QualityRange {
    const now = this.clock.now();
    const today = istDayKey(now);
    const from = single(fromRaw, 'from');
    const to = single(toRaw, 'to');
    if ((from && !DAY_KEY.test(from)) || (to && !DAY_KEY.test(to))) throw new BadRequestException('from and to are dates like 2026-12-09');
    let fromKey = from;
    if (!fromKey) {
      const weekday = (new Date(`${today}T00:00:00.000Z`).getUTCDay() + 6) % 7; // Monday = 0
      fromKey = istDayKey(new Date(istStartOfDay(today).getTime() - weekday * DAY_MS));
    }
    const toKey = to ?? today;
    const start = istStartOfDay(fromKey);
    const end = new Date(istStartOfDay(toKey).getTime() + DAY_MS);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('from and to must be real dates');
    if (end.getTime() <= start.getTime()) throw new BadRequestException('"to" is before "from"');
    const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
    if (days > MAX_RANGE_DAYS) throw new BadRequestException(`Pick at most ${MAX_RANGE_DAYS} days`);
    return { from: fromKey, to: toKey, start, end, days };
  }

  // -------------------------------------------------------------- the team board

  async board(actor: Actor, query: { from?: unknown; to?: unknown }) {
    const team = await this.screens.members(actor);
    const ids = team.map((m) => m.id);
    const range = this.range(query.from, query.to);
    const now = this.clock.now();
    const calls = await this.prisma.callRecord.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: range.start, lt: range.end }, ...NOT_PHONE_INTERVIEW },
      select: { staffId: true, direction: true, answered: true, durationSec: true, agentOutcome: true },
    });
    const audits = await this.prisma.callQualityScore.findMany({
      where: { staffId: { in: ids }, createdAt: { gte: range.start, lt: range.end } },
      select: { staffId: true, score: true, criticalFails: true },
    });
    const openFlags = await this.prisma.reviewFlag.findMany({ where: { kind: 'call_flagged', status: 'open', raisedForStaffId: { in: ids } }, select: { raisedForStaffId: true } });
    const dialpad = await this.prisma.fieldDialpadCall.findMany({
      where: { staffId: { in: ids }, startedAt: { gte: range.start, lt: range.end } },
      select: { staffId: true, madeCall: true },
    });
    const weeks = Math.max(1, Math.ceil(range.days / 7));
    const target = QUALITY_WEEKLY_TARGET * weeks;
    const agents = team.map((member) => {
      const mine = calls.filter((c) => c.staffId === member.id);
      const answered = mine.filter((c) => c.answered);
      const done = audits.filter((a) => a.staffId === member.id);
      const pad = dialpad.filter((d) => d.staffId === member.id);
      return {
        staff: { id: member.id, code: member.code, name: member.name, role: member.role },
        calls: mine.length,
        in: mine.filter((c) => c.direction === 'inbound').length,
        out: mine.filter((c) => c.direction === 'outbound').length,
        notAnswered: mine.filter((c) => c.direction === 'outbound' && (!c.answered || c.agentOutcome === 'busy' || c.agentOutcome === 'switched_off')).length,
        avgTalkSec: answered.length ? Math.round(answered.reduce((sum, c) => sum + (c.durationSec ?? 0), 0) / answered.length) : null,
        audited: done.length,
        target,
        score: done.length ? Math.round(done.reduce((sum, a) => sum + a.score, 0) / done.length) : null,
        criticalFails: done.filter((a) => a.criticalFails.length > 0).length,
        openFlags: openFlags.filter((f) => f.raisedForStaffId === member.id).length,
        dialpad: member.role === 'field_agent' ? { total: pad.length, made: pad.filter((d) => d.madeCall === true).length, notMade: pad.filter((d) => d.madeCall === false).length } : null,
      };
    });
    const scored = audits.filter((a) => ids.includes(a.staffId));
    // Picked for you today: up to 3 recorded calls of today not yet audited, spread across agents.
    const today = istDayKey(now);
    const recent = await this.prisma.callRecord.findMany({
      where: { staffId: { in: ids }, recordingStoragePath: { not: null }, recordingDeletedAt: null, createdAt: { gte: istStartOfDay(today) }, ...NOT_PHONE_INTERVIEW },
      select: { id: true, code: true, staffId: true, subjectType: true, subjectId: true, startedAt: true, createdAt: true, durationSec: true, agentOutcome: true, purpose: true, direction: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const done = new Set((await this.prisma.callQualityScore.findMany({ where: { callRecordId: { in: recent.map((c) => c.id) } }, select: { callRecordId: true } })).map((s) => s.callRecordId));
    const open = recent.filter((c) => !done.has(c.id));
    const picked: typeof open = [];
    const seen = new Set<string | null>();
    for (const c of open) {
      if (picked.length >= CALLS_PICKED_PER_DAY) break;
      if (seen.has(c.staffId) && open.some((o) => !seen.has(o.staffId) && !picked.includes(o))) continue;
      picked.push(c);
      seen.add(c.staffId);
    }
    const subjects = await this.screens.subjectNames(picked);
    return {
      form: qualityForm(),
      range: { from: range.from, to: range.to },
      summary: {
        /** Calls picked for him today (the sidebar badge and T-Home). */
        toListen: picked.length,
        agents: team.length,
        calls: agents.reduce((sum, a) => sum + a.calls, 0),
        in: agents.reduce((sum, a) => sum + a.in, 0),
        out: agents.reduce((sum, a) => sum + a.out, 0),
        audited: scored.length,
        target: target * team.length,
        teamScore: scored.length ? Math.round(scored.reduce((sum, a) => sum + a.score, 0) / scored.length) : null,
        criticalFails: scored.filter((a) => a.criticalFails.length > 0).length,
      },
      agents,
      picked: picked.map((c) => ({
        id: c.id,
        code: c.code,
        agent: team.find((m) => m.id === c.staffId) ?? null,
        with: subjects.get(`${c.subjectType}:${c.subjectId}`) ?? null,
        at: (c.startedAt ?? c.createdAt).toISOString(),
        durationSec: c.durationSec,
        direction: c.direction,
        result: c.agentOutcome ?? c.purpose ?? null,
      })),
    };
  }

  // -------------------------------------------------------------- one agent's calls

  async agentCalls(actor: Actor, staffId: string, q: Record<string, unknown>) {
    const member = await this.screens.requireMember(actor, staffId);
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
    if (len && !LENGTHS[len]) throw new BadRequestException('len is under30, 30to180, 180to600 or over600');
    if (type && !['job_seeker', 'business', 'referral'].includes(type)) throw new BadRequestException('type is job_seeker, business or referral');
    if (audited && !['audited', 'not_audited', 'critical_fail'].includes(audited)) throw new BadRequestException('audited is audited, not_audited or critical_fail');
    if (recording && !['yes', 'no'].includes(recording)) throw new BadRequestException('recording is yes or no');

    const and: Prisma.CallRecordWhereInput[] = [NOT_PHONE_INTERVIEW];
    if (direction) and.push({ direction });
    if (answered) and.push({ answered: answered === 'yes' });
    if (outcome) and.push({ agentOutcome: outcome });
    if (type) and.push({ subjectType: type });
    if (len) {
      const [min, max] = LENGTHS[len];
      and.push({ durationSec: max === null ? { gte: min } : { gte: min, lt: max } });
    }
    if (recording === 'yes') and.push({ recordingStoragePath: { not: null }, recordingDeletedAt: null });
    if (recording === 'no') and.push({ OR: [{ recordingStoragePath: null }, { recordingDeletedAt: { not: null } }] });
    if (audited) {
      const rows = await this.prisma.callQualityScore.findMany({ where: { staffId }, select: { callRecordId: true, criticalFails: true } });
      const wanted = audited === 'critical_fail' ? rows.filter((r) => r.criticalFails.length > 0) : rows;
      const idList = wanted.map((r) => r.callRecordId);
      and.push(audited === 'not_audited' ? { id: { notIn: idList } } : { id: { in: idList } });
    }
    const where: Prisma.CallRecordWhereInput = { staffId, createdAt: { gte: range.start, lt: range.end }, AND: and };
    const [total, rows] = await Promise.all([
      this.prisma.callRecord.count({ where }),
      this.prisma.callRecord.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ]);
    const scores = await this.prisma.callQualityScore.findMany({ where: { callRecordId: { in: rows.map((r) => r.id) } }, select: { callRecordId: true, score: true, criticalFails: true } });
    const subjects = await this.screens.subjectNames(rows);
    const phones = await this.phonesOf(rows);
    const dialpad = member.role === 'field_agent' ? await this.dialpadNotes(staffId, range) : null;
    return {
      staff: member,
      range: { from: range.from, to: range.to },
      page,
      pageSize: PAGE_SIZE,
      total,
      rows: rows.map((r) => {
        const score = scores.find((s) => s.callRecordId === r.id) ?? null;
        const recorded = Boolean(r.recordingStoragePath) && !r.recordingDeletedAt;
        return {
          id: r.id,
          code: r.code,
          at: (r.startedAt ?? r.createdAt).toISOString(),
          direction: r.direction,
          with: subjects.get(`${r.subjectType}:${r.subjectId}`) ?? null,
          callType: r.subjectType,
          phoneLast4: phones.get(`${r.subjectType}:${r.subjectId}`) ?? null,
          durationSec: r.durationSec,
          answered: r.answered,
          outcome: r.agentOutcome,
          hasRecording: recorded,
          noRecordingReason: recorded ? null : this.noRecordingReason(r),
          audit: score ? { score: score.score, criticalFail: score.criticalFails.length > 0 } : null,
        };
      }),
      dialpad,
    };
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
    if (seekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, phone: true } })) out.set(`job_seeker:${s.id}`, last4(s.phone));
    if (businesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, phone: true } })) out.set(`business:${b.id}`, last4(b.phone));
    if (partners.length) for (const p of await this.prisma.referral.findMany({ where: { id: { in: partners } }, select: { id: true, phone: true } })) out.set(`referral:${p.id}`, last4(p.phone));
    return out;
  }

  // -------------------------------------------------------------- one call

  /** The call's team check: own call 403, another team's 404. */
  private async requireCall(actor: Actor, callId: string) {
    const call = await this.prisma.callRecord.findUnique({ where: { id: callId } });
    if (!call) throw new NotFoundException('Not a call by your team');
    if (call.staffId === actor.id) throw new ForbiddenException('You cannot audit your own calls. Your Manager audits them.');
    const team = await this.screens.members(actor);
    if (!call.staffId || !team.some((m) => m.id === call.staffId)) throw new NotFoundException('Not a call by your team');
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
    const agent = await this.screens.requireMember(actor, call.staffId as string);
    const score = await this.prisma.callQualityScore.findUnique({ where: { callRecordId: call.id } });
    const subjects = await this.screens.subjectNames([call]);
    const phones = await this.phonesOf([call]);
    const blocked = this.cannotAudit(call);
    const key = `${call.subjectType}:${call.subjectId}`;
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
        phoneLast4: phones.get(key) ?? null,
        durationSec: call.durationSec,
        answered: call.answered,
        outcome: call.agentOutcome,
        agentNote: call.agentOutcomeReason,
        hasRecording: Boolean(call.recordingStoragePath) && !call.recordingDeletedAt,
        // TeleCMI plays no notice on outgoing calls, so the agent must say it (first thing to check).
        noticePlayedByPhone: call.announcementPlayed,
        agentMustSayNotice: call.direction !== 'inbound',
      },
      canAudit: blocked === null,
      cannotAuditReason: blocked,
      audit: score
        ? {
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
            oldChecks: score.formVersion === null ? score.checks : null,
            at: score.updatedAt.toISOString(),
          }
        : null,
    };
  }

  // -------------------------------------------------------------- saving an audit

  async saveAudit(actor: Actor, callId: string, body: Record<string, unknown>) {
    const call = await this.requireCall(actor, callId);
    const blocked = this.cannotAudit(call);
    if (blocked) throw new BadRequestException(blocked);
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

    const before = await this.prisma.callQualityScore.findUnique({ where: { callRecordId: call.id } });
    if (before && !reason) throw new BadRequestException('This call is already audited: say why you are changing it');
    const flagged = result.criticalFail || before?.flagged === true;
    const now = this.clock.now();
    const callType = call.subjectType;
    const saved = await this.prisma.callQualityScore.upsert({
      where: { callRecordId: call.id },
      create: {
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
        createdAt: now,
      },
      update: {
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
      },
    });
    // A critical fail goes to the Manager at once (one open flag per call).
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
      action: before ? 'team_lead.call_audit_changed' : 'team_lead.call_audited',
      entityType: 'call_record',
      entityCode: call.code,
      before: before ? { formVersion: before.formVersion, score: before.score, criticalFails: before.criticalFails } : undefined,
      after: { formVersion: QUALITY_FORM_VERSION, score: result.score, band: result.band, criticalFails: critical.fails, flagId },
      reason: reason ?? undefined,
    });
    return { id: saved.id, callId: call.id, score: result.score, band: result.band, criticalFail: result.criticalFail, flagged, flagId };
  }

  /** The old six-tick route: closed now that form version 2 is live. */
  oldScoreClosed(): never {
    throw new GoneException('The six-tick score is closed. Use the new audit form (POST /team-lead/quality/calls/:callId/audit).');
  }
}
