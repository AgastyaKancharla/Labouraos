import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { loadDueCalendar } from '../hr/due-calendar';
import { addWorkingDays } from '../hr/staff-checklist';
import { HrClock } from '../hr-letters/hr-clock';
import { PricingService } from '../pricing/pricing.service';
import { WEEK1, WEEK1_QUIZ_GAP_WORKING_DAYS, WEEK1_QUIZ_PASS_PERCENT, Week1Track, eligibleAudit, eligibleVisit, isTrainingStartDay, trainingEndsOn } from './week1';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const NOTE_MIN = 10;
const NOTE_MAX = 300;

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

function istToday(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function idList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string') || value.length > 20) throw new BadRequestException(`${label} must be a short list of ids`);
  return [...new Set(value as string[])];
}

/**
 * Week-1 certification (owner decisions 11 Dec 2026): a new call or field agent trains for a few working days, takes the
 * quiz (HR types the score) and HR passes them on evidence: scored calls (call agents) or checked visits (field agents).
 * HR and the CEO only. Nothing here blocks work: the "hard block" is a separate, held change. Audit rows hold ids only.
 */
@Injectable()
export class HrCertificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly clock: HrClock,
  ) {}

  private async view(c: { id: string; staffId: string; track: string; attempt: number; status: string; trainingStartsOn: Date; trainingDays: number; quizRecordId: string | null; decidedAt: Date | null; note: string | null }, today: Date, cal: Awaited<ReturnType<typeof loadDueCalendar>>, quiz: { completedOn: Date | null; passed: boolean | null; scorePercent: number | null } | null, person: { name: string; code: string } | undefined) {
    const endsOn = trainingEndsOn(c.trainingStartsOn, c.trainingDays, cal);
    return {
      id: c.id,
      staffId: c.staffId,
      staffName: person?.name ?? null,
      staffCode: person?.code ?? null,
      track: c.track,
      attempt: c.attempt,
      status: c.status,
      // "training" until the last training day is over, then "testing" (quiz and evidence).
      phase: c.status !== 'open' ? c.status : today.getTime() <= endsOn.getTime() ? 'training' : 'testing',
      trainingStartsOn: ymd(c.trainingStartsOn),
      trainingEndsOn: ymd(endsOn),
      quiz: quiz ? { completed: Boolean(quiz.completedOn), passed: quiz.passed, scorePercent: quiz.scorePercent } : null,
      quizRecordId: c.quizRecordId,
      decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
      note: c.note,
    };
  }

  async list(status?: string) {
    if (status !== undefined && !['open', 'passed', 'failed'].includes(status)) throw new BadRequestException('Status must be open, passed or failed');
    const now = this.clock.now();
    const rows = await this.prisma.hrCertification.findMany({ where: { status }, orderBy: [{ createdAt: 'desc' }], take: 300 });
    const [people, records, cal] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: rows.map((r) => r.staffId) } }, select: { id: true, name: true, code: true } }),
      this.prisma.hrTrainingRecord.findMany({ where: { id: { in: rows.map((r) => r.quizRecordId).filter((i): i is string => Boolean(i)) } }, select: { id: true, completedOn: true, passed: true, scorePercent: true } }),
      loadDueCalendar(this.prisma, this.pricing, now),
    ]);
    const who = new Map(people.map((p) => [p.id, p]));
    const quiz = new Map(records.map((r) => [r.id, r]));
    const today = istToday(now);
    const views = await Promise.all(rows.map((r) => this.view(r, today, cal, r.quizRecordId ? (quiz.get(r.quizRecordId) ?? null) : null, who.get(r.staffId))));
    return { total: views.length, rows: views };
  }

  async start(body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['staffId', 'trainingStartsOn']);
    if (typeof input.staffId !== 'string') throw new BadRequestException('Choose the person');
    if (typeof input.trainingStartsOn !== 'string' || !DAY.test(input.trainingStartsOn)) throw new BadRequestException('Training starts on must be a date like 2026-12-14');
    const startsOn = new Date(`${input.trainingStartsOn}T00:00:00.000Z`);
    if (Number.isNaN(startsOn.getTime()) || ymd(startsOn) !== input.trainingStartsOn) throw new BadRequestException('Training starts on is not a real date');
    const staff = await this.prisma.staff.findUnique({ where: { id: input.staffId }, select: { id: true, code: true, role: true, status: true, isOwnerAccount: true } });
    if (!staff || staff.status === 'deactivated') throw new NotFoundException('Person not found');
    if (staff.role !== 'call_agent' && staff.role !== 'field_agent') throw new BadRequestException('Week 1 is for call agents and field agents');
    if (staff.isOwnerAccount) throw new BadRequestException('Week 1 is not for owner accounts');
    const track = staff.role as Week1Track;
    const plan = WEEK1[track];
    const open = await this.prisma.hrCertification.findFirst({ where: { staffId: staff.id, status: 'open' }, select: { id: true } });
    if (open) throw new ConflictException('This person already has an open week 1');
    const latest = await this.prisma.hrCertification.findFirst({ where: { staffId: staff.id }, orderBy: { attempt: 'desc' }, select: { attempt: true } });
    const courses = await this.prisma.hrTrainingCourse.findMany({ where: { key: { in: [...plan.courseKeys] } }, select: { id: true, key: true } });
    const courseId = (key: string) => courses.find((c) => c.key === key)?.id;
    const trainingCourse = courseId(plan.courseKeys[0]);
    const quizCourse = courseId(plan.courseKeys[1]);
    if (!trainingCourse || !quizCourse) throw new ConflictException('The week-1 courses are not set up yet');
    const cal = await loadDueCalendar(this.prisma, this.pricing, this.clock.now());
    if (!isTrainingStartDay(startsOn, cal)) throw new BadRequestException('Training cannot start on a weekly day off or a holiday. Choose a working day');
    const endsOn = trainingEndsOn(startsOn, plan.trainingDays, cal);
    const quizDue = addWorkingDays(endsOn, WEEK1_QUIZ_GAP_WORKING_DAYS, cal);
    const today = istToday(this.clock.now());
    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const training = await tx.hrTrainingRecord.create({ data: { staffId: staff.id, courseId: trainingCourse, assignedOn: today, dueOn: endsOn, assignedByStaffId: actor.id } });
        const quiz = await tx.hrTrainingRecord.create({ data: { staffId: staff.id, courseId: quizCourse, assignedOn: today, dueOn: quizDue, assignedByStaffId: actor.id } });
        return tx.hrCertification.create({ data: { staffId: staff.id, track, attempt: (latest?.attempt ?? 0) + 1, status: 'open', trainingStartsOn: startsOn, trainingDays: plan.trainingDays, trainingRecordId: training.id, quizRecordId: quiz.id, createdByStaffId: actor.id } });
      });
    } catch (e) {
      // The one-open-per-person index: two requests at once.
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('This person already has an open week 1');
      throw e;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.certification_started', entityType: 'HrCertification', entityCode: created.id, changedFields: ['status', 'trainingStartsOn'] });
    const person = await this.prisma.staff.findUnique({ where: { id: staff.id }, select: { name: true, code: true } });
    return this.view(created, today, cal, null, person ?? undefined);
  }

  async detail(id: string) {
    const now = this.clock.now();
    const c = await this.prisma.hrCertification.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Certification not found');
    const plan = WEEK1[c.track as Week1Track];
    const [person, quiz, cal, audits, visits, training] = await Promise.all([
      this.prisma.staff.findUnique({ where: { id: c.staffId }, select: { name: true, code: true } }),
      c.quizRecordId ? this.prisma.hrTrainingRecord.findUnique({ where: { id: c.quizRecordId }, select: { id: true, completedOn: true, passed: true, scorePercent: true } }) : null,
      loadDueCalendar(this.prisma, this.pricing, now),
      c.track === 'call_agent' ? this.eligibleAudits(c.staffId, c.trainingStartsOn) : [],
      c.track === 'field_agent' ? this.eligibleVisits(c.staffId, c.trainingStartsOn) : [],
      this.prisma.attendanceSegment.findMany({ where: { staffId: c.staffId, status: 'training', startedAt: { gte: c.trainingStartsOn } }, select: { startedAt: true, endedAt: true } }),
    ]);
    // Information only: the time the person spent in the "training" status since the start. It never decides anything.
    const trainingSeconds = training.reduce((sum, s) => sum + Math.max(0, Math.round(((s.endedAt ?? now).getTime() - s.startedAt.getTime()) / 1000)), 0);
    return {
      ...(await this.view(c, istToday(now), cal, quiz, person ?? undefined)),
      evidence: { kind: plan.evidence.kind, needed: plan.evidence.count, audits, visits },
      trainingStatusSeconds: trainingSeconds,
    };
  }

  private async eligibleAudits(staffId: string, since: Date) {
    const rows = await this.prisma.callQualityScore.findMany({ where: { staffId, scoredByStaffId: { not: staffId }, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, staffId: true, scoredByStaffId: true, createdAt: true, formVersion: true, score: true, criticalFails: true, auditType: true } });
    return rows.filter((a) => eligibleAudit(a, staffId, since)).map((a) => ({ id: a.id, score: a.score, auditType: a.auditType, on: a.createdAt.toISOString().slice(0, 10) }));
  }

  private async eligibleVisits(staffId: string, since: Date) {
    const rows = await this.prisma.businessVisit.findMany({ where: { staffId, visitedAt: { gte: since }, gpsSuspect: false, geofenceFlag: false, boardPhotoPath: { not: null }, proofAt: { not: null }, outcomeRecordedAt: { not: null } }, orderBy: { visitedAt: 'desc' }, take: 100, select: { id: true, staffId: true, visitedAt: true, boardPhotoPath: true, proofAt: true, outcomeRecordedAt: true, gpsSuspect: true, geofenceFlag: true, businessId: true } });
    return rows.filter((v) => eligibleVisit(v, staffId, since)).map((v) => ({ id: v.id, businessId: v.businessId, on: v.visitedAt.toISOString().slice(0, 10) }));
  }

  async decide(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['decision', 'auditIds', 'visitIds', 'note']);
    if (input.decision !== 'passed' && input.decision !== 'failed') throw new BadRequestException('Decision must be passed or failed');
    const c = await this.prisma.hrCertification.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Certification not found');
    if (c.status !== 'open') throw new ConflictException('This week 1 is already decided');
    const plan = WEEK1[c.track as Week1Track];
    let note: string | null = null;
    if (input.note !== undefined && input.note !== null && input.note !== '') {
      if (typeof input.note !== 'string') throw new BadRequestException('Note must be text');
      note = input.note.trim();
      if (note.length < NOTE_MIN || note.length > NOTE_MAX) throw new BadRequestException(`Note must be ${NOTE_MIN} to ${NOTE_MAX} characters`);
      if (AADHAAR_SHAPE.test(note)) throw new BadRequestException('Note looks like an Aadhaar number. Never type an Aadhaar number here');
    }
    const now = this.clock.now();
    let auditIds: string[] = [];
    let visitIds: string[] = [];
    if (input.decision === 'failed') {
      if (!note) throw new BadRequestException(`Say why in ${NOTE_MIN} to ${NOTE_MAX} characters`);
    } else {
      // Training must be over: the last training day has to be behind us (the same rule that closes "training open").
      const cal = await loadDueCalendar(this.prisma, this.pricing, now);
      const endsOn = trainingEndsOn(c.trainingStartsOn, c.trainingDays, cal);
      if (istToday(now).getTime() <= endsOn.getTime()) throw new ConflictException(`Training is not over yet. It ends on ${ymd(endsOn)}, so pass can be recorded from the next day`);
      const quiz = c.quizRecordId ? await this.prisma.hrTrainingRecord.findUnique({ where: { id: c.quizRecordId }, select: { completedOn: true, passed: true, scorePercent: true } }) : null;
      // The fixed week-1 threshold is checked on the score itself: the course's own pass mark may be edited or removed.
      if (!quiz?.completedOn || quiz.passed !== true || quiz.scorePercent === null || quiz.scorePercent < WEEK1_QUIZ_PASS_PERCENT) throw new ConflictException(`The quiz is not completed with at least ${WEEK1_QUIZ_PASS_PERCENT} percent yet`);
      if (plan.evidence.kind === 'audits') {
        auditIds = idList(input.auditIds, 'Audits');
        if (auditIds.length !== plan.evidence.count) throw new BadRequestException(`Pick exactly ${plan.evidence.count} scored calls`);
        const ok = new Set((await this.eligibleAudits(c.staffId, c.trainingStartsOn)).map((a) => a.id));
        if (!auditIds.every((a) => ok.has(a))) throw new BadRequestException('One of the calls does not count: it must be his own call, scored by someone else after training started, at least the pass mark and with no critical fail');
      } else {
        visitIds = idList(input.visitIds, 'Visits');
        if (visitIds.length !== plan.evidence.count) throw new BadRequestException(`Pick exactly ${plan.evidence.count} checked visits`);
        const ok = await this.eligibleVisits(c.staffId, c.trainingStartsOn);
        const picked = ok.filter((v) => visitIds.includes(v.id));
        if (picked.length !== visitIds.length) throw new BadRequestException('One of the visits does not count: it needs the board photo, proof and outcome, with no GPS or geofence flag, after training started');
        if (new Set(picked.map((v) => v.businessId)).size !== picked.length) throw new BadRequestException('The visits must be at different shops');
      }
    }
    const claimed = await this.prisma.hrCertification.updateMany({ where: { id, status: 'open' }, data: { status: input.decision, auditIds, visitIds, decidedByStaffId: actor.id, decidedAt: now, note } });
    if (claimed.count !== 1) throw new ConflictException('This week 1 is already decided');
    await this.audit.log({ actorId: actor.id, action: 'hr.certification_decided', entityType: 'HrCertification', entityCode: id, changedFields: ['status', 'auditIds', 'visitIds'].filter((f) => (f === 'auditIds' ? auditIds.length > 0 : f === 'visitIds' ? visitIds.length > 0 : true)) });
    return this.detail(id);
  }

  /** Counts for HR-Home: open week-1s still in training, and open ones whose training is over (test due). */
  async dueCounts(now: Date): Promise<{ trainingOpen: number; certificationTestDue: number }> {
    const open = await this.prisma.hrCertification.findMany({ where: { status: 'open' }, select: { trainingStartsOn: true, trainingDays: true } });
    if (open.length === 0) return { trainingOpen: 0, certificationTestDue: 0 };
    const cal = await loadDueCalendar(this.prisma, this.pricing, now);
    const today = istToday(now);
    let trainingOpen = 0;
    let certificationTestDue = 0;
    for (const c of open) {
      if (today.getTime() <= trainingEndsOn(c.trainingStartsOn, c.trainingDays, cal).getTime()) trainingOpen += 1;
      else certificationTestDue += 1;
    }
    return { trainingOpen, certificationTestDue };
  }
}

