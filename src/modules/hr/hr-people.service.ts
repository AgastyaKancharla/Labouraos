import { randomUUID } from 'crypto';
import { CALL_TRACKS } from '../hr-hiring/interview-kits';
import { DEFAULT_NOTICE_DAYS, probationEndFor } from './hr-defaults';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  ChecklistItemSpec,
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  DocumentStatus,
  HR_PEOPLE_ROLES,
  checklistFor,
  stateOf,
} from './joining-checklist';
import { decryptHrValue, encryptHrValue, last4 } from './hr-pii';
import {
  EDUCATION_LEVELS,
  EXTRA_PROFILE_KEYS,
  EXTRA_REVEAL_FIELDS,
  GENDERS,
  PreviousJob,
  TAX_REGIMES,
  maskEmail,
  openJson,
  parseEducationYear,
  parseEmail,
  parseFamily,
  parseNominees,
  parsePreviousJobs,
  previousJobsView,
  sealJson,
} from './hr-profile-extra';
import {
  MAX_STAFF_DOCUMENT_BYTES,
  STAFF_DOCUMENT_CONTENT_TYPES,
  STAFF_DOCUMENT_STORAGE,
  StaffDocumentStorage,
  StaffDocumentUpload,
} from './staff-document.storage';

export interface HrActor {
  id: string;
  role: string;
}

/** Most reveals of PAN, address or emergency contact one person may make in an hour (plan 6.3, PR 6). */
export const REVEAL_LIMIT_PER_HOUR = 20;
export const REVEAL_ACTION = 'hr.profile_revealed';
export const REVEAL_FIELDS = ['pan', 'address', 'emergency', ...EXTRA_REVEAL_FIELDS] as const;
export type RevealField = (typeof REVEAL_FIELDS)[number];

const EMPLOYMENT_TYPES = ['full_time', 'intern', 'fixed_term'] as const;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Twelve digits, with or without spaces or dashes between groups of four: the shape of an Aadhaar number. */
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

const SEARCH_LIMIT = 500;

function oneOfText<T extends string>(value: unknown, list: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(list as readonly string[]).includes(value)) throw new BadRequestException(`${label} must be one of ${list.join(', ')}`);
  return value as T;
}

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

/** Why HR or the CEO changed someone's menstrual leave declaration: a category, never free text. */
export const MENSTRUAL_REASON_CATEGORIES = ['asked_by_staff', 'recorded_by_mistake', 'other'] as const;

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
  callTrack: string | null;
  esiNumber: string | null;
  esiRegisteredOn: Date | null;
  dlExpiry: Date | null;
  panEnc: string | null;
  panLast4: string | null;
  addressEnc: string | null;
  emergencyNameEnc: string | null;
  emergencyPhoneEnc: string | null;
  emergencyPhoneLast4: string | null;
  gender: string | null;
  fatherSpouseNameEnc: string | null;
  personalEmailEnc: string | null;
  personalEmailMasked: string | null;
  permanentAddressEnc: string | null;
  permanentSameAsCurrent: boolean | null;
  educationLevel: string | null;
  educationYear: number | null;
  previousJobsEnc: string | null;
  previousUan: string | null;
  pfNomineesEnc: string | null;
  gratuityNomineesEnc: string | null;
  esiFamilyEnc: string | null;
  taxRegime: string | null;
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
  callTrack: null,
  esiNumber: null,
  esiRegisteredOn: null,
  dlExpiry: null,
  panEnc: null,
  panLast4: null,
  addressEnc: null,
  emergencyNameEnc: null,
  emergencyPhoneEnc: null,
  emergencyPhoneLast4: null,
  gender: null,
  fatherSpouseNameEnc: null,
  personalEmailEnc: null,
  personalEmailMasked: null,
  permanentAddressEnc: null,
  permanentSameAsCurrent: null,
  educationLevel: null,
  educationYear: null,
  previousJobsEnc: null,
  previousUan: null,
  pfNomineesEnc: null,
  gratuityNomineesEnc: null,
  esiFamilyEnc: null,
  taxRegime: null,
};

