import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  CHECKLIST_ROLES,
  ChecklistItemSpec,
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  DocumentStatus,
  checklistFor,
  stateOf,
} from './joining-checklist';
import { decryptHrValue, encryptHrValue, last4 } from './hr-pii';

export interface HrActor {
  id: string;
  role: string;
}

/** Most reveals of PAN, address or emergency contact one person may make in an hour (plan 6.3, PR 6). */
export const REVEAL_LIMIT_PER_HOUR = 20;
export const REVEAL_ACTION = 'hr.profile_revealed';
export const REVEAL_FIELDS = ['pan', 'address', 'emergency'] as const;
export type RevealField = (typeof REVEAL_FIELDS)[number];

const EMPLOYMENT_TYPES = ['full_time', 'intern', 'fixed_term'] as const;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Twelve digits, with or without spaces or dashes between groups of four: the shape of an Aadhaar number. */
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

const SEARCH_LIMIT = 500;

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export function parseDay(value: unknown, label: string): Date | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date like 2026-12-31`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  return date;
}

/** Free text: trimmed, bounded, and never an Aadhaar number (AGENTS 2.3). */
export function parseText(value: unknown, label: string, min: number, max: number): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const text = value.trim();
  if (text.length < min || text.length > max) throw new BadRequestException(`${label} must be ${min} to ${max} characters`);
  if (AADHAAR_SHAPE.test(text)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type an Aadhaar number here`);
  return text;
}

function parseDigits(value: unknown, label: string, lengths: readonly number[]): string | null {
  if (value === null || value === '') return null;
  const digits = typeof value === 'string' || typeof value === 'number' ? String(value).replace(/[\s-]/g, '') : '';
  if (!/^\d+$/.test(digits) || !lengths.includes(digits.length)) throw new BadRequestException(`${label} must be ${lengths.join(' or ')} digits`);
  return digits;
}

/** "+91 98765 43210" and "919876543210" become the 10 digit number; a 10 digit number that starts with 91 is left alone. */
function withoutCountryCode(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const compact = value.replace(/[\s-]/g, '');
  if (/^\+91\d{10}$/.test(compact)) return compact.slice(3);
  if (/^91\d{10}$/.test(compact)) return compact.slice(2);
  return value;
}

const ageOn = (born: Date, now: Date): number => {
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age;
};

export interface ProfileRow {
  legalName: string | null;
  dateOfBirth: Date | null;
  designation: string | null;
  employmentType: string | null;
  probationEndsOn: Date | null;
  confirmedOn: Date | null;
  noticeDays: number | null;
  uan: string | null;
  uanKycDone: boolean;
  esiNumber: string | null;
  esiRegisteredOn: Date | null;
  dlExpiry: Date | null;
  panEnc: string | null;
  panLast4: string | null;
  addressEnc: string | null;
  emergencyNameEnc: string | null;
  emergencyPhoneEnc: string | null;
  emergencyPhoneLast4: string | null;
}

const EMPTY_PROFILE: ProfileRow = {
  legalName: null,
  dateOfBirth: null,
  designation: null,
  employmentType: null,
  probationEndsOn: null,
  confirmedOn: null,
  noticeDays: null,
  uan: null,
  uanKycDone: false,
  esiNumber: null,
  esiRegisteredOn: null,
  dlExpiry: null,
  panEnc: null,
  panLast4: null,
  addressEnc: null,
  emergencyNameEnc: null,
  emergencyPhoneEnc: null,
  emergencyPhoneLast4: null,
};

/** What the screens get: values that identify someone are never in it, only whether they are set and the last 4. */
function profileView(row: ProfileRow | null) {
  const p = row ?? EMPTY_PROFILE;
  return {
    legalName: p.legalName,
    dateOfBirth: day(p.dateOfBirth),
    designation: p.designation,
    employmentType: p.employmentType,
    probationEndsOn: day(p.probationEndsOn),
    confirmedOn: day(p.confirmedOn),
    noticeDays: p.noticeDays,
    uan: p.uan,
    uanKycDone: p.uanKycDone,
    esiNumber: p.esiNumber,
    esiRegisteredOn: day(p.esiRegisteredOn),
    dlExpiry: day(p.dlExpiry),
    pan: { set: Boolean(p.panEnc), last4: p.panLast4 },
    address: { set: Boolean(p.addressEnc) },
    emergencyContact: { set: Boolean(p.emergencyNameEnc && p.emergencyPhoneEnc), phoneLast4: p.emergencyPhoneLast4 },
  };
}

