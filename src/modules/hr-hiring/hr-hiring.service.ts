import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptHrValue, last4 } from '../hr/hr-pii';
import {
  CANDIDATE_CONSENT_VERSION,
  CANDIDATE_SOURCES,
  CANDIDATE_STAGES,
  CandidateStage,
  HIRING_ROLES,
  INTERVIEW_KINDS,
  INTERVIEW_RESULTS,
  OPENING_STATUSES,
  REASON_CATEGORIES,
  REJECTED_KEEP_MONTHS,
  SCORE_QUESTIONS,
  STAGE_MOVES,
} from './hiring-rules';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const LIST_LIMIT = 300;

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function oneOf<T extends string>(value: unknown, list: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(list as readonly string[]).includes(value)) throw new BadRequestException(`${label} must be one of ${list.join(', ')}`);
  return value as T;
}

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

/** A short job-only text: trimmed, bounded, never an Aadhaar-shaped number. */
function text(value: unknown, label: string, min: number, max: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const t = value.trim();
  if (t.length < min || t.length > max) throw new BadRequestException(`${label} must be ${min} to ${max} characters`);
  if (AADHAAR_SHAPE.test(t)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type an Aadhaar number here`);
  return t;
}

function date(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date like 2026-12-31`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  return d;
}

function istToday(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/**
 * The hiring pipeline for HR and the CEO (HR wave 4): openings, candidates and interview rounds. HR asks to hire,
 * the CEO approves and is the only one who sets or sees the pay range. A candidate's phone is encrypted (last 4
 * kept); the audit rows hold field names and stages, never names, phones or notes.
 */
@Injectable()
export class HrHiringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ openings

  private openingView(o: { id: string; role: string; teamLeadId: string | null; headcount: number; neededBy: Date | null; status: string; salaryMinPaise: number | null; salaryMaxPaise: number | null; approvedAt: Date | null; note: string | null; createdAt: Date }, actor: Actor, filled: number) {
    const base = {
      id: o.id,
      role: o.role,
      teamLeadId: o.teamLeadId,
      headcount: o.headcount,
      neededBy: day(o.neededBy),
      status: o.status,
      salaryRangeSet: o.salaryMinPaise !== null && o.salaryMaxPaise !== null,
      approvedAt: o.approvedAt ? o.approvedAt.toISOString() : null,
      note: o.note,
      createdAt: o.createdAt.toISOString(),
      joined: filled,
    };
    // The pay range is for the CEO alone (HR never sees an amount anywhere in the console).
    return actor.role === 'ceo' ? { ...base, salaryMinPaise: o.salaryMinPaise, salaryMaxPaise: o.salaryMaxPaise } : base;
  }

  async listOpenings(actor: Actor, status?: string) {
    const st = status ? oneOf(status, OPENING_STATUSES, 'Status') : undefined;
    const rows = await this.prisma.hrOpening.findMany({ where: { status: st }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT });
    const joined = await this.prisma.hrCandidate.groupBy({ by: ['openingId'], where: { openingId: { in: rows.map((r) => r.id) }, stage: 'joined' }, _count: { _all: true } });
    const byOpening = new Map(joined.map((j) => [j.openingId, j._count._all]));
    return { total: rows.length, rows: rows.map((r) => this.openingView(r, actor, byOpening.get(r.id) ?? 0)) };
  }

  async createOpening(body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['role', 'teamLeadId', 'headcount', 'neededBy', 'note']);
    const role = oneOf(input.role, HIRING_ROLES, 'Role');
    const headcount = input.headcount;
    if (typeof headcount !== 'number' || !Number.isInteger(headcount) || headcount < 1 || headcount > 100) throw new BadRequestException('Headcount must be a whole number from 1 to 100');
    let teamLeadId: string | null = null;
    if (input.teamLeadId !== undefined && input.teamLeadId !== null && input.teamLeadId !== '') {
      if (typeof input.teamLeadId !== 'string') throw new BadRequestException('Team lead must be an id');
      const lead = await this.prisma.staff.findFirst({ where: { id: input.teamLeadId, role: 'team_lead', status: { not: 'deactivated' } }, select: { id: true } });
      if (!lead) throw new BadRequestException('Unknown team lead');
      teamLeadId = lead.id;
    }
    const row = await this.prisma.hrOpening.create({
      data: { role, teamLeadId, headcount, neededBy: date(input.neededBy, 'Needed by'), note: text(input.note, 'Note', 2, 200), requestedByStaffId: actor.id },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.opening_requested', entityType: 'HrOpening', entityCode: row.id, changedFields: ['role', 'headcount'] });
    return this.openingView(row, actor, 0);
  }

  /** CEO only: approves a request and sets the pay range (paise). */
  async approveOpening(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['salaryMinPaise', 'salaryMaxPaise']);
    const min = input.salaryMinPaise;
    const max = input.salaryMaxPaise;
    const ok = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 100_000_000;
    if (!ok(min) || !ok(max) || min > max) throw new BadRequestException('Pay range: whole paise, the lowest first');
    const opening = await this.prisma.hrOpening.findUnique({ where: { id } });
    if (!opening) throw new NotFoundException('Opening not found');
    if (opening.status !== 'requested') throw new ConflictException('Only a requested opening can be approved');
    const row = await this.prisma.hrOpening.update({ where: { id }, data: { status: 'approved', salaryMinPaise: min, salaryMaxPaise: max, approvedByStaffId: actor.id, approvedAt: new Date() } });
    await this.audit.log({ actorId: actor.id, action: 'hr.opening_approved', entityType: 'HrOpening', entityCode: id, changedFields: ['status', 'salaryRange'] });
    return this.openingView(row, actor, 0);
  }

  async closeOpening(id: string, body: Record<string, unknown>, actor: Actor) {
    onlyKeys(body ?? {}, ['filled']);
    const opening = await this.prisma.hrOpening.findUnique({ where: { id } });
    if (!opening) throw new NotFoundException('Opening not found');
    if (opening.status === 'closed' || opening.status === 'filled') throw new ConflictException('Already closed');
    const status = (body ?? {}).filled === true ? 'filled' : 'closed';
    const row = await this.prisma.hrOpening.update({ where: { id }, data: { status, closedAt: new Date() } });
    await this.audit.log({ actorId: actor.id, action: 'hr.opening_closed', entityType: 'HrOpening', entityCode: id, changedFields: ['status'] });
    return this.openingView(row, actor, 0);
  }

  // ------------------------------------------------------------------ candidates

  private candidateView(c: { id: string; openingId: string | null; name: string; role: string; source: string; stage: string; reasonCategory: string | null; phoneLast4: string | null; consentAt: Date | null; deleteAfter: Date | null; joinedStaffId: string | null; createdAt: Date; referredByStaffId: string | null }) {
    return {
      id: c.id,
      openingId: c.openingId,
      name: c.name,
      role: c.role,
      source: c.source,
      stage: c.stage,
      reasonCategory: c.reasonCategory,
      phoneLast4: c.phoneLast4,
      consentGiven: c.consentAt !== null,
      deleteAfter: day(c.deleteAfter),
      joinedStaffId: c.joinedStaffId,
      referredByStaffId: c.referredByStaffId,
      createdAt: c.createdAt.toISOString(),
    };
  }

  async listCandidates(filter: { stage?: string; openingId?: string; q?: string }) {
    const stage = filter.stage ? oneOf(filter.stage, CANDIDATE_STAGES, 'Stage') : undefined;
    const q = filter.q?.trim().slice(0, 60);
    const rows = await this.prisma.hrCandidate.findMany({
      where: { stage, openingId: filter.openingId || undefined, name: q ? { contains: q, mode: 'insensitive' } : undefined },
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
    });
    return { total: rows.length, rows: rows.map((r) => this.candidateView(r)) };
  }

  async createCandidate(body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['name', 'role', 'source', 'phone', 'openingId', 'referredByStaffId', 'consent']);
    const name = text(input.name, 'Name', 2, 80);
    if (!name) throw new BadRequestException('Name is needed');
    const role = oneOf(input.role, HIRING_ROLES, 'Role');
    const source = oneOf(input.source, CANDIDATE_SOURCES, 'Source');
    let phoneEnc: string | null = null;
    let phoneLast4: string | null = null;
    if (input.phone !== undefined && input.phone !== null && input.phone !== '') {
      const digits = typeof input.phone === 'string' ? input.phone.replace(/[\s-]/g, '').replace(/^\+?91/, '') : '';
      if (!/^[6-9]\d{9}$/.test(digits)) throw new BadRequestException('Phone must be a 10-digit Indian mobile number');
      phoneEnc = encryptHrValue(digits);
      phoneLast4 = last4(digits);
    }
    let openingId: string | null = null;
    if (input.openingId) {
      if (typeof input.openingId !== 'string') throw new BadRequestException('Opening must be an id');
      const opening = await this.prisma.hrOpening.findUnique({ where: { id: input.openingId }, select: { id: true, status: true } });
      if (!opening) throw new BadRequestException('Unknown opening');
      if (opening.status !== 'approved') throw new BadRequestException('Candidates can only be added to an approved opening');
      openingId = opening.id;
    }
    let referredByStaffId: string | null = null;
    if (source === 'referral' && input.referredByStaffId) {
      if (typeof input.referredByStaffId !== 'string') throw new BadRequestException('Referrer must be an id');
      const ref = await this.prisma.staff.findUnique({ where: { id: input.referredByStaffId }, select: { id: true } });
      if (!ref) throw new BadRequestException('Unknown referrer');
      referredByStaffId = ref.id;
    } else if (input.referredByStaffId) {
      throw new BadRequestException('A referrer only goes with the source "referral"');
    }
    const consent = input.consent === true;
    const row = await this.prisma.hrCandidate.create({
      data: {
        name,
        role,
        source,
        phoneEnc,
        phoneLast4,
        openingId,
        referredByStaffId,
        consentAt: consent ? now : null,
        consentVersion: consent ? CANDIDATE_CONSENT_VERSION : null,
        createdByStaffId: actor.id,
      },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.candidate_added', entityType: 'HrCandidate', entityCode: row.id, changedFields: ['name', 'role', 'source', ...(phoneEnc ? ['phone'] : [])] });
    return this.candidateView(row);
  }

  async candidate(id: string) {
    const c = await this.prisma.hrCandidate.findUnique({ where: { id }, include: { rounds: { orderBy: { scheduledAt: 'asc' } } } });
    if (!c) throw new NotFoundException('Candidate not found');
    return { ...this.candidateView(c), rounds: c.rounds.map((r) => this.roundView(r)) };
  }

  /** Moves a candidate one step along the pipeline. Joined needs the staff record; rejected and withdrawn need a reason category. */
  async moveStage(id: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['stage', 'reasonCategory', 'joinedStaffId']);
    const to = oneOf(input.stage, CANDIDATE_STAGES, 'Stage') as CandidateStage;
    const c = await this.prisma.hrCandidate.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Candidate not found');
    if (!STAGE_MOVES[c.stage as CandidateStage]?.includes(to)) throw new ConflictException(`A candidate at "${c.stage}" cannot move to "${to}"`);
    if (to === 'selected' || to === 'offer_sent') {
      if (!c.consentAt) throw new BadRequestException('Record the candidate\'s consent before selecting them');
    }
    if (to === 'selected') {
      const rounds = await this.prisma.hrInterviewRound.findMany({ where: { candidateId: id }, select: { result: true } });
      if (!rounds.some((r) => r.result === 'go')) throw new BadRequestException('At least one interview round must end in "go" first');
    }
    let reasonCategory: string | null = null;
    let deleteAfter: Date | null = null;
    if (to === 'rejected' || to === 'withdrawn') {
      reasonCategory = oneOf(input.reasonCategory, REASON_CATEGORIES, 'Reason');
      deleteAfter = addMonths(istToday(now), REJECTED_KEEP_MONTHS);
    } else if (input.reasonCategory) throw new BadRequestException('A reason only goes with rejected or withdrawn');
    let joinedStaffId: string | null = null;
    if (to === 'joined') {
      if (typeof input.joinedStaffId !== 'string') throw new BadRequestException('Give the staff record of the new joiner');
      const staff = await this.prisma.staff.findUnique({ where: { id: input.joinedStaffId }, select: { id: true, role: true } });
      if (!staff) throw new BadRequestException('Unknown staff record');
      if (staff.role !== c.role) throw new BadRequestException('The staff record has a different role than the one applied for');
      joinedStaffId = staff.id;
    } else if (input.joinedStaffId) throw new BadRequestException('A staff record only goes with "joined"');
    const row = await this.prisma.hrCandidate.update({ where: { id }, data: { stage: to, reasonCategory, deleteAfter, joinedStaffId } });
    await this.audit.log({ actorId: actor.id, action: 'hr.candidate_moved', entityType: 'HrCandidate', entityCode: id, changedFields: ['stage', c.stage, to] });
    return this.candidateView(row);
  }

  // ------------------------------------------------------------------ interview rounds

  private roundView(r: { id: string; candidateId: string; kind: string; interviewerStaffId: string; scheduledAt: Date; result: string | null; scores: unknown; reasonCategory: string | null; note: string | null; decidedAt: Date | null }) {
    return {
      id: r.id,
      candidateId: r.candidateId,
      kind: r.kind,
      interviewerStaffId: r.interviewerStaffId,
      scheduledAt: r.scheduledAt.toISOString(),
      result: r.result,
      scores: (r.scores as Record<string, number> | null) ?? null,
      reasonCategory: r.reasonCategory,
      note: r.note,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    };
  }

  async scheduleRound(candidateId: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['kind', 'interviewerStaffId', 'scheduledAt']);
    const kind = oneOf(input.kind, INTERVIEW_KINDS, 'Kind');
    const c = await this.prisma.hrCandidate.findUnique({ where: { id: candidateId }, select: { id: true, stage: true } });
    if (!c) throw new NotFoundException('Candidate not found');
    if (['joined', 'rejected', 'withdrawn'].includes(c.stage)) throw new ConflictException('This candidate is no longer in the process');
    if (typeof input.interviewerStaffId !== 'string') throw new BadRequestException('Choose the interviewer');
    const interviewer = await this.prisma.staff.findFirst({ where: { id: input.interviewerStaffId, status: { not: 'deactivated' }, role: { in: ['ceo', 'manager', 'team_lead', 'hr', 'call_agent', 'field_agent'] } }, select: { id: true } });
    if (!interviewer) throw new BadRequestException('Unknown interviewer');
    const when = typeof input.scheduledAt === 'string' ? new Date(input.scheduledAt) : null;
    if (!when || Number.isNaN(when.getTime())) throw new BadRequestException('Give the date and time of the interview');
    if (when.getTime() < now.getTime() - 24 * 3600_000) throw new BadRequestException('The interview time is in the past');
    const row = await this.prisma.hrInterviewRound.create({ data: { candidateId, kind, interviewerStaffId: interviewer.id, scheduledAt: when, createdByStaffId: actor.id } });
    if (c.stage === 'applied' || c.stage === 'screening') {
      await this.prisma.hrCandidate.update({ where: { id: candidateId }, data: { stage: 'interview' } });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.interview_scheduled', entityType: 'HrInterviewRound', entityCode: row.id, changedFields: ['kind', 'interviewer', 'scheduledAt'] });
    return this.roundView(row);
  }

  /** Records the result and the scores of a round (HR writes it for the interviewer; the interviewer's own console comes later). */
  async recordResult(roundId: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['result', 'scores', 'reasonCategory', 'note']);
    const result = oneOf(input.result, INTERVIEW_RESULTS, 'Result');
    const round = await this.prisma.hrInterviewRound.findUnique({ where: { id: roundId } });
    if (!round) throw new NotFoundException('Interview round not found');
    if (round.scheduledAt.getTime() > now.getTime() + 24 * 3600_000) throw new BadRequestException('This interview has not happened yet');
    const scores = this.scoresFrom(input.scores);
    const reasonCategory = input.reasonCategory === undefined || input.reasonCategory === null || input.reasonCategory === '' ? null : oneOf(input.reasonCategory, REASON_CATEGORIES, 'Reason');
    if (result === 'no_go' && !reasonCategory) throw new BadRequestException('Give a reason for "no go"');
    const row = await this.prisma.hrInterviewRound.update({ where: { id: roundId }, data: { result, scores, reasonCategory, note: text(input.note, 'Note', 2, 300), decidedAt: now } });
    await this.audit.log({ actorId: actor.id, action: 'hr.interview_result', entityType: 'HrInterviewRound', entityCode: roundId, changedFields: ['result', 'scores'] });
    return this.roundView(row);
  }

  private scoresFrom(value: unknown): Record<string, number> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BadRequestException('Scores must be an object of question and 1 to 5');
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!(SCORE_QUESTIONS as readonly string[]).includes(k)) throw new BadRequestException(`Unknown question: ${k}`);
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) throw new BadRequestException(`${k} must be a whole number from 1 to 5`);
      out[k] = v;
    }
    if (Object.keys(out).length === 0) throw new BadRequestException('Score at least one question');
    return out;
  }

  /** Counts for HR-Home: candidates in the pipeline by stage (no names). */
  async pipelineCounts() {
    const rows = await this.prisma.hrCandidate.groupBy({ by: ['stage'], _count: { _all: true } });
    return Object.fromEntries(rows.map((r) => [r.stage, r._count._all]));
  }
}