/** What the screens get: values that identify someone are never in it, only whether they are set and the last 4. */
function profileView(row: ProfileRow | null, viewerRole: string) {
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
    callTrack: p.callTrack,
    esiNumber: p.esiNumber,
    esiRegisteredOn: day(p.esiRegisteredOn),
    dlExpiry: day(p.dlExpiry),
    pan: { set: Boolean(p.panEnc), last4: p.panLast4 },
    address: { set: Boolean(p.addressEnc) },
    emergencyContact: { set: Boolean(p.emergencyNameEnc && p.emergencyPhoneEnc), phoneLast4: p.emergencyPhoneLast4 },
    gender: p.gender,
    fatherSpouseName: { set: Boolean(p.fatherSpouseNameEnc) },
    personalEmail: { set: Boolean(p.personalEmailEnc), masked: p.personalEmailMasked },
    permanentAddress: { set: Boolean(p.permanentAddressEnc), sameAsCurrent: p.permanentSameAsCurrent === true },
    educationLevel: p.educationLevel,
    educationYear: p.educationYear,
    // The last monthly pay of an earlier job is in this list for the CEO only.
    previousJobs: previousJobsView(p.previousJobsEnc, viewerRole),
    previousUan: p.previousUan,
    pfNominees: { set: Boolean(p.pfNomineesEnc), count: openJson(p.pfNomineesEnc).length },
    gratuityNominees: { set: Boolean(p.gratuityNomineesEnc), count: openJson(p.gratuityNomineesEnc).length },
    esiFamily: { set: Boolean(p.esiFamilyEnc), count: openJson(p.esiFamilyEnc).length },
    taxRegime: p.taxRegime,
  };
}

export interface DocRow {
  kind: string;
  status: string;
  note: string | null;
  expiresOn: Date | null;
  checkedAt: Date;
  fileName?: string | null;
  fileUploadedAt?: Date | null;
}

/** The first bytes agree with the type the browser said (a renamed .exe is not a PDF). */
export function fileMatchesType(mimetype: string, body: Buffer): boolean {
  const head = body.subarray(0, 16);
  const ascii = (from: number, to: number) => head.subarray(from, to).toString('latin1');
  switch (mimetype) {
    case 'application/pdf':
      return body.subarray(0, 1024).toString('latin1').includes('%PDF-');
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png':
      return head[0] === 0x89 && ascii(1, 4) === 'PNG';
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'image/heic':
      return ascii(4, 8) === 'ftyp';
    default:
      return false;
  }
}