export interface DocRow {
  kind: string;
  status: string;
  note: string | null;
  expiresOn: Date | null;
  checkedAt: Date;
}

export function checklistView(role: string, docs: DocRow[], profile: ProfileRow | null) {
  const byKind = new Map(docs.map((d) => [d.kind, d]));
  const items = checklistFor(role).map((spec: ChecklistItemSpec) => {
    if (spec.source === 'profile') {
      const done = spec.key === 'date_of_birth' ? Boolean(profile?.dateOfBirth) : Boolean(profile?.emergencyNameEnc && profile?.emergencyPhoneEnc);
      return { key: spec.key, label: spec.label, group: spec.group, source: spec.source, required: spec.required, hasExpiry: false, state: done ? 'done' : 'missing', status: null as string | null, note: null as string | null, expiresOn: null as string | null, checkedAt: null as string | null };
    }
    const doc = byKind.get(spec.key);
    return {
      key: spec.key,
      label: spec.label,
      group: spec.group,
      source: spec.source,
      required: spec.required,
      hasExpiry: spec.hasExpiry,
      state: stateOf(doc?.status as DocumentStatus | undefined),
      status: doc?.status ?? null,
      note: doc?.note ?? null,
      expiresOn: day(doc?.expiresOn ?? null),
      checkedAt: doc?.checkedAt.toISOString() ?? null,
    };
  });
  const required = items.filter((i) => i.required);
  return {
    items,
    requiredCount: required.length,
    requiredDone: required.filter((i) => i.state === 'done' || i.state === 'not_needed').length,
  };
}

/**
 * HR-People (HR wave 1d): the staff list and one person's file for HR and the CEO. Staff records only: no
 * salary, no customer data, never the CEO's own record. Identifying fields (PAN, address, emergency
 * contact) are encrypted at rest and shown in full only through `reveal`, which writes its own audit row and
 * has an hourly limit. Aadhaar numbers and copies are refused, and no health or family detail has a field.
 */
