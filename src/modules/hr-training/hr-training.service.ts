import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { COURSE_KINDS, DEFAULT_DUE_DAYS, EXPIRING_SOON_DAYS, TRAINING_ROLES, addDays, outcome, statusOf, type TrainingStatus } from './training-rules';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const LIST_LIMIT = 500;

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

function istToday(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function date(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date like 2026-12-31`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  return d;
}

function day(v: Date | null): string | null {
  return v ? v.toISOString().slice(0, 10) : null;
}

function text(value: unknown, label: string, min: number, max: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const t = value.trim();
  if (t.length < min || t.length > max) throw new BadRequestException(`${label} must be ${min} to ${max} characters`);
  if (AADHAAR_SHAPE.test(t)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type an Aadhaar number here`);
  return t;
}

function wholeNumber(value: unknown, label: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new BadRequestException(`${label} must be a whole number from ${min} to ${max}`);
  return value;
}

function oneOf<T extends string>(value: unknown, list: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(list as readonly string[]).includes(value)) throw new BadRequestException(`${label} must be one of ${list.join(', ')}`);
  return value as T;
}

/**
 * Training and certification for HR and the CEO (10 Dec 2026). A course is something people in some roles must learn;
 * HR assigns it with a due date and records the result (a score when the course has a pass mark). A certificate can
 * run out and then shows as expired until a new record is made. No money, no health or personal details; a note is
 * a short job-only text.
 */
