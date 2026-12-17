import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { lookupAsFullNumberSearch } from '../../common/phone/full-number-search';
import { PrismaService } from '../../common/prisma/prisma.service';
import { decryptHrValue, encryptHrValue, last4 } from '../hr/hr-pii';
import { shownNumber } from '../../common/phone/shown-number';
import {
  CANDIDATE_CONSENT_VERSION,
  CANDIDATE_SOURCES,
  CANDIDATE_STAGES,
  CandidateStage,
  HIRING_ROLES,
  INTERVIEW_KINDS,
  INTERVIEWER_ROLES,
  INTERVIEW_RESULTS,
  OPENING_STATUSES,
  REASON_CATEGORIES,
  REJECTED_KEEP_MONTHS,
  SCORE_QUESTIONS,
  STAGE_MOVES,
} from './hiring-rules';
import { CALL_TRACKS, KIT_NOTE_MAX, KIT_NOTE_MIN, KIT_ROUND_NUMBERS, KITS, InterviewKit, KitRound, kitByKey, kitFor, kitRound, roundPercent } from './interview-kits';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const LIST_LIMIT = 300;
/** The screen name written on the full-number search audit row of the Add form's same-phone check. */
const PHONE_CHECK_SCREEN = 'hr_candidate_phone_check';
/** The most people with the same last 4 digits that are opened to compare a full number (a small table, so plenty). */
const PHONE_COMPARE_LIMIT = 200;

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

