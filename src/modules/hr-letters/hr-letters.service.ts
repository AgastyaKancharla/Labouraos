import { designationForRole } from '../hr/role-label';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_NOTICE_DAYS } from '../hr/hr-defaults';
import { earningsSplit } from '../finance/payroll-rules';
import { decryptHrValue } from '../hr/hr-pii';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HrClock } from './hr-clock';
import { HrActor, findHrPerson } from './hr-person';
import { HrPoliciesService } from './hr-policies.service';
import { renderLetterPdf } from './letter-pdf';
import { STAFF_LETTER_STORAGE, StaffLetterStorage } from './letter.storage';
import {
  AMOUNT_IN_TEXT,
  PAY_PHASES,
  PlaceholderSpec,
  isMoneyPlaceholder,
  istLongDate,
  longDate,
  namesNeeded,
  parseTypedValue,
  renderBody,
  rupeesText,
  scanBody,
  specOf,
} from './placeholders';

export const TEMPLATE_KINDS = ['offer', 'appointment', 'acceptance', 'relieving', 'certificate', 'termination', 'confirmation', 'extension', 'show_cause', 'transfer', 'warning', 'acknowledgement'] as const;
/**
 * The two letters HR may make although they carry pay (owner decision 15 Dec 2026), only for a person who has a joiner
 * request. The amounts come from that request, never from HR.
 */
export const JOINER_LETTER_KEYS: readonly string[] = ['offer_letter', 'appointment_letter'];
const KEY = /^[a-z][a-z0-9_]{2,59}$/;
const PREFIX = /^[A-Z]{2,6}$/;
const MAX_PAY_PAISE = 1_000_000_00; // Rs 10 lakh a month, a typing-slip ceiling

interface PayInput {
  probation: Record<string, number>;
  confirmed: Record<string, number>;
  /** Field agents' flat monthly petrol allowance, when typed with the pay. */
  petrolPaise?: number;
}

export interface MissingValue {
  key: string;
  label: string;
  hint: string | null;
}

interface Prepared {
  template: { key: string; version: number; title: string; kind: string; refPrefix: string; needsMoney: boolean; body: string };
  staff: Awaited<ReturnType<typeof findHrPerson>>;
  flags: Record<string, boolean>;
  /** Everything the letter needs, read once: the typed values, the pay and what the records hold (ref_no is added at the end). */
  values: Record<string, string | undefined>;
}

interface Built {
  template: Prepared['template'];
  staff: Prepared['staff'];
  text: string;
  missing: MissingValue[];
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const istYear = (at: Date): number => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(at));

/**
 * The letters engine (HR wave 3, plan PR 11). Templates are data with versions (draft or approved); a letter is
 * made only from an approved version, filled in on the server from the staff records, numbered from a counter
 * that cannot repeat, hashed (SHA-256 of the exact text) and kept as a private PDF. HR never sees money: letters
 * that carry pay (`needsMoney`) are made by the CEO only, and for HR they are a row with no text and no file.
 */