export function checklistView(role: string, docs: DocRow[], profile: ProfileRow | null) {
  const byKind = new Map(docs.map((d) => [d.kind, d]));
  const items = checklistFor(role).map((spec: ChecklistItemSpec) => {
    if (spec.source === 'profile') {
      const done = spec.key === 'date_of_birth' ? Boolean(profile?.dateOfBirth) : Boolean(profile?.emergencyNameEnc && profile?.emergencyPhoneEnc);
      return { key: spec.key, label: spec.label, group: spec.group, source: spec.source, required: spec.required, hasExpiry: false, hint: null as string | null, state: done ? 'done' : 'missing', status: null as string | null, note: null as string | null, expiresOn: null as string | null, checkedAt: null as string | null, hasFile: false, fileName: null as string | null, fileUploadedAt: null as string | null };
    }
    const doc = byKind.get(spec.key);
    return {
      key: spec.key,
      label: spec.label,
      group: spec.group,
      source: spec.source,
      required: spec.required,
      hasExpiry: spec.hasExpiry,
      hint: spec.hint,
      state: stateOf(doc?.status as DocumentStatus | undefined),
      status: doc?.status ?? null,
      note: doc?.note ?? null,
      expiresOn: day(doc?.expiresOn ?? null),
      checkedAt: doc?.checkedAt.toISOString() ?? null,
      hasFile: Boolean(doc?.fileUploadedAt),
      fileName: doc?.fileName ?? null,
      fileUploadedAt: doc?.fileUploadedAt?.toISOString() ?? null,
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
 * has an hourly limit. Aadhaar numbers and copies are refused, and no health, religion, caste or marital status has a field (family details are only the PF, gratuity and ESI nominees the forms need, owner decision 15 Dec 2026).
 */
@Injectable()
export class HrPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STAFF_DOCUMENT_STORAGE) private readonly files: StaffDocumentStorage,
  ) {}

  async list(filter: { q?: string; role?: string; status?: string }) {
    const role = filter.role && (HR_PEOPLE_ROLES as readonly string[]).includes(filter.role) ? filter.role : undefined;
    if (filter.role && !role) throw new BadRequestException('Unknown role');
    const status = filter.status && ['active', 'pending_invite', 'deactivated'].includes(filter.status) ? filter.status : undefined;
    if (filter.status && !status) throw new BadRequestException('Unknown status');
    const q = filter.q?.trim().slice(0, 60);
    const staff = await this.prisma.staff.findMany({
      where: {
        role: role ?? { in: [...HR_PEOPLE_ROLES] },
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
  async person(staffId: string, viewerRole = 'hr') {
    const staff = await this.findPerson(staffId);
    const [profile, docs] = await Promise.all([
      this.prisma.staffProfile.findUnique({ where: { staffId } }),
      this.prisma.staffDocument.findMany({ where: { staffId }, select: { kind: true, status: true, note: true, expiresOn: true, checkedAt: true, fileName: true, fileUploadedAt: true } }),
    ]);
    const [reportsTo, teamLead, joinerRow] = await Promise.all([
      staff.reportsToId ? this.prisma.staff.findUnique({ where: { id: staff.reportsToId }, select: { name: true } }) : null,
      staff.teamLeadId ? this.prisma.staff.findUnique({ where: { id: staff.teamLeadId }, select: { name: true } }) : null,
      // The joiner request that made this person's record (for "New temporary password" on the journey's last step). No pay, no names.
      this.prisma.hrJoinerRequest.findFirst({ where: { staffId, status: 'login_created' }, orderBy: { createdAt: 'desc' }, select: { id: true } }),
    ]);
    return {
      // Id of the joiner request and whether the person is still waiting for the first sign-in; null when nobody joined through New joiners.
      joiner: joinerRow ? { id: joinerRow.id, waitingForFirstSignIn: staff.status === 'pending_invite' } : null,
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
      profile: profileView(profile, viewerRole),
      // Whether she declared menstrual leave (HR and the CEO only see this screen). Never when, by whom or why.
      menstrualLeave: { declared: Boolean(profile?.menstrualLeaveDeclaredAt), declaredAt: profile?.menstrualLeaveDeclaredAt?.toISOString() ?? null },
      // What the buttons "1 month from joining" and "30 days" fill in (owner decision 11 Dec 2026).
      defaults: { probationEndsOn: staff.joinedOn ? day(probationEndFor(staff.joinedOn)) : null, noticeDays: DEFAULT_NOTICE_DAYS },
      joiningFile: checklistView(staff.role, docs, profile),
    };
  }

  /**
   * HR or the CEO records, or clears, a person's menstrual leave declaration (owner decision, 11 Dec 2026): on her
   * request, or to put right a mistake. She ticks it herself by default (POST /attendance/leave/menstrual/declare).
   * The audit row names the person by code and the fields by name, and the reason as a category: never a note.
   */
  async setMenstrualLeave(staffId: string, body: Record<string, unknown>, actor: HrActor, now: Date) {
    const staff = await this.findPerson(staffId);
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['declared', 'reasonCategory'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    if (typeof input.declared !== 'boolean') throw new BadRequestException('declared is true or false');
    const category = input.reasonCategory;
    if (typeof category !== 'string' || !(MENSTRUAL_REASON_CATEGORIES as readonly string[]).includes(category)) {
      throw new BadRequestException(`Pick a reason: ${MENSTRUAL_REASON_CATEGORIES.join(', ')}`);
    }
    const existing = await this.prisma.staffProfile.findUnique({ where: { staffId }, select: { menstrualLeaveDeclaredAt: true } });
    if (Boolean(existing?.menstrualLeaveDeclaredAt) !== input.declared) {
      if (input.declared) {
        await this.prisma.staffProfile.upsert({
          where: { staffId },
          create: { staffId, menstrualLeaveDeclaredAt: now, menstrualLeaveDeclaredBy: actor.id, updatedByStaffId: actor.id },
          update: { menstrualLeaveDeclaredAt: now, menstrualLeaveDeclaredBy: actor.id, updatedByStaffId: actor.id },
        });
      } else {
        await this.prisma.staffProfile.update({
          where: { staffId },
          data: { menstrualLeaveDeclaredAt: null, menstrualLeaveDeclaredBy: null, updatedByStaffId: actor.id },
        });
      }
      await this.audit.log({
        actorId: actor.id,
        action: 'hr.menstrual_leave_changed',
        entityType: 'StaffProfile',
        entityCode: staff.code,
        changedFields: ['menstrualLeaveDeclaredAt', 'menstrualLeaveDeclaredBy'],
        reason: category,
      });
    }
    return this.person(staffId, actor.role);
  }

  async updateProfile(staffId: string, body: Record<string, unknown>, actor: HrActor, now: Date) {
    const staff = await this.findPerson(staffId);
    const input = body ?? {};
    const allowed = new Set(['legalName', 'dateOfBirth', 'designation', 'employmentType', 'probationEndsOn', 'confirmedOn', 'noticeDays', 'uan', 'uanKycDone', 'callTrack', 'esiNumber', 'esiRegisteredOn', 'dlExpiry', 'pan', 'address', 'emergencyName', 'emergencyPhone', ...EXTRA_PROFILE_KEYS]);
    const unknown = Object.keys(input).filter((k) => !allowed.has(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    if (!Object.keys(input).length) throw new BadRequestException('Send at least one field');

    const existing = await this.prisma.staffProfile.findUnique({ where: { staffId } });
    const next: ProfileRow = { ...EMPTY_PROFILE, ...(existing ?? {}) };
    const changed: string[] = [];
    const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);

    if (has('legalName')) { next.legalName = parseText(input.legalName, 'Full name (as on Aadhaar / PAN)', 2, 120); changed.push('legalName'); }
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
    if (has('callTrack')) {
      const v = input.callTrack;
      if (v !== null && v !== '' && !(typeof v === 'string' && (CALL_TRACKS as readonly string[]).includes(v))) throw new BadRequestException(`Call track must be one of ${CALL_TRACKS.join(', ')}`);
      if (v && staff.role !== 'call_agent') throw new BadRequestException('A call track is only for call agents');
      next.callTrack = v ? (v as string) : null;
      changed.push('callTrack');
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

    this.applyExtraFields(input, has, next, changed, existing, actor, now);

    await this.prisma.staffProfile.upsert({
      where: { staffId },
      create: {
        staffId,
        gender: next.gender,
        fatherSpouseNameEnc: next.fatherSpouseNameEnc,
        personalEmailEnc: next.personalEmailEnc,
        personalEmailMasked: next.personalEmailMasked,
        permanentAddressEnc: next.permanentAddressEnc,
        permanentSameAsCurrent: next.permanentSameAsCurrent,
        educationLevel: next.educationLevel,
        educationYear: next.educationYear,
        previousJobsEnc: next.previousJobsEnc,
        previousUan: next.previousUan,
        pfNomineesEnc: next.pfNomineesEnc,
        gratuityNomineesEnc: next.gratuityNomineesEnc,
        esiFamilyEnc: next.esiFamilyEnc,
        taxRegime: next.taxRegime,
        legalName: next.legalName,
        dateOfBirth: next.dateOfBirth,
        designation: next.designation,
        employmentType: next.employmentType,
        probationEndsOn: next.probationEndsOn,
        confirmedOn: next.confirmedOn,
        noticeDays: next.noticeDays,
        uan: next.uan,
        uanKycDone: next.uanKycDone,
        callTrack: next.callTrack,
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
        gender: next.gender,
        fatherSpouseNameEnc: next.fatherSpouseNameEnc,
        personalEmailEnc: next.personalEmailEnc,
        personalEmailMasked: next.personalEmailMasked,
        permanentAddressEnc: next.permanentAddressEnc,
        permanentSameAsCurrent: next.permanentSameAsCurrent,
        educationLevel: next.educationLevel,
        educationYear: next.educationYear,
        previousJobsEnc: next.previousJobsEnc,
        previousUan: next.previousUan,
        pfNomineesEnc: next.pfNomineesEnc,
        gratuityNomineesEnc: next.gratuityNomineesEnc,
        esiFamilyEnc: next.esiFamilyEnc,
        taxRegime: next.taxRegime,
        legalName: next.legalName,
        dateOfBirth: next.dateOfBirth,
        designation: next.designation,
        employmentType: next.employmentType,
        probationEndsOn: next.probationEndsOn,
        confirmedOn: next.confirmedOn,
        noticeDays: next.noticeDays,
        uan: next.uan,
        uanKycDone: next.uanKycDone,
        callTrack: next.callTrack,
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
    return this.person(staffId, actor.role);
  }

  /** The pre-joining details (plan A2): checked, then encrypted where they identify someone. Writes into `next`; `changed` names fields only. */
  private applyExtraFields(input: Record<string, unknown>, has: (k: string) => boolean, next: ProfileRow, changed: string[], existing: ProfileRow | null, actor: HrActor, now: Date) {
    const clear = (v: unknown) => v === null || v === '';
    if (has('gender')) {
      next.gender = clear(input.gender) ? null : oneOfText(input.gender, GENDERS, 'Gender');
      changed.push('gender');
    }
    if (has('fatherSpouseName')) {
      const t = parseText(input.fatherSpouseName, "Father's or spouse's name", 2, 80);
      next.fatherSpouseNameEnc = t ? encryptHrValue(t) : null;
      changed.push('fatherSpouseName');
    }
    if (has('personalEmail')) {
      if (clear(input.personalEmail)) {
        next.personalEmailEnc = null;
        next.personalEmailMasked = null;
      } else {
        const email = parseEmail(input.personalEmail);
        next.personalEmailEnc = encryptHrValue(email);
        next.personalEmailMasked = maskEmail(email);
      }
      changed.push('personalEmail');
    }
    if (has('permanentAddress')) {
      const t = parseText(input.permanentAddress, 'Permanent address', 8, 300);
      next.permanentAddressEnc = t ? encryptHrValue(t) : null;
      if (t) next.permanentSameAsCurrent = false;
      changed.push('permanentAddress');
    }
    if (has('permanentSameAsCurrent')) {
      if (typeof input.permanentSameAsCurrent !== 'boolean') throw new BadRequestException('Same as current must be true or false');
      next.permanentSameAsCurrent = input.permanentSameAsCurrent;
      // Ticked: the permanent address becomes a copy of the current one, as it is now.
      if (input.permanentSameAsCurrent) {
        if (!next.addressEnc) throw new BadRequestException('Save the current address first');
        next.permanentAddressEnc = next.addressEnc;
      }
      changed.push('permanentSameAsCurrent');
    }
    if (has('educationLevel')) {
      next.educationLevel = clear(input.educationLevel) ? null : oneOfText(input.educationLevel, EDUCATION_LEVELS, 'Highest education');
      changed.push('educationLevel');
    }
    if (has('educationYear')) {
      next.educationYear = clear(input.educationYear) ? null : parseEducationYear(input.educationYear, now);
      changed.push('educationYear');
    }
    if (has('previousJobs')) {
      const jobs = parsePreviousJobs(input.previousJobs, now, actor.role === 'ceo', openJson<PreviousJob>(existing?.previousJobsEnc));
      next.previousJobsEnc = sealJson(jobs);
      changed.push('previousJobs');
    }
    if (has('previousUan')) {
      const uan = parseDigits(input.previousUan, 'Previous UAN', [12]);
      if (uan && !uan.startsWith('1')) throw new BadRequestException('That does not look like a UAN (the PF number). Never type an Aadhaar number here');
      next.previousUan = uan;
      changed.push('previousUan');
    }
    if (has('pfNominees')) {
      next.pfNomineesEnc = sealJson(parseNominees(input.pfNominees, 'PF nominee', now));
      changed.push('pfNominees');
    }
    if (has('gratuityNominees')) {
      next.gratuityNomineesEnc = sealJson(parseNominees(input.gratuityNominees, 'Gratuity nominee', now));
      changed.push('gratuityNominees');
    }
    if (has('esiFamily')) {
      next.esiFamilyEnc = sealJson(parseFamily(input.esiFamily, 'ESI family member', now));
      changed.push('esiFamily');
    }
    if (has('taxRegime')) {
      next.taxRegime = clear(input.taxRegime) ? null : oneOfText(input.taxRegime, TAX_REGIMES, 'Tax regime');
      changed.push('taxRegime');
    }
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
    return this.person(staffId, actor.role);
  }

  /** The kind must be a paper this person's role is asked for. */
  private async documentSpec(staffId: string, kind: string) {
    const staff = await this.findPerson(staffId);
    const spec = checklistFor(staff.role).find((i) => i.key === kind && i.source === 'document');
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) throw new BadRequestException('Unknown document');
    if (!spec) throw new BadRequestException('That document is not asked of this role');
    return { staff, spec };
  }

  /**
   * HR keeps the scan or photo of one paper (10 Dec 2026). PDF or a photo, 10 MB at most, and the first bytes must match the type
   * it says. A new file replaces the old one and sends the paper back to "Received" (it has to be checked again). The file is never
   * public: it is stored under staff-docs/<staffId>/ and read only through `viewFile`, which writes an audit row.
   */
  async uploadFile(staffId: string, kind: string, file: StaffDocumentUpload | undefined, actor: HrActor) {
    const { staff } = await this.documentSpec(staffId, kind);
    if (!file || !file.buffer?.length) throw new BadRequestException('Choose the file to keep');
    const ext = STAFF_DOCUMENT_CONTENT_TYPES[file.mimetype];
    if (!ext) throw new BadRequestException('The file must be a photo (JPG, PNG, WEBP, HEIC) or a PDF');
    if ((file.size ?? file.buffer.length) > MAX_STAFF_DOCUMENT_BYTES) throw new BadRequestException('The file must be 10 MB or smaller');
    if (!fileMatchesType(file.mimetype, file.buffer)) throw new BadRequestException('The file does not look like a real ' + ext.toUpperCase() + ' file');
    const path = `staff-docs/${staffId}/${kind}/${randomUUID()}.${ext}`;
    const fileName = (file.originalname ?? '').replace(/[^\w.\- ]+/g, '').slice(0, 120) || `${kind}.${ext}`;
    const existing = await this.prisma.staffDocument.findUnique({ where: { staffId_kind: { staffId, kind } }, select: { filePath: true } });
    await this.files.put(path, file.buffer, file.mimetype);
    const now = new Date();
    await this.prisma.staffDocument.upsert({
      where: { staffId_kind: { staffId, kind } },
      create: { staffId, kind, status: 'received', checkedByStaffId: actor.id, checkedAt: now, filePath: path, fileName, fileContentType: file.mimetype, fileSizeBytes: file.buffer.length, fileUploadedAt: now, fileUploadedByStaffId: actor.id },
      update: { status: 'received', checkedByStaffId: actor.id, checkedAt: now, filePath: path, fileName, fileContentType: file.mimetype, fileSizeBytes: file.buffer.length, fileUploadedAt: now, fileUploadedByStaffId: actor.id },
    });
    // The replaced file goes only after the new one is safely recorded.
    if (existing?.filePath && existing.filePath !== path) await this.files.delete(existing.filePath).catch(() => undefined);
    await this.audit.log({ actorId: actor.id, action: 'hr.document_file_uploaded', entityType: 'StaffDocument', entityCode: staff.code, after: { kind, contentType: file.mimetype }, changedFields: [kind] });
    return this.person(staffId, actor.role);
  }

  /** The file itself, for HR or the CEO. Every opening is an audit row (who, whose file by code, which paper; never the contents). */
  async viewFile(staffId: string, kind: string, actor: HrActor) {
    const { staff } = await this.documentSpec(staffId, kind);
    const doc = await this.prisma.staffDocument.findUnique({ where: { staffId_kind: { staffId, kind } } });
    if (!doc?.filePath) throw new NotFoundException('No file is kept for this paper');
    const body = await this.files.get(doc.filePath);
    if (!body) throw new NotFoundException('The file could not be found');
    await this.audit.log({ actorId: actor.id, action: 'hr.document_file_viewed', entityType: 'StaffDocument', entityCode: staff.code, after: { kind }, changedFields: [kind] });
    return { body, contentType: doc.fileContentType ?? 'application/octet-stream', fileName: doc.fileName ?? `${kind}` };
  }

  /** HR removes a wrong or unwanted file. The paper goes back to missing unless it was marked "not needed". */
  async removeFile(staffId: string, kind: string, actor: HrActor) {
    const { staff } = await this.documentSpec(staffId, kind);
    const doc = await this.prisma.staffDocument.findUnique({ where: { staffId_kind: { staffId, kind } } });
    if (!doc?.filePath) throw new NotFoundException('No file is kept for this paper');
    await this.files.delete(doc.filePath);
    await this.prisma.staffDocument.update({
      where: { staffId_kind: { staffId, kind } },
      data: { filePath: null, fileName: null, fileContentType: null, fileSizeBytes: null, fileUploadedAt: null, fileUploadedByStaffId: null, status: doc.status === 'not_needed' ? 'not_needed' : 'rejected', note: doc.status === 'not_needed' ? doc.note : 'File removed', checkedByStaffId: actor.id, checkedAt: new Date() },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.document_file_removed', entityType: 'StaffDocument', entityCode: staff.code, after: { kind }, changedFields: [kind] });
    return this.person(staffId, actor.role);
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
    else if (f === 'fatherSpouse') answer = { fatherSpouseName: profile?.fatherSpouseNameEnc ? decryptHrValue(profile.fatherSpouseNameEnc) : null };
    else if (f === 'personalEmail') answer = { personalEmail: profile?.personalEmailEnc ? decryptHrValue(profile.personalEmailEnc) : null };
    else if (f === 'permanentAddress') answer = { permanentAddress: profile?.permanentAddressEnc ? decryptHrValue(profile.permanentAddressEnc) : null };
    else if (f === 'pfNominees') return this.revealList(staff.code, f, profile?.pfNomineesEnc, actor, used);
    else if (f === 'gratuityNominees') return this.revealList(staff.code, f, profile?.gratuityNomineesEnc, actor, used);
    else if (f === 'esiFamily') return this.revealList(staff.code, f, profile?.esiFamilyEnc, actor, used);
    else answer = { emergencyName: profile?.emergencyNameEnc ? decryptHrValue(profile.emergencyNameEnc) : null, emergencyPhone: profile?.emergencyPhoneEnc ? decryptHrValue(profile.emergencyPhoneEnc) : null };
    await this.audit.log({ actorId: actor.id, action: REVEAL_ACTION, entityType: 'StaffProfile', entityCode: staff.code, changedFields: [f] });
    return { field: f, ...answer, remainingThisHour: REVEAL_LIMIT_PER_HOUR - used - 1 };
  }

  /** The same showing as above for a list (nominees, ESI family): one audit row, the limit already checked by the caller. */
  private async revealList(code: string, field: RevealField, stored: string | null | undefined, actor: HrActor, used: number) {
    await this.audit.log({ actorId: actor.id, action: REVEAL_ACTION, entityType: 'StaffProfile', entityCode: code, changedFields: [field] });
    return { field, rows: openJson<Record<string, unknown>>(stored), remainingThisHour: REVEAL_LIMIT_PER_HOUR - used - 1 };
  }

  private async findPerson(staffId: string) {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, code: true, name: true, role: true, status: true, email: true, city: true, isIntern: true, joinedOn: true, reportsToId: true, teamLeadId: true },
    });
    // The CEO's record is not HR's (plan 4.3). Every other staff role is HR's to see (BUG-HR-04), whether or
    // not the plan gives that role a joining-file column (checklistFor returns no items for one that does not).
    if (!staff || !(HR_PEOPLE_ROLES as readonly string[]).includes(staff.role)) throw new NotFoundException('Staff member not found');
    return staff;
  }
}