/** A typed mobile number as the 10 digits it stands for; null when it is not a 10-digit Indian mobile number. */
function mobileDigits(value: unknown): string | null {
  const typed = typeof value === 'string' ? value.replace(/[\s-]/g, '') : '';
  // Only a country code in front of all 10 digits is dropped: a mobile that itself starts with 91 stays whole.
  const withCode = /^\+?91(\d{10})$/.exec(typed);
  const digits = withCode ? withCode[1] : typed;
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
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

  private candidateView(c: { id: string; openingId: string | null; name: string; role: string; source: string; stage: string; track: string | null; reasonCategory: string | null; phoneLast4: string | null; phoneEnc?: string | null; consentAt: Date | null; deleteAfter: Date | null; joinedStaffId: string | null; createdAt: Date; referredByStaffId: string | null }) {
    return {
      id: c.id,
      openingId: c.openingId,
      name: c.name,
      role: c.role,
      source: c.source,
      stage: c.stage,
      track: c.track,
      reasonCategory: c.reasonCategory,
      phoneLast4: c.phoneLast4,
      // Owner, 17 Dec 2026: "in whole software, the number should be shown" — HR sees the whole number too.
      phone: wholeCandidatePhone(c.phoneEnc),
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
    const logins = await this.sameNameLogins(rows.filter((r) => r.stage === 'offer_accepted'));
    return { total: rows.length, rows: rows.map((r) => ({ ...this.candidateView(r), possibleLogin: logins.get(r.id) ?? null })) };
  }

  /**
   * For candidates who accepted the offer: a login that already exists for the same name and role (made on Team & Access,
   * not linked to the candidate). Only a hint so nobody makes a second login; the two are never linked by themselves.
   */
  private async sameNameLogins(rows: { id: string; name: string; role: string }[]): Promise<Map<string, { id: string; code: string }>> {
    const out = new Map<string, { id: string; code: string }>();
    if (rows.length === 0) return out;
    const key = (role: string, name: string) => `${role}:${name.trim().replace(/\s+/g, ' ').toLowerCase()}`;
    const found = await this.prisma.staff.findMany({
      // Each word must appear (any case): extra spaces inside either name cannot hide a match; the exact comparison follows below.
      where: {
        status: { not: 'deactivated' },
        OR: rows.map((r) => ({ role: r.role, AND: r.name.trim().split(/\s+/).map((word) => ({ name: { contains: word, mode: 'insensitive' as const } })) })),
      },
      select: { id: true, code: true, name: true, role: true },
      orderBy: { createdAt: 'asc' },
      take: LIST_LIMIT,
    });
    const byKey = new Map<string, { id: string; code: string }>();
    for (const s of found) if (!byKey.has(key(s.role, s.name))) byKey.set(key(s.role, s.name), { id: s.id, code: s.code });
    for (const r of rows) {
      const hit = byKey.get(key(r.role, r.name));
      if (hit) out.set(r.id, hit);
    }
    return out;
  }

  async createCandidate(body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['name', 'role', 'source', 'phone', 'openingId', 'referredByStaffId', 'consent', 'track']);
    const name = text(input.name, 'Name', 2, 80);
    if (!name) throw new BadRequestException('Name is needed');
    const role = oneOf(input.role, HIRING_ROLES, 'Role');
    const source = oneOf(input.source, CANDIDATE_SOURCES, 'Source');
    const track = this.trackFrom(input.track, role);
    let phoneEnc: string | null = null;
    let phoneLast4: string | null = null;
    let phoneDigits: string | null = null;
    if (input.phone !== undefined && input.phone !== null && input.phone !== '') {
      const digits = mobileDigits(input.phone);
      if (!digits) throw new BadRequestException('Phone must be a 10-digit Indian mobile number');
      phoneEnc = encryptHrValue(digits);
      phoneLast4 = last4(digits);
      phoneDigits = digits;
    }
    let openingId: string | null = null;
    if (input.openingId) {
      if (typeof input.openingId !== 'string') throw new BadRequestException('Opening must be an id');
      const opening = await this.prisma.hrOpening.findUnique({ where: { id: input.openingId }, select: { id: true, status: true } });
      if (!opening) throw new BadRequestException('Unknown opening');
      if (opening.status !== 'approved') throw new BadRequestException('Candidates can only be added to an approved opening');
      openingId = opening.id;
    }
    if (phoneDigits) {
      // BUG-HR-01: the same mobile number on the same opening (same.openingId reading, i.e. including
      // "no opening" for both) is a duplicate pipeline entry, not a second application. The Add form already
      // asked this as a soft hint before submit (phoneCheck below); here it is enforced so a duplicate can
      // never be created even when that hint was missed or ignored. A different opening stays allowed
      // (one person may apply for another role/opening) — unchanged from before.
      const dupe = await lookupAsFullNumberSearch(this.prisma, this.audit, actor, 'hr_candidate_create', phoneDigits, async (tx) => {
        const found = await this.samePhoneCandidates(tx, phoneDigits as string, openingId);
        return found.length ? found[0] : null;
      });
      if (dupe) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: `This mobile number is already a candidate: ${dupe.name}, stage ${dupe.stage}`,
          existingCandidateId: dupe.id,
          existingCandidateName: dupe.name,
          existingCandidateStage: dupe.stage,
        });
      }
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
        track,
        phoneEnc,
        phoneLast4,
        openingId,
        referredByStaffId,
        consentAt: consent ? now : null,
        consentVersion: consent ? CANDIDATE_CONSENT_VERSION : null,
        createdByStaffId: actor.id,
      },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.candidate_added', entityType: 'HrCandidate', entityCode: row.id, changedFields: ['name', 'role', 'source', ...(track ? ['track'] : []), ...(phoneEnc ? ['phone'] : [])] });
    return this.candidateView(row);
  }

  /**
   * Candidates already on the same opening (or, with no opening, also without one) with this same mobile number.
   * The number is stored encrypted with random padding, so the last 4 digits narrow the list and the full number is
   * compared after opening each. Only what the candidates list already shows HR comes back: id, name and stage.
   */
  private async samePhoneCandidates(client: Prisma.TransactionClient, digits: string, openingId: string | null) {
    const rows = await client.hrCandidate.findMany({
      where: { phoneLast4: last4(digits), phoneEnc: { not: null }, openingId },
      select: { id: true, name: true, stage: true, phoneEnc: true },
      orderBy: { createdAt: 'desc' },
      take: PHONE_COMPARE_LIMIT,
    });
    const same: { id: string; name: string; stage: string }[] = [];
    for (const r of rows) {
      try {
        if (r.phoneEnc && decryptHrValue(r.phoneEnc) === digits) same.push({ id: r.id, name: r.name, stage: r.stage });
      } catch {
        // A value that cannot be opened is skipped; it can never be the same number.
      }
    }
    return same;
  }

  /**
   * The Add form asks this once a full number is typed, as an early hint of who already has it on the same
   * opening (before the person finishes the rest of the form). Nothing is saved. `createCandidate` runs the
   * same check again and enforces it (BUG-HR-01): this route only shows the hint sooner.
   */
  async phoneCheck(body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['phone', 'openingId']);
    const digits = mobileDigits(input.phone);
    if (!digits) throw new BadRequestException('Phone must be a 10-digit Indian mobile number');
    let openingId: string | null = null;
    if (input.openingId !== undefined && input.openingId !== null && input.openingId !== '') {
      if (typeof input.openingId !== 'string') throw new BadRequestException('Opening must be an id');
      openingId = input.openingId;
    }
    // A full-number lookup like any other (AGENTS.md AC-2): 30 an hour per person, 429 beyond it, and each lookup that
    // finds someone leaves a `search.full_number` audit row holding the last 4 digits only.
    const matches = await lookupAsFullNumberSearch(this.prisma, this.audit, actor, PHONE_CHECK_SCREEN, digits, async (tx) => {
      const found = await this.samePhoneCandidates(tx, digits, openingId);
      return found.length ? found : null;
    });
    return { matches: matches ?? [] };
  }

  /**
   * HR or the CEO records the candidate's consent on a candidate added without it (the same consent text and version
   * as when it is ticked on the Add form). Safe to repeat: a candidate who already has consent keeps the time it was
   * first given and no second audit row is written.
   */
  async recordConsent(id: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['consent']);
    if (input.consent !== true) throw new BadRequestException('Send consent as true to record it');
    const c = await this.prisma.hrCandidate.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Candidate not found');
    if (c.consentAt) return this.candidateView(c);
    if (['joined', 'rejected', 'withdrawn'].includes(c.stage)) throw new ConflictException('This candidate is no longer in the process');
    const done = await this.prisma.hrCandidate.updateMany({ where: { id, consentAt: null }, data: { consentAt: now, consentVersion: CANDIDATE_CONSENT_VERSION } });
    const row = await this.prisma.hrCandidate.findUniqueOrThrow({ where: { id } });
    if (done.count > 0) await this.audit.log({ actorId: actor.id, action: 'hr.candidate_consent_recorded', entityType: 'HrCandidate', entityCode: id, changedFields: ['consentAt', 'consentVersion'] });
    return this.candidateView(row);
  }

  async candidate(id: string) {
    const c = await this.prisma.hrCandidate.findUnique({ where: { id }, include: { rounds: { orderBy: { scheduledAt: 'asc' } } } });
    if (!c) throw new NotFoundException('Candidate not found');
    return { ...this.candidateView(c), rounds: c.rounds.map((r) => this.roundView(r)), kit: this.kitBlock(c.role, c.track, c.rounds) };
  }

  /** The call track is for call agents only (it picks the interview kit); empty clears it. */
  private trackFrom(value: unknown, role: string): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (role !== 'call_agent') throw new BadRequestException('A call track only goes with the call agent role');
    return oneOf(value, CALL_TRACKS, 'Track');
  }

  /** HR or the CEO sets or changes the call track of a call agent candidate, until a kit round has been scheduled. */
  async setTrack(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['track']);
    if (!Object.prototype.hasOwnProperty.call(input, 'track')) throw new BadRequestException('Send the track (or null to clear it)');
    const c = await this.prisma.hrCandidate.findUnique({ where: { id }, select: { id: true, role: true, stage: true } });
    if (!c) throw new NotFoundException('Candidate not found');
    const track = this.trackFrom(input.track, c.role);
    if (['joined', 'rejected', 'withdrawn'].includes(c.stage)) throw new ConflictException('This candidate is no longer in the process');
    const kitRounds = await this.prisma.hrInterviewRound.count({ where: { candidateId: id, kitKey: { not: null } } });
    if (kitRounds > 0) throw new ConflictException('The track cannot change once an interview round of its kit has been scheduled');
    const row = await this.prisma.hrCandidate.update({ where: { id }, data: { track } });
    await this.audit.log({ actorId: actor.id, action: 'hr.candidate_track_set', entityType: 'HrCandidate', entityCode: id, changedFields: ['track'] });
    return this.candidateView(row);
  }

  /** Everyone who can be chosen as an interviewer: the same roles the scheduling check accepts, the CEO included. Names and codes only. */
  async interviewers() {
    const rows = await this.prisma.staff.findMany({
      where: { status: { not: 'deactivated' }, role: { in: [...INTERVIEWER_ROLES] } },
      select: { id: true, code: true, name: true, role: true },
      orderBy: { name: 'asc' },
    });
    return { rows };
  }

  /** The fixed kits with every question, what a 5 looks like and what a 1 looks like (for the scorecard screen). */
  kits() {
    return { kits: Object.values(KITS), roundNumbers: KIT_ROUND_NUMBERS, minScore: 1, maxScore: 5, noteMin: KIT_NOTE_MIN, noteMax: KIT_NOTE_MAX, callTracks: CALL_TRACKS };
  }

  /** The four rounds of the candidate's kit with their state and average (null when no kit applies to this role and track). */
  private kitBlock(role: string, track: string | null, rounds: { id: string; roundNo: number | null; kitKey: string | null; interviewerStaffId: string; scheduledAt: Date; result: string | null; scores: unknown }[]) {
    const kit: InterviewKit | null = kitFor(role, track);
    if (!kit) return null;
    const view = kit.rounds.map((kr: KitRound) => {
      const mine = rounds.filter((r) => r.roundNo === kr.roundNo && r.kitKey === kit.key);
      const r = mine.length ? mine[mine.length - 1] : null;
      const scores = (r?.scores as Record<string, number> | null) ?? null;
      const decided = r !== null && (r.result === 'go' || r.result === 'no_go');
      return {
        roundNo: kr.roundNo,
        kind: kr.kind,
        title: kr.title,
        interviewerRoles: kr.interviewerRoles,
        status: r === null ? 'not_scheduled' : (r.result ?? 'scheduled'),
        roundId: r?.id ?? null,
        interviewerStaffId: r?.interviewerStaffId ?? null,
        scheduledAt: r ? r.scheduledAt.toISOString() : null,
        averagePercent: decided && scores ? roundPercent(kr, scores) : null,
      };
    });
    const percents = view.map((v) => v.averagePercent).filter((v): v is number => v !== null);
    return {
      key: kit.key,
      title: kit.title,
      track: kit.track,
      rounds: view,
      averagePercent: percents.length ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length) : null,
      allGo: view.every((v) => v.status === 'go'),
    };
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
      if (!c.consentAt) throw new BadRequestException('Consent is not recorded for this candidate yet. Open the candidate (click the name) and use Record consent, then try again.');
    }
    if (to === 'selected') {
      const rounds = await this.prisma.hrInterviewRound.findMany({ where: { candidateId: id }, select: { result: true, kitKey: true, roundNo: true } });
      if (!rounds.some((r) => r.result === 'go')) throw new BadRequestException('At least one interview round must end in "go" first');
      // A candidate interviewed with a role kit needs all four rounds to end in "go" (owner decision 11 Dec 2026).
      if (rounds.some((r) => r.kitKey !== null)) {
        const missing = KIT_ROUND_NUMBERS.filter((n) => !rounds.some((r) => r.roundNo === n && r.result === 'go'));
        if (missing.length) throw new ConflictException({ message: `Rounds ${missing.join(', ')} of the interview kit are not done with "go" yet`, code: 'ROUNDS_NOT_DONE' });
      }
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

  private roundView(r: { id: string; candidateId: string; kind: string; kitKey: string | null; roundNo: number | null; interviewerStaffId: string; scheduledAt: Date; result: string | null; scores: unknown; reasonCategory: string | null; note: string | null; decidedAt: Date | null }) {
    return {
      id: r.id,
      candidateId: r.candidateId,
      kind: r.kind,
      kitKey: r.kitKey,
      roundNo: r.roundNo,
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
    onlyKeys(input, ['kind', 'interviewerStaffId', 'scheduledAt', 'roundNo']);
    const c = await this.prisma.hrCandidate.findUnique({ where: { id: candidateId }, select: { id: true, stage: true, role: true, track: true } });
    if (!c) throw new NotFoundException('Candidate not found');
    // A round number picks a round of the role kit; the kind then comes from the kit. Without one the round is a generic round, as before.
    let roundNo: number | null = null;
    let kit: InterviewKit | null = null;
    let kind: string;
    if (input.roundNo !== undefined && input.roundNo !== null) {
      if (typeof input.roundNo !== 'number' || !(KIT_ROUND_NUMBERS as readonly number[]).includes(input.roundNo)) throw new BadRequestException('Round number must be 1, 2, 3 or 4');
      kit = kitFor(c.role, c.track);
      if (!kit) throw new BadRequestException('Round numbers are for field agents and for call agents with a track set');
      roundNo = input.roundNo;
      kind = (kitRound(kit, roundNo) as KitRound).kind;
      if (input.kind !== undefined && input.kind !== kind) throw new BadRequestException(`Round ${roundNo} of this kit is a "${kind}" round`);
      const same = await this.prisma.hrInterviewRound.findMany({ where: { candidateId, roundNo }, select: { result: true } });
      if (same.some((r) => r.result !== 'hold')) throw new ConflictException(`Round ${roundNo} is already scheduled or done for this candidate`);
    } else {
      kind = oneOf(input.kind, INTERVIEW_KINDS, 'Kind');
    }
    if (['joined', 'rejected', 'withdrawn'].includes(c.stage)) throw new ConflictException('This candidate is no longer in the process');
    if (typeof input.interviewerStaffId !== 'string') throw new BadRequestException('Choose the interviewer');
    const interviewer = await this.prisma.staff.findUnique({ where: { id: input.interviewerStaffId }, select: { id: true, role: true, status: true } });
    if (!interviewer) throw new BadRequestException('Unknown interviewer');
    if (interviewer.status === 'deactivated') throw new BadRequestException('This person has left, choose another interviewer');
    if (!(INTERVIEWER_ROLES as readonly string[]).includes(interviewer.role)) throw new BadRequestException('This person cannot be an interviewer, choose another');
    const when = typeof input.scheduledAt === 'string' ? new Date(input.scheduledAt) : null;
    if (!when || Number.isNaN(when.getTime())) throw new BadRequestException('Give the date and time of the interview');
    if (when.getTime() < now.getTime() - 24 * 3600_000) throw new BadRequestException('The interview time is in the past');
    let row;
    try {
      row = await this.prisma.hrInterviewRound.create({ data: { candidateId, kind, kitKey: kit ? kit.key : null, roundNo, interviewerStaffId: interviewer.id, scheduledAt: when, createdByStaffId: actor.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(`Round ${roundNo ?? ''} is already scheduled for this candidate`);
      throw error;
    }
    if (c.stage === 'applied' || c.stage === 'screening') {
      await this.prisma.hrCandidate.update({ where: { id: candidateId }, data: { stage: 'interview' } });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.interview_scheduled', entityType: 'HrInterviewRound', entityCode: row.id, changedFields: ['kind', 'interviewer', 'scheduledAt', ...(roundNo !== null ? ['roundNo'] : [])] });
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
    const kit = kitByKey(round.kitKey);
    const kitRoundOf = kit && round.roundNo !== null ? kitRound(kit, round.roundNo) : null;
    const scores = kitRoundOf ? this.kitScoresFrom(input.scores, kitRoundOf) : this.scoresFrom(input.scores);
    if (kitRoundOf && result === 'hold') throw new BadRequestException('A role kit round ends in "go" or "no go"');
    const reasonCategory = input.reasonCategory === undefined || input.reasonCategory === null || input.reasonCategory === '' ? null : oneOf(input.reasonCategory, REASON_CATEGORIES, 'Reason');
    if (result === 'no_go' && !reasonCategory) throw new BadRequestException('Give a reason for "no go"');
    let note: string | null;
    if (kitRoundOf) {
      note = text(input.note, 'Note', KIT_NOTE_MIN, KIT_NOTE_MAX);
      if (!note) throw new BadRequestException(`A note of ${KIT_NOTE_MIN} to ${KIT_NOTE_MAX} characters is needed on every role kit round`);
    } else {
      note = text(input.note, 'Note', 2, 300);
    }
    const row = await this.prisma.hrInterviewRound.update({ where: { id: roundId }, data: { result, scores, reasonCategory, note, decidedAt: now } });
    await this.audit.log({ actorId: actor.id, action: 'hr.interview_result', entityType: 'HrInterviewRound', entityCode: roundId, changedFields: ['result', 'scores'] });
    return this.roundView(row);
  }

  /** A kit round scores exactly its own questions, each 1 to 5. */
  private kitScoresFrom(value: unknown, kr: KitRound): Record<string, number> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BadRequestException('Scores must be an object of question and 1 to 5');
    const given = value as Record<string, unknown>;
    const keys = kr.questions.map((qn) => qn.key);
    const unknown = Object.keys(given).filter((k) => !keys.includes(k));
    if (unknown.length) throw new BadRequestException(`Unknown question: ${unknown.join(', ')}`);
    const out: Record<string, number> = {};
    for (const k of keys) {
      const v = given[k];
      if (v === undefined) throw new BadRequestException(`Score every question of this round: ${k} is missing`);
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) throw new BadRequestException(`${k} must be a whole number from 1 to 5`);
      out[k] = v;
    }
    return out;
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

/** A candidate's whole number for HR (owner, 17 Dec 2026), or null when none is saved or it cannot be read. */
function wholeCandidatePhone(phoneEnc: string | null | undefined): string | null {
  if (!phoneEnc) return null;
  try {
    return shownNumber(decryptHrValue(phoneEnc));
  } catch {
    return null;
  }
}