@Injectable()
export class HrLettersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly policies: HrPoliciesService,
    private readonly clock: HrClock,
    @Inject(STAFF_LETTER_STORAGE) private readonly files: StaffLetterStorage,
  ) {}

  // ---- Templates -------------------------------------------------------------------------------------------

  async listTemplates() {
    const rows = await this.prisma.hrLetterTemplate.findMany({ orderBy: [{ key: 'asc' }, { version: 'desc' }] });
    const approvers = await this.prisma.staff.findMany({ where: { id: { in: rows.flatMap((r) => (r.approvedByStaffId ? [r.approvedByStaffId] : [])) } }, select: { id: true, name: true } });
    const nameOf = new Map(approvers.map((s) => [s.id, s.name]));
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
    return {
      templates: [...byKey.entries()].map(([key, versions]) => {
        const approved = versions.find((v) => v.status === 'approved');
        return {
          key,
          title: versions[0].title,
          kind: versions[0].kind,
          refPrefix: versions[0].refPrefix,
          needsMoney: versions[0].needsMoney,
          /** The version a letter would be made from: null while every version is a draft. */
          issuableVersion: approved?.version ?? null,
          versions: versions.map((v) => ({
            version: v.version,
            title: v.title,
            status: v.status,
            body: v.body,
            reviewNotes: v.reviewNotes,
            approvedAt: iso(v.approvedAt),
            approvedByName: v.approvedByStaffId ? (nameOf.get(v.approvedByStaffId) ?? null) : null,
            createdAt: v.createdAt.toISOString(),
          })),
        };
      }),
    };
  }

  /** What the issuing screen needs to ask for: the typed placeholders. */
  placeholderCatalogue() {
    return (
      [
        'last_working_day', 'resignation_date', 'offer_valid_until', 'settlement_date', 'payment_due_date', 'review_date', 'findings_shared_date', 'plan_start_date', 'plan_end_date',
        'show_cause_date', 'reply_date', 'hearing_date', 'effective_date', 'notice_days_not_served', 'appeal_days', 'review_areas', 'charge', 'appeal_to', 'notice_outcome',
        'statement_issued', 'shortened_notice', 'notice_not_served', 'conduct_satisfactory', 'replied', 'attended_hearing', 'pay_in_lieu', 'notice_days', 'offer_date', 'nature_of_work', 'place_of_work', 'probation_start_date',
      ] as const
    ).map((key) => {
      const spec = specOf(key) as PlaceholderSpec;
      return { key, label: spec.label, kind: spec.kind, options: spec.options ? Object.keys(spec.options) : null };
    });
  }

  /** CEO or HR drafts new wording. It is always a NEW draft version; an existing version is never edited. */
  async createVersion(key: string, body: Record<string, unknown>, actor: HrActor) {
    if (!KEY.test(key)) throw new BadRequestException('Template key must be lower case letters, digits and underscores');
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['title', 'body', 'reviewNotes', 'kind', 'refPrefix', 'needsMoney'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const latest = await this.prisma.hrLetterTemplate.findFirst({ where: { key }, orderBy: { version: 'desc' } });
    const title = typeof input.title === 'string' ? input.title.trim() : latest?.title;
    if (!title || title.length < 3 || title.length > 120) throw new BadRequestException('Title must be 3 to 120 characters');
    const text = typeof input.body === 'string' ? input.body.replace(/\r\n/g, '\n').trim() : undefined;
    if (!text || text.length < 20 || text.length > 40_000) throw new BadRequestException('The letter text must be 20 to 40000 characters');
    const reviewNotes = input.reviewNotes === undefined ? (latest?.reviewNotes ?? null) : input.reviewNotes === null || input.reviewNotes === '' ? null : typeof input.reviewNotes === 'string' && input.reviewNotes.length <= 4000 ? input.reviewNotes : undefined;
    if (reviewNotes === undefined) throw new BadRequestException('Review notes must be text of 4000 characters or fewer');
    let kind: string;
    let refPrefix: string;
    let needsMoney: boolean;
    if (latest) {
      if (input.kind !== undefined && input.kind !== latest.kind) throw new BadRequestException('The kind of a letter cannot change');
      if (input.refPrefix !== undefined && input.refPrefix !== latest.refPrefix) throw new BadRequestException('The letter number prefix cannot change');
      if (input.needsMoney !== undefined && input.needsMoney !== latest.needsMoney) throw new BadRequestException('Whether a letter carries pay cannot change');
      ({ kind, refPrefix, needsMoney } = latest);
    } else {
      if (typeof input.kind !== 'string' || !(TEMPLATE_KINDS as readonly string[]).includes(input.kind)) throw new BadRequestException(`Kind must be one of ${TEMPLATE_KINDS.join(', ')}`);
      if (typeof input.refPrefix !== 'string' || !PREFIX.test(input.refPrefix)) throw new BadRequestException('Letter number prefix must be 2 to 6 capital letters');
      if (typeof input.needsMoney !== 'boolean') throw new BadRequestException('Say whether the letter carries pay (true or false)');
      kind = input.kind;
      refPrefix = input.refPrefix;
      needsMoney = input.needsMoney;
    }
    // A letter that carries pay can only be written by the CEO; HR can draft the rest.
    if (needsMoney && actor.role !== 'ceo') throw new ForbiddenException('Only the CEO writes a letter that carries pay');
    const problems = this.bodyProblems(text, needsMoney);
    if (problems.length) throw new BadRequestException(`The letter text has problems: ${problems.join('; ')}`);
    const version = (latest?.version ?? 0) + 1;
    try {
      await this.prisma.hrLetterTemplate.create({ data: { key, version, title, kind, refPrefix, needsMoney, body: text, reviewNotes, status: 'draft', createdByStaffId: actor.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Someone else just saved a new version. Reload and try again');
      throw error;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.letter_template_drafted', entityType: 'HrLetterTemplate', entityCode: key, changedFields: ['title', 'body', 'reviewNotes'] });
    return this.listTemplates();
  }

  /** CEO only: marks one version approved (after the lawyer has signed off). */
  async approveTemplate(key: string, version: unknown, actor: HrActor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO can approve a letter template');
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new BadRequestException('Send the version number to approve');
    const row = await this.prisma.hrLetterTemplate.findUnique({ where: { key_version: { key, version } } });
    if (!row) throw new NotFoundException('Template version not found');
    if (row.status !== 'approved') {
      // Checked again at approval, so a version saved by an older build can never become usable with a bad placeholder.
      const problems = this.bodyProblems(row.body, row.needsMoney);
      if (problems.length) throw new BadRequestException(`The letter text has problems: ${problems.join('; ')}`);
      const done = await this.prisma.hrLetterTemplate.updateMany({ where: { key, version, status: 'draft' }, data: { status: 'approved', approvedByStaffId: actor.id, approvedAt: this.clock.now() } });
      if (done.count > 0) await this.audit.log({ actorId: actor.id, action: 'hr.letter_template_approved', entityType: 'HrLetterTemplate', entityCode: key, changedFields: [`version ${version}`, 'status'] });
    }
    return this.listTemplates();
  }

  private bodyProblems(body: string, needsMoney: boolean): string[] {
    const scanned = scanBody(body);
    const problems = [...scanned.problems];
    if (!needsMoney) {
      for (const name of scanned.names) if (isMoneyPlaceholder(name)) problems.push(`"${name}" is pay: only a letter that carries pay can use it`);
      if (AMOUNT_IN_TEXT.test(body)) problems.push('A letter that does not carry pay cannot have an amount of money in its text');
    }
    return problems;
  }

  // ---- Making a letter ---------------------------------------------------------------------------------------

  private parsePay(pay: unknown): PayInput {
    if (!pay || typeof pay !== 'object' || Array.isArray(pay)) throw new BadRequestException('Send the pay for probation and for confirmed staff');
    const input = pay as Record<string, unknown>;
    const unknown = Object.keys(input).filter((k) => !(PAY_PHASES as readonly string[]).includes(k) && k !== 'petrolPaise');
    if (unknown.length) throw new BadRequestException(`Cannot set pay for: ${unknown.join(', ')}`);
    const out: PayInput = { probation: {}, confirmed: {} };
    if (input.petrolPaise !== undefined && input.petrolPaise !== null) {
      const v = input.petrolPaise;
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > MAX_PAY_PAISE) throw new BadRequestException('Petrol allowance must be a whole number of paise (an integer, never a decimal)');
      if (v > 0) out.petrolPaise = v;
    }
    for (const phase of PAY_PHASES) {
      const row = input[phase];
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new BadRequestException(`Send the ${phase} pay`);
      const r = row as Record<string, unknown>;
      const extra = Object.keys(r).filter((k) => !['basicPaise', 'hraPaise', 'otherPaise'].includes(k));
      if (extra.length) throw new BadRequestException(`Cannot set: ${extra.join(', ')}`);
      for (const part of ['basicPaise', 'hraPaise', 'otherPaise'] as const) {
        const v = r[part] ?? (part === 'basicPaise' ? undefined : 0);
        if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > MAX_PAY_PAISE) throw new BadRequestException(`${phase} ${part.replace('Paise', '')} pay must be a whole number of paise (an integer, never a decimal)`);
        out[phase][part] = v;
      }
      if (out[phase].basicPaise <= 0) throw new BadRequestException(`${phase} basic pay must be more than zero`);
    }
    return out;
  }

  /** The joiner request that made this person's employee record (the newest), or null. */
  private joinerRequestOf(staffId: string) {
    return this.prisma.hrJoinerRequest.findFirst({ where: { staffId }, orderBy: { createdAt: 'desc' }, select: { probationPaise: true, confirmedPaise: true } });
  }

  /**
   * The pay HR's offer or appointment letter carries, from the joiner request. Where a letter shows the pay in parts, it uses
   * the same split as the payslip (`earningsSplit`: basic 50%, house rent allowance 20%, the rest "other"), so the letter and
   * the payslip never disagree (owner, 15 Dec 2026). The lawyer-approved letters (version 2) show only the gross amounts.
   */
  private async joinerPay(staffId: string): Promise<PayInput> {
    const request = await this.joinerRequestOf(staffId);
    if (!request) throw new ConflictException('HR makes the offer and appointment letters only for a person who has a joiner request');
    if (request.probationPaise === null || request.confirmedPaise === null) throw new ConflictException('Pay not set on the joiner yet');
    const phase = (gross: number) => {
      const { basicPaise, hraPaise, specialPaise } = earningsSplit(gross);
      return { basicPaise, hraPaise, otherPaise: specialPaise };
    };
    return { probation: phase(request.probationPaise), confirmed: phase(request.confirmedPaise) };
  }

  private payValues(pay: PayInput): Record<string, string> {
    const values: Record<string, string> = {};
    const text = (paise: number, optional: boolean) => (optional && paise === 0 ? '-' : rupeesText(paise));
    for (const phase of PAY_PHASES) {
      const { basicPaise, hraPaise, otherPaise } = pay[phase];
      values[`pay_${phase}_basic`] = text(basicPaise, false);
      values[`pay_${phase}_hra`] = text(hraPaise, true);
      values[`pay_${phase}_other`] = text(otherPaise, true);
      values[`pay_${phase}_gross`] = text(basicPaise + hraPaise + otherPaise, false);
    }
    if (pay.petrolPaise) values.pay_petrol = rupeesText(pay.petrolPaise);
    return values;
  }

  /** Chooses the version to use: the latest approved one, or the exact one asked for (which must be approved). */
  private async usableTemplate(key: unknown, version: unknown) {
    if (typeof key !== 'string' || !KEY.test(key)) throw new BadRequestException('Choose a letter template');
    if (version !== undefined && (typeof version !== 'number' || !Number.isInteger(version) || version < 1)) throw new BadRequestException('Version must be a whole number');
    const rows = await this.prisma.hrLetterTemplate.findMany({ where: { key }, orderBy: { version: 'desc' } });
    if (!rows.length) throw new NotFoundException('Letter template not found');
    const chosen = version === undefined ? rows.find((r) => r.status === 'approved') : rows.find((r) => r.version === version);
    if (version !== undefined && !chosen) throw new NotFoundException('Template version not found');
    if (!chosen || chosen.status !== 'approved') throw new ConflictException('This letter has not been approved yet. A draft cannot be used: the CEO approves it after the lawyer has checked the wording');
    return chosen;
  }

  /** Reads everything from the database and checks every input. After this, making the text needs no database. */
  private async prepare(staffId: string, body: Record<string, unknown>, actor: HrActor, now: Date): Promise<Prepared> {
    const input = body ?? {};
    const unknownKeys = Object.keys(input).filter((k) => !['templateKey', 'templateVersion', 'inputs', 'pay'].includes(k));
    if (unknownKeys.length) throw new BadRequestException(`Cannot set: ${unknownKeys.join(', ')}`);
    const template = await this.usableTemplate(input.templateKey, input.templateVersion);
    const joinerLetter = template.needsMoney && actor.role === 'hr' && JOINER_LETTER_KEYS.includes(template.key);
    if (template.needsMoney && actor.role !== 'ceo' && !joinerLetter) throw new ForbiddenException('Only the CEO can make a letter that carries pay');
    if (!template.needsMoney && input.pay !== undefined) throw new BadRequestException('This letter does not carry pay');
    if (joinerLetter && input.pay !== undefined) throw new BadRequestException('HR does not type the pay: it comes from the joiner');
    const staff = await findHrPerson(this.prisma, staffId);
    const serverPay = joinerLetter ? await this.joinerPay(staff.id) : null;

    const problems = this.bodyProblems(template.body, template.needsMoney);
    if (problems.length) throw new HttpException(`This template cannot be used: ${problems.join('; ')}`, HttpStatus.UNPROCESSABLE_ENTITY);

    // Typed values: only names that are typed on purpose (never a value the records own, never pay).
    const typedIn = input.inputs ?? {};
    if (typeof typedIn !== 'object' || Array.isArray(typedIn)) throw new BadRequestException('Inputs must be an object');
    const typed: Record<string, string> = {};
    const flags: Record<string, boolean> = {};
    const invalid: string[] = [];
    for (const [name, raw] of Object.entries(typedIn as Record<string, unknown>)) {
      const spec = specOf(name);
      if (!spec || spec.source === 'record' || spec.kind === 'money') {
        invalid.push(`${name} cannot be typed here`);
        continue;
      }
      try {
        const parsed = parseTypedValue(spec, raw);
        if (spec.kind === 'flag') flags[name] = parsed as boolean;
        else typed[name] = parsed as string;
      } catch (error) {
        invalid.push((error as Error).message);
      }
    }
    if (invalid.length) throw new BadRequestException(invalid.join('; '));
    // Flags the records decide (never typed): a field agent's letter keeps its field-only lines.
    flags.field_role = staff.role === 'field_agent';

    const values: Record<string, string | undefined> = { ...typed };
    if (template.needsMoney) Object.assign(values, serverPay ? this.payValues(serverPay) : input.pay === undefined ? {} : this.payValues(this.parsePay(input.pay)));
    const needed = namesNeeded(template.body, flags);
    if (template.needsMoney && needed.includes('pay_petrol') && values.pay_petrol === undefined) {
      const petrol = await this.currentPetrolPaise(staff.id, now);
      if (petrol) values.pay_petrol = rupeesText(petrol);
    }
    const unresolved = needed.filter((n) => values[n] === undefined);
    if (unresolved.length) {
      const record = await this.recordValues(staff, actor, now, unresolved);
      for (const n of unresolved) if (record[n] !== undefined) values[n] = record[n];
    }
    return { template: { key: template.key, version: template.version, title: template.title, kind: template.kind, refPrefix: template.refPrefix, needsMoney: template.needsMoney, body: template.body }, staff, flags, values };
  }

  /** Fills the letter with its number. Pure: no database. */
  private render(p: Prepared, refNo: string): Built {
    const rendered = renderBody(p.template.body, p.flags, { ...p.values, ref_no: refNo });
    const missing: MissingValue[] = rendered.missing.map((name) => {
      const spec = specOf(name);
      return { key: name, label: spec?.label ?? name, hint: name === 'pay_petrol' ? 'Enter the petrol allowance a month (field agents), or set it on the Salaries page' : isMoneyPlaceholder(name) ? 'Enter the pay for probation and for confirmed staff' : (spec?.fixHint ?? (spec?.source === 'input' || spec?.source === 'both' ? 'Fill this in when you issue the letter' : null)) };
    });
    return { template: p.template, staff: p.staff, text: rendered.text, missing };
  }

  /** The petrol allowance the CEO set for this person (Salaries page), in force this month; null when none. */
  private async currentPetrolPaise(staffId: string, now: Date): Promise<number | null> {
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
    const row = await this.prisma.staffAllowance.findFirst({ where: { staffId, kind: 'petrol', effectiveFromMonth: { lte: month } }, orderBy: [{ effectiveFromMonth: 'desc' }, { createdAt: 'desc' }], select: { monthlyPaise: true } });
    return row && row.monthlyPaise > 0 ? row.monthlyPaise : null;
  }

  /** Values the records hold, for the names that were not typed. */
  private async recordValues(staff: Awaited<ReturnType<typeof findHrPerson>>, actor: HrActor, now: Date, names: string[]): Promise<Record<string, string | undefined>> {
    const wants = (n: string) => names.includes(n);
    const [profile, issuer, offer, policyList] = await Promise.all([
      this.prisma.staffProfile.findUnique({ where: { staffId: staff.id }, select: { legalName: true, designation: true, noticeDays: true, addressEnc: wants('employee_address') } }),
      wants('issuer_name') || wants('issuer_designation') ? this.issuerOf(actor.id) : null,
      wants('offer_date') ? this.prisma.staffLetter.findFirst({ where: { staffId: staff.id, kind: 'offer' }, orderBy: { issuedAt: 'desc' }, select: { issuedAt: true } }) : null,
      wants('policy_list') ? this.policies.requiredTextFor(staff.role) : undefined,
    ]);
    const fullName = (profile?.legalName ?? staff.name).trim();
    const office = 'the Laboura office, Jayanagar, Bengaluru';
    return {
      issue_date: istLongDate(now),
      employee_name: fullName,
      employee_first_name: fullName.split(/\s+/)[0],
      employee_code: staff.code,
      employee_address: profile?.addressEnc ? decryptHrValue(profile.addressEnc).replace(/\s+/g, ' ').trim() || undefined : undefined,
      designation: profile?.designation?.trim() || designationForRole(staff.role),
      team_lead_name: staff.teamLead?.name ?? staff.reportsTo?.name ?? undefined,
      joining_date: staff.joinedOn ? longDate(staff.joinedOn) : undefined,
      probation_start_date: staff.joinedOn ? longDate(staff.joinedOn) : undefined,
      place_of_work: staff.role === 'field_agent' ? 'the areas assigned to you in Bengaluru' : office,
      nature_of_work: staff.role === 'call_agent' ? 'call handling and registration of job seekers and businesses' : staff.role === 'field_agent' ? 'field visits, business onboarding and vacancy collection' : undefined,
      offer_date: offer ? istLongDate(offer.issuedAt) : undefined,
      notice_days: String(profile?.noticeDays ?? DEFAULT_NOTICE_DAYS),
      issuer_name: issuer?.name,
      issuer_designation: issuer?.designation ?? (issuer?.role === 'ceo' ? 'Director' : issuer?.role === 'hr' ? 'HR' : undefined),
      policy_list: policyList,
    };
  }

  private async issuerOf(staffId: string) {
    const [s, p] = await Promise.all([
      this.prisma.staff.findUnique({ where: { id: staffId }, select: { name: true, role: true } }),
      this.prisma.staffProfile.findUnique({ where: { staffId }, select: { designation: true } }),
    ]);
    return s ? { name: s.name, role: s.role, designation: p?.designation ?? null } : null;
  }

  /** The filled-in text without making a letter. For HR the text of a letter that carries pay is refused outright. */
  async preview(staffId: string, body: Record<string, unknown>, actor: HrActor) {
    const built = this.render(await this.prepare(staffId, body, actor, this.clock.now()), 'PREVIEW');
    return { ok: built.missing.length === 0, text: built.missing.length ? null : built.text, missing: built.missing, template: { key: built.template.key, version: built.template.version, title: built.template.title, needsMoney: built.template.needsMoney } };
  }

  private async nextRefNo(tx: Prisma.TransactionClient, prefix: string, year: number): Promise<string> {
    const id = `${prefix}-${year}`;
    const rows = await tx.$queryRaw<Array<{ lastValue: number }>>(
      Prisma.sql`INSERT INTO "HrLetterCounter" ("id", "lastValue", "updatedAt") VALUES (${id}, 1, NOW())
        ON CONFLICT ("id") DO UPDATE SET "lastValue" = "HrLetterCounter"."lastValue" + 1, "updatedAt" = NOW()
        RETURNING "lastValue"`,
    );
    return `${id}-${String(rows[0].lastValue).padStart(6, '0')}`;
  }

  async issue(staffId: string, body: Record<string, unknown>, actor: HrActor) {
    const now = this.clock.now();
    // A dry run first: a missing detail is reported before a letter number is used.
    const prepared = await this.prepare(staffId, body, actor, now);
    const dry = this.render(prepared, 'PREVIEW');
    if (dry.missing.length) {
      throw new HttpException({ statusCode: 422, error: 'Unprocessable Entity', message: `These details are missing: ${dry.missing.map((m) => m.label).join(', ')}`, missing: dry.missing }, HttpStatus.UNPROCESSABLE_ENTITY);
    }
    let storedKey: string | null = null;
    try {
      const letter = await this.prisma.$transaction(
        async (tx) => {
          const refNo = await this.nextRefNo(tx, dry.template.refPrefix, istYear(now));
          const real = this.render(prepared, refNo);
          if (real.missing.length) throw new BadRequestException('A detail went missing while the letter was being made');
          const sha256 = createHash('sha256').update(real.text, 'utf8').digest('hex');
          const pdf = renderLetterPdf(real.text, `${refNo} - ${real.template.title}`);
          const fileKey = `staff-letters/${staffId}/${refNo}.pdf`;
          await this.files.put(fileKey, pdf, 'application/pdf');
          storedKey = fileKey;
          return tx.staffLetter.create({
            data: {
              staffId,
              templateKey: real.template.key,
              templateVersion: real.template.version,
              kind: real.template.kind,
              needsMoney: real.template.needsMoney,
              refNo,
              renderedText: real.text,
              sha256,
              fileKey,
              issuedByStaffId: actor.id,
              issuedAt: now,
            },
          });
        },
        { timeout: 20_000 },
      );
      await this.audit.log({ actorId: actor.id, action: 'hr.letter_issued', entityType: 'StaffLetter', entityCode: dry.staff.code, changedFields: [letter.templateKey, `version ${letter.templateVersion}`, letter.refNo] });
      return this.rowFor(letter, actor, dry.template.title, null, await this.hrMayReadPay(actor, staffId));
    } catch (error) {
      if (storedKey) await this.files.delete(storedKey).catch(() => undefined);
      throw error;
    }
  }

  private rowFor(
    l: { id: string; refNo: string; templateKey: string; templateVersion: number; kind: string; needsMoney: boolean; sha256: string; issuedAt: Date; issuedByStaffId: string; acknowledgedAt: Date | null; renderedText: string },
    actor: HrActor,
    title: string,
    issuerName: string | null = null,
    hrMayReadPay = false,
  ) {
    // HR reads the pay only on an offer or appointment letter of a person who has a joiner request.
    const canSee = actor.role === 'ceo' || !l.needsMoney || (actor.role === 'hr' && hrMayReadPay && JOINER_LETTER_KEYS.includes(l.templateKey));
    return {
      id: l.id,
      refNo: l.refNo,
      templateKey: l.templateKey,
      templateVersion: l.templateVersion,
      title,
      kind: l.kind,
      needsMoney: l.needsMoney,
      sha256: l.sha256,
      issuedAt: l.issuedAt.toISOString(),
      issuedByName: issuerName,
      acknowledgedAt: iso(l.acknowledgedAt),
      canDownload: canSee,
      /** HR never gets the text (or the file) of a letter that carries pay. */
      text: canSee ? l.renderedText : null,
    };
  }

  /** True when this person has a joiner request, so HR may read the pay on their offer and appointment letters. */
  private async hrMayReadPay(actor: HrActor, staffId: string): Promise<boolean> {
    return actor.role === 'hr' && (await this.joinerRequestOf(staffId)) !== null;
  }

  async listForPerson(staffId: string, actor: HrActor) {
    await findHrPerson(this.prisma, staffId);
    const mayReadPay = await this.hrMayReadPay(actor, staffId);
    const letters = await this.prisma.staffLetter.findMany({ where: { staffId }, orderBy: { issuedAt: 'desc' } });
    const [templates, issuers] = await Promise.all([
      this.prisma.hrLetterTemplate.findMany({ where: { key: { in: [...new Set(letters.map((l) => l.templateKey))] } }, select: { key: true, version: true, title: true } }),
      this.prisma.staff.findMany({ where: { id: { in: [...new Set(letters.map((l) => l.issuedByStaffId))] } }, select: { id: true, name: true } }),
    ]);
    const titleOf = new Map(templates.map((t) => [`${t.key}|${t.version}`, t.title]));
    const nameOf = new Map(issuers.map((s) => [s.id, s.name]));
    return { letters: letters.map((l) => this.rowFor(l, actor, titleOf.get(`${l.templateKey}|${l.templateVersion}`) ?? l.templateKey, nameOf.get(l.issuedByStaffId) ?? null, mayReadPay)) };
  }

  /** The PDF. Audited on every download; a letter that carries pay is for the CEO only. */
  async file(letterId: string, actor: HrActor) {
    const letter = await this.prisma.staffLetter.findUnique({ where: { id: letterId } });
    if (!letter) throw new NotFoundException('Letter not found');
    const staff = await findHrPerson(this.prisma, letter.staffId);
    const joinerLetter = letter.needsMoney && JOINER_LETTER_KEYS.includes(letter.templateKey) && (await this.hrMayReadPay(actor, letter.staffId));
    if (letter.needsMoney && actor.role !== 'ceo' && !joinerLetter) throw new ForbiddenException('Only the CEO can open a letter that carries pay');
    const body = await this.files.get(letter.fileKey);
    if (!body) throw new NotFoundException('The file could not be found');
    await this.audit.log({ actorId: actor.id, action: 'hr.letter_downloaded', entityType: 'StaffLetter', entityCode: staff.code, changedFields: [letter.templateKey, letter.refNo] });
    return { body, fileName: `${letter.refNo}.pdf` };
  }

  /** HR notes that the signed copy came back. Safe for HR on every letter (it shows nothing about pay). */
  async acknowledge(letterId: string, actor: HrActor) {
    const letter = await this.prisma.staffLetter.findUnique({ where: { id: letterId } });
    if (!letter) throw new NotFoundException('Letter not found');
    const staff = await findHrPerson(this.prisma, letter.staffId);
    if (!letter.acknowledgedAt) {
      await this.prisma.staffLetter.updateMany({ where: { id: letterId, acknowledgedAt: null }, data: { acknowledgedAt: this.clock.now() } });
      await this.audit.log({ actorId: actor.id, action: 'hr.letter_acknowledged', entityType: 'StaffLetter', entityCode: staff.code, changedFields: [letter.templateKey, letter.refNo] });
    }
    return this.listForPerson(letter.staffId, actor);
  }
}