@Injectable()
export class HrPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(filter: { q?: string; role?: string; status?: string }) {
    const role = filter.role && (CHECKLIST_ROLES as readonly string[]).includes(filter.role) ? filter.role : undefined;
    if (filter.role && !role) throw new BadRequestException('Unknown role');
    const status = filter.status && ['active', 'pending_invite', 'deactivated'].includes(filter.status) ? filter.status : undefined;
    if (filter.status && !status) throw new BadRequestException('Unknown status');
    const q = filter.q?.trim().slice(0, 60);
    const staff = await this.prisma.staff.findMany({
      where: {
        role: role ?? { in: [...CHECKLIST_ROLES] },
        status: status ?? undefined,
        OR: q ? [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] : undefined,
      },
      select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, isIntern: true },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      take: SEARCH_LIMIT,
    });
    const ids = staff.map((s) => s.id);
    const [docs, profiles] = await Promise.all([
      this.prisma.staffDocument.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, kind: true, status: true, note: true, expiresOn: true, checkedAt: true } }),
      this.prisma.staffProfile.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, dateOfBirth: true, emergencyNameEnc: true, emergencyPhoneEnc: true } }),
    ]);
    const docsBy = new Map<string, DocRow[]>();
    for (const d of docs) docsBy.set(d.staffId, [...(docsBy.get(d.staffId) ?? []), d]);
    const profileBy = new Map(profiles.map((p) => [p.staffId, p]));
    return {
      total: staff.length,
      rows: staff.map((s) => {
        const file = checklistView(s.role, docsBy.get(s.id) ?? [], (profileBy.get(s.id) as ProfileRow | undefined) ?? null);
        return {
          id: s.id,
          code: s.code,
          name: s.name,
          role: s.role,
          status: s.status,
          isIntern: s.isIntern,
          joinedOn: day(s.joinedOn),
          joiningFile: { required: file.requiredCount, done: file.requiredDone },
        };
      }),
    };
  }

  /** One person's file. The CEO and any role without a joining file are "not found" here. */
  async person(staffId: string) {
    const staff = await this.findPerson(staffId);
    const [profile, docs] = await Promise.all([
      this.prisma.staffProfile.findUnique({ where: { staffId } }),
      this.prisma.staffDocument.findMany({ where: { staffId }, select: { kind: true, status: true, note: true, expiresOn: true, checkedAt: true } }),
    ]);
    const [reportsTo, teamLead] = await Promise.all([
      staff.reportsToId ? this.prisma.staff.findUnique({ where: { id: staff.reportsToId }, select: { name: true } }) : null,
      staff.teamLeadId ? this.prisma.staff.findUnique({ where: { id: staff.teamLeadId }, select: { name: true } }) : null,
    ]);
    return {
      staff: {
        id: staff.id,
        code: staff.code,
        name: staff.name,
        role: staff.role,
        status: staff.status,
        email: staff.email,
        city: staff.city,
        isIntern: staff.isIntern,
        joinedOn: day(staff.joinedOn),
        reportsToName: reportsTo?.name ?? null,
        teamLeadName: teamLead?.name ?? null,
      },
      profile: profileView(profile),
      joiningFile: checklistView(staff.role, docs, profile),
    };
  }

  async updateProfile(staffId: string, body: Record<string, unknown>, actor: HrActor, now: Date) {
    const staff = await this.findPerson(staffId);
    const input = body ?? {};
    const allowed = new Set(['legalName', 'dateOfBirth', 'designation', 'employmentType', 'probationEndsOn', 'confirmedOn', 'noticeDays', 'uan', 'uanKycDone', 'esiNumber', 'esiRegisteredOn', 'dlExpiry', 'pan', 'address', 'emergencyName', 'emergencyPhone']);
    const unknown = Object.keys(input).filter((k) => !allowed.has(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    if (!Object.keys(input).length) throw new BadRequestException('Send at least one field');

    const existing = await this.prisma.staffProfile.findUnique({ where: { staffId } });
    const next: ProfileRow = { ...EMPTY_PROFILE, ...(existing ?? {}) };
    const changed: string[] = [];
    const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);

    if (has('legalName')) { next.legalName = parseText(input.legalName, 'Legal name', 2, 120); changed.push('legalName'); }
    if (has('designation')) { next.designation = parseText(input.designation, 'Designation', 2, 80); changed.push('designation'); }
    if (has('dateOfBirth')) {
      const born = parseDay(input.dateOfBirth, 'Date of birth');
      if (born && ageOn(born, now) < 18) throw new BadRequestException('Date of birth: staff must be 18 or older');
      if (born && ageOn(born, now) > 80) throw new BadRequestException('Date of birth looks wrong');
      next.dateOfBirth = born;
      changed.push('dateOfBirth');
    }
    if (has('employmentType')) {
      const v = input.employmentType;
      if (v !== null && !(typeof v === 'string' && (EMPLOYMENT_TYPES as readonly string[]).includes(v))) throw new BadRequestException(`Employment type must be one of ${EMPLOYMENT_TYPES.join(', ')}`);
      next.employmentType = v as string | null;
      changed.push('employmentType');
    }
    if (has('probationEndsOn')) { next.probationEndsOn = parseDay(input.probationEndsOn, 'Probation end'); changed.push('probationEndsOn'); }
    if (has('confirmedOn')) { next.confirmedOn = parseDay(input.confirmedOn, 'Confirmed on'); changed.push('confirmedOn'); }
    if (has('esiRegisteredOn')) { next.esiRegisteredOn = parseDay(input.esiRegisteredOn, 'ESI registered on'); changed.push('esiRegisteredOn'); }
    if (has('dlExpiry')) { next.dlExpiry = parseDay(input.dlExpiry, 'Licence expiry'); changed.push('dlExpiry'); }
    if (has('noticeDays')) {
      const v = input.noticeDays;
      if (v !== null && !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 180)) throw new BadRequestException('Notice days must be a whole number from 0 to 180');
      next.noticeDays = v as number | null;
      changed.push('noticeDays');
    }
    if (has('uan')) {
      const uan = parseDigits(input.uan, 'UAN', [12]);
      // A UAN starts with 1; an Aadhaar number never starts with 0 or 1. Anything else is refused so an Aadhaar number cannot land in this box.
      if (uan && !uan.startsWith('1')) throw new BadRequestException('That does not look like a UAN (the PF number). Never type an Aadhaar number here');
      next.uan = uan;
      changed.push('uan');
    }
    if (has('uanKycDone')) {
      if (typeof input.uanKycDone !== 'boolean') throw new BadRequestException('UAN KYC done must be true or false');
      next.uanKycDone = input.uanKycDone;
      changed.push('uanKycDone');
    }
    if (has('esiNumber')) { next.esiNumber = parseDigits(input.esiNumber, 'ESI number', [10, 17]); changed.push('esiNumber'); }
    if (has('pan')) {
      const raw = input.pan === null || input.pan === '' ? null : typeof input.pan === 'string' ? input.pan.trim().toUpperCase() : 'x';
      if (raw !== null && !PAN.test(raw)) throw new BadRequestException('PAN must look like ABCDE1234F');
      next.panEnc = raw ? encryptHrValue(raw) : null;
      next.panLast4 = raw ? last4(raw) : null;
      changed.push('pan');
    }
    if (has('address')) {
      const text = parseText(input.address, 'Address', 8, 300);
      next.addressEnc = text ? encryptHrValue(text) : null;
      changed.push('address');
    }
    if (has('emergencyName')) {
      const text = parseText(input.emergencyName, 'Emergency contact name', 2, 80);
      next.emergencyNameEnc = text ? encryptHrValue(text) : null;
      changed.push('emergencyName');
    }
    if (has('emergencyPhone')) {
      const digits = parseDigits(withoutCountryCode(input.emergencyPhone), 'Emergency contact number', [10]);
      if (digits && !/^[6-9]/.test(digits)) throw new BadRequestException('Emergency contact number must be a 10 digit mobile number');
      next.emergencyPhoneEnc = digits ? encryptHrValue(digits) : null;
      next.emergencyPhoneLast4 = digits ? last4(digits) : null;
      changed.push('emergencyPhone');
    }

    await this.prisma.staffProfile.upsert({
      where: { staffId },
      create: {
        staffId,
        legalName: next.legalName,
        dateOfBirth: next.dateOfBirth,
        designation: next.designation,
        employmentType: next.employmentType,
        probationEndsOn: next.probationEndsOn,
        confirmedOn: next.confirmedOn,
        noticeDays: next.noticeDays,
        uan: next.uan,
        uanKycDone: next.uanKycDone,
        esiNumber: next.esiNumber,
        esiRegisteredOn: next.esiRegisteredOn,
        dlExpiry: next.dlExpiry,
        panEnc: next.panEnc,
        panLast4: next.panLast4,
        addressEnc: next.addressEnc,
        emergencyNameEnc: next.emergencyNameEnc,
        emergencyPhoneEnc: next.emergencyPhoneEnc,
        emergencyPhoneLast4: next.emergencyPhoneLast4,
        updatedByStaffId: actor.id,
      },
      update: {
        legalName: next.legalName,
        dateOfBirth: next.dateOfBirth,
        designation: next.designation,
        employmentType: next.employmentType,
        probationEndsOn: next.probationEndsOn,
        confirmedOn: next.confirmedOn,
        noticeDays: next.noticeDays,
        uan: next.uan,
        uanKycDone: next.uanKycDone,
        esiNumber: next.esiNumber,
        esiRegisteredOn: next.esiRegisteredOn,
        dlExpiry: next.dlExpiry,
        panEnc: next.panEnc,
        panLast4: next.panLast4,
        addressEnc: next.addressEnc,
        emergencyNameEnc: next.emergencyNameEnc,
        emergencyPhoneEnc: next.emergencyPhoneEnc,
        emergencyPhoneLast4: next.emergencyPhoneLast4,
        updatedByStaffId: actor.id,
      },
    });
    // The row names the person by code and the fields by name: never a value (no personal data in audit rows).
    await this.audit.log({ actorId: actor.id, action: 'hr.profile_changed', entityType: 'StaffProfile', entityCode: staff.code, changedFields: changed });
    return this.person(staffId);
  }

  /** HR saw (or did not need) one paper. Free text is limited to a short note about the job. */
  async setDocument(staffId: string, kind: string, body: Record<string, unknown>, actor: HrActor) {
    const staff = await this.findPerson(staffId);
    const spec = checklistFor(staff.role).find((i) => i.key === kind && i.source === 'document');
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) throw new BadRequestException('Unknown document');
    if (!spec) throw new BadRequestException('That document is not asked of this role');
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['status', 'note', 'expiresOn'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const status = input.status;
    if (typeof status !== 'string' || !(DOCUMENT_STATUSES as readonly string[]).includes(status)) throw new BadRequestException(`Status must be one of ${DOCUMENT_STATUSES.join(', ')}`);
    const note = parseText(input.note ?? null, 'Note', 2, 200);
    if ((status === 'rejected' || status === 'not_needed') && !note) throw new BadRequestException('Write a short reason');
    const expiresOn = parseDay(input.expiresOn ?? null, 'Expiry');
    if (expiresOn && !spec.hasExpiry) throw new BadRequestException('This paper has no expiry date');
    await this.prisma.staffDocument.upsert({
      where: { staffId_kind: { staffId, kind } },
      create: { staffId, kind, status, note, expiresOn, checkedByStaffId: actor.id, checkedAt: new Date() },
      update: { status, note, expiresOn, checkedByStaffId: actor.id, checkedAt: new Date() },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.document_marked', entityType: 'StaffDocument', entityCode: staff.code, changedFields: [kind, status] });
    return this.person(staffId);
  }

  /**
   * Shows one identifying field in full. Every showing is an audit row (who, whose file by code, which field;
   * never the value) and one person may reveal at most REVEAL_LIMIT_PER_HOUR an hour.
   */
  async reveal(staffId: string, field: unknown, actor: HrActor, now: Date) {
    if (typeof field !== 'string' || !(REVEAL_FIELDS as readonly string[]).includes(field)) throw new BadRequestException(`Field must be one of ${REVEAL_FIELDS.join(', ')}`);
    const staff = await this.findPerson(staffId);
    const since = new Date(now.getTime() - 3600_000);
    const used = await this.prisma.auditLog.count({ where: { actorId: actor.id, action: REVEAL_ACTION, createdAt: { gte: since } } });
    if (used >= REVEAL_LIMIT_PER_HOUR) throw new HttpException('Too many details opened this hour. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    const profile = await this.prisma.staffProfile.findUnique({ where: { staffId } });
    const f = field as RevealField;
    let answer: Record<string, string | null>;
    if (f === 'pan') answer = { pan: profile?.panEnc ? decryptHrValue(profile.panEnc) : null };
    else if (f === 'address') answer = { address: profile?.addressEnc ? decryptHrValue(profile.addressEnc) : null };
    else answer = { emergencyName: profile?.emergencyNameEnc ? decryptHrValue(profile.emergencyNameEnc) : null, emergencyPhone: profile?.emergencyPhoneEnc ? decryptHrValue(profile.emergencyPhoneEnc) : null };
    await this.audit.log({ actorId: actor.id, action: REVEAL_ACTION, entityType: 'StaffProfile', entityCode: staff.code, changedFields: [f] });
    return { field: f, ...answer, remainingThisHour: REVEAL_LIMIT_PER_HOUR - used - 1 };
  }

  private async findPerson(staffId: string) {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, code: true, name: true, role: true, status: true, email: true, city: true, isIntern: true, joinedOn: true, reportsToId: true, teamLeadId: true },
    });
    // The CEO's record is not HR's (plan 4.3), and a role without a joining file is not in this list.
    if (!staff || !(CHECKLIST_ROLES as readonly string[]).includes(staff.role)) throw new NotFoundException('Staff member not found');
    return staff;
  }
}