@Injectable()
export class HrTrainingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private courseView(c: { id: string; key: string; title: string; summary: string | null; kind: string; roles: string[]; validForMonths: number | null; passMarkPercent: number | null; active: boolean; createdAt: Date }) {
    return { id: c.id, key: c.key, title: c.title, summary: c.summary, kind: c.kind, roles: c.roles, validForMonths: c.validForMonths, passMarkPercent: c.passMarkPercent, active: c.active, createdAt: c.createdAt.toISOString() };
  }

  async listCourses(includeRetired = false) {
    const rows = await this.prisma.hrTrainingCourse.findMany({ where: includeRetired ? {} : { active: true }, orderBy: { title: 'asc' }, take: LIST_LIMIT });
    return { total: rows.length, rows: rows.map((c) => this.courseView(c)) };
  }

  async createCourse(body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['key', 'title', 'summary', 'kind', 'roles', 'validForMonths', 'passMarkPercent']);
    if (typeof input.key !== 'string' || !KEY.test(input.key)) throw new BadRequestException('Key is 3 to 40 lowercase letters, digits or dashes');
    const title = text(input.title, 'Title', 3, 80);
    if (!title) throw new BadRequestException('Title is needed');
    const kind = oneOf(input.kind, COURSE_KINDS, 'Kind');
    let roles: string[] = [];
    if (input.roles !== undefined) {
      if (!Array.isArray(input.roles)) throw new BadRequestException('Roles must be a list');
      roles = input.roles.map((r) => oneOf(r, TRAINING_ROLES, 'Role'));
    }
    const validForMonths = wholeNumber(input.validForMonths, 'Valid for months', 1, 60);
    const passMarkPercent = wholeNumber(input.passMarkPercent, 'Pass mark', 1, 100);
    const clash = await this.prisma.hrTrainingCourse.findUnique({ where: { key: input.key }, select: { id: true } });
    if (clash) throw new ConflictException('A course with this key exists');
    const row = await this.prisma.hrTrainingCourse.create({ data: { key: input.key, title, summary: text(input.summary, 'Summary', 2, 300), kind, roles, validForMonths, passMarkPercent, createdByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.training_course_created', entityType: 'HrTrainingCourse', entityCode: row.id, changedFields: ['key', 'title', 'kind'] });
    return this.courseView(row);
  }

  async updateCourse(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['title', 'summary', 'active', 'validForMonths', 'passMarkPercent']);
    const course = await this.prisma.hrTrainingCourse.findUnique({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    const title = input.title === undefined ? course.title : (text(input.title, 'Title', 3, 80) ?? course.title);
    const summary = input.summary === undefined ? course.summary : text(input.summary, 'Summary', 2, 300);
    if (input.active !== undefined && typeof input.active !== 'boolean') throw new BadRequestException('Active must be true or false');
    const active = typeof input.active === 'boolean' ? input.active : course.active;
    const validForMonths = input.validForMonths === undefined ? course.validForMonths : wholeNumber(input.validForMonths, 'Valid for months', 1, 60);
    const passMarkPercent = input.passMarkPercent === undefined ? course.passMarkPercent : wholeNumber(input.passMarkPercent, 'Pass mark', 1, 100);
    const row = await this.prisma.hrTrainingCourse.update({ where: { id }, data: { title, summary, active, validForMonths, passMarkPercent } });
    await this.audit.log({ actorId: actor.id, action: 'hr.training_course_updated', entityType: 'HrTrainingCourse', entityCode: id, changedFields: Object.keys(input) });
    return this.courseView(row);
  }

  /** Assigns a course to named people, or to everyone active in the course's roles. A person with an open record is skipped. */
  async assign(body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['courseId', 'staffIds', 'everyone', 'dueOn']);
    if (typeof input.courseId !== 'string') throw new BadRequestException('Pick a course');
    const course = await this.prisma.hrTrainingCourse.findUnique({ where: { id: input.courseId } });
    if (!course || !course.active) throw new NotFoundException('Course not found');
    const today = istToday(now);
    const dueOn = input.dueOn === undefined ? addDays(today, DEFAULT_DUE_DAYS) : date(input.dueOn, 'Due date');
    if (dueOn.getTime() < today.getTime()) throw new BadRequestException('The due date cannot be in the past');

    let staffIds: string[];
    if (input.everyone === true) {
      if (input.staffIds !== undefined) throw new BadRequestException('Give either people or everyone, not both');
      if (course.roles.length === 0) throw new BadRequestException('This course is not tied to roles: pick the people');
      const rows = await this.prisma.staff.findMany({ where: { role: { in: course.roles }, status: { not: 'deactivated' } }, select: { id: true }, take: LIST_LIMIT });
      staffIds = rows.map((r) => r.id);
    } else {
      if (!Array.isArray(input.staffIds) || input.staffIds.length === 0 || input.staffIds.length > 200 || input.staffIds.some((s) => typeof s !== 'string')) throw new BadRequestException('Pick one or more people (up to 200)');
      const found = await this.prisma.staff.findMany({ where: { id: { in: input.staffIds as string[] }, status: { not: 'deactivated' }, role: { not: 'ceo' } }, select: { id: true } });
      staffIds = found.map((f) => f.id);
      if (staffIds.length !== new Set(input.staffIds as string[]).size) throw new BadRequestException('One or more people are unknown or not active');
    }
    const open = await this.prisma.hrTrainingRecord.findMany({ where: { courseId: course.id, completedOn: null, staffId: { in: staffIds } }, select: { staffId: true } });
    const skip = new Set(open.map((o) => o.staffId));
    const toAssign = staffIds.filter((s) => !skip.has(s));
    for (const staffId of toAssign) {
      await this.prisma.hrTrainingRecord.create({ data: { staffId, courseId: course.id, assignedOn: today, dueOn, assignedByStaffId: actor.id } });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.training_assigned', entityType: 'HrTrainingCourse', entityCode: course.id, changedFields: ['assigned'] });
    return { assigned: toAssign.length, skipped: skip.size };
  }

  private recordView(r: { id: string; staffId: string; courseId: string; assignedOn: Date; dueOn: Date; completedOn: Date | null; scorePercent: number | null; passed: boolean | null; validUntil: Date | null; note: string | null }, today: Date, who: Map<string, { name: string; code: string; role: string }>, courses: Map<string, string>) {
    const person = who.get(r.staffId);
    return {
      id: r.id,
      staffId: r.staffId,
      staffName: person?.name ?? null,
      staffCode: person?.code ?? null,
      role: person?.role ?? null,
      courseId: r.courseId,
      course: courses.get(r.courseId) ?? null,
      assignedOn: day(r.assignedOn),
      dueOn: day(r.dueOn),
      completedOn: day(r.completedOn),
      scorePercent: r.scorePercent,
      passed: r.passed,
      validUntil: day(r.validUntil),
      note: r.note,
      status: statusOf(r, today),
    };
  }

  async listRecords(filter: { staffId?: string; courseId?: string; status?: string }, now: Date) {
    const statuses: TrainingStatus[] = ['assigned', 'overdue', 'completed', 'failed', 'expired'];
    if (filter.status !== undefined && !(statuses as string[]).includes(filter.status)) throw new BadRequestException(`Status must be one of ${statuses.join(', ')}`);
    const rows = await this.prisma.hrTrainingRecord.findMany({ where: { staffId: filter.staffId, courseId: filter.courseId }, orderBy: [{ dueOn: 'asc' }, { createdAt: 'desc' }], take: LIST_LIMIT });
    const staffRows = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.staffId))] } }, select: { id: true, name: true, code: true, role: true } });
    const courseRows = await this.prisma.hrTrainingCourse.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.courseId))] } }, select: { id: true, title: true } });
    const who = new Map(staffRows.map((s) => [s.id, s]));
    const courses = new Map(courseRows.map((c) => [c.id, c.title]));
    const today = istToday(now);
    const views = rows.map((r) => this.recordView(r, today, who, courses));
    // An expired certificate that was renewed by a later passed record is not a problem any more.
    const latestPassed = new Map<string, number>();
    for (const r of rows) if (r.completedOn && r.passed) latestPassed.set(`${r.staffId}:${r.courseId}`, Math.max(latestPassed.get(`${r.staffId}:${r.courseId}`) ?? 0, r.completedOn.getTime()));
    const live = views.filter((v) => v.status !== 'expired' || (rows.find((r) => r.id === v.id)?.completedOn?.getTime() ?? 0) >= (latestPassed.get(`${v.staffId}:${v.courseId}`) ?? 0));
    const out = filter.status ? live.filter((v) => v.status === filter.status) : live;
    return { total: out.length, rows: out };
  }

  async complete(id: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['completedOn', 'scorePercent', 'note']);
    const record = await this.prisma.hrTrainingRecord.findUnique({ where: { id }, include: { course: true } });
    if (!record) throw new NotFoundException('Record not found');
    if (record.completedOn) throw new ConflictException('This record is already completed. Assign the course again for a retake');
    const today = istToday(now);
    const completedOn = input.completedOn === undefined ? today : date(input.completedOn, 'Completed on');
    if (completedOn.getTime() > today.getTime()) throw new BadRequestException('Completed on cannot be in the future');
    if (completedOn.getTime() < record.assignedOn.getTime()) throw new BadRequestException('Completed on cannot be before it was assigned');
    const scorePercent = wholeNumber(input.scorePercent, 'Score', 0, 100);
    const result = outcome({ passMarkPercent: record.course.passMarkPercent, validForMonths: record.course.validForMonths, scorePercent, completedOn });
    const row = await this.prisma.hrTrainingRecord.update({ where: { id }, data: { completedOn, scorePercent, passed: result.passed, validUntil: result.validUntil, note: text(input.note, 'Note', 2, 200), recordedByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.training_completed', entityType: 'HrTrainingRecord', entityCode: id, changedFields: ['completedOn', 'scorePercent', 'passed'] });
    const who = new Map<string, { name: string; code: string; role: string }>();
    return this.recordView(row, today, who, new Map([[record.courseId, record.course.title]]));
  }

  /** The board: how many are overdue, failed, expired or expiring soon, and which courses are behind. */
  async summary(now: Date) {
    const list = await this.listRecords({}, now);
    const today = istToday(now);
    const soon = addDays(today, EXPIRING_SOON_DAYS).getTime();
    const expiringSoon = list.rows.filter((r) => r.status === 'completed' && r.validUntil && new Date(`${r.validUntil}T00:00:00.000Z`).getTime() <= soon).length;
    const count = (s: TrainingStatus) => list.rows.filter((r) => r.status === s).length;
    return { assigned: count('assigned'), overdue: count('overdue'), failed: count('failed'), expired: count('expired'), expiringSoon, completed: count('completed') };
  }
}
