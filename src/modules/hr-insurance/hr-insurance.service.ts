import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { decryptHrValue, encryptHrValue, last4 } from '../hr/hr-pii';
import { REVEAL_LIMIT_PER_HOUR } from '../hr/hr-people.service';
import { HrClock } from '../hr-letters/hr-clock';
import { HrActor, findHrPerson } from '../hr-letters/hr-person';
import {
  INSURANCE_KINDS,
  INSURANCE_POLICY_STATUSES,
  INSURANCE_REVEAL_FIELDS,
  InsuranceRevealField,
  daysUntil,
  parseDay,
  parseInsurer,
  parseMemberRef,
  parseNomineeName,
  parsePolicyNumber,
  parseSumInsuredPaise,
} from './insurance-rules';

export const INSURANCE_REVEAL_ACTION = 'hr.insurance_revealed';

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

/** The IST calendar day of `now`, as the UTC date a DATE column holds. */
export function istToday(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * Group accident insurance (owner decision, 11 Dec 2026). The CEO keeps the company policy and sees the sum insured; HR
 * enrols people and records the nominee but never sees the sum insured (money-blind). The nominee's name and the member
 * reference are encrypted and shown only by `reveal`, which is audited (never the value) and limited per hour. Audit
 * rows hold ids and field names only.
 */
@Injectable()
export class HrInsuranceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: HrClock,
  ) {}

  // ------------------------------------------------------------------ the company policy

  private policyView(p: { id: string; kind: string; insurer: string; policyNumberLast4: string; sumInsuredPaise: number; startsOn: Date; renewsOn: Date; status: string; note: string | null }, actor: HrActor, enrolled: number) {
    const today = istToday(this.clock.now());
    const base = {
      id: p.id,
      kind: p.kind,
      insurer: p.insurer,
      policyNumberLast4: p.policyNumberLast4,
      startsOn: ymd(p.startsOn),
      renewsOn: ymd(p.renewsOn),
      daysLeft: p.status === 'active' ? daysUntil(p.renewsOn, today) : null,
      status: p.status,
      note: p.note,
      enrolled,
    };
    // HR never gets the amount: it is simply not in the answer.
    return actor.role === 'ceo' ? { ...base, sumInsuredPaise: p.sumInsuredPaise } : base;
  }

  async listPolicies(actor: HrActor) {
    const rows = await this.prisma.groupInsurancePolicy.findMany({ orderBy: [{ status: 'asc' }, { renewsOn: 'asc' }], take: 50 });
    const counts = await this.prisma.staffInsuranceMember.groupBy({ by: ['policyId'], where: { coveredTo: null }, _count: { _all: true } });
    const by = new Map(counts.map((c) => [c.policyId, c._count._all]));
    return { total: rows.length, rows: rows.map((p) => this.policyView(p, actor, by.get(p.id) ?? 0)) };
  }

  async createPolicy(body: Record<string, unknown>, actor: HrActor) {
    const input = body ?? {};
    onlyKeys(input, ['insurer', 'policyNumber', 'sumInsuredPaise', 'startsOn', 'renewsOn', 'note']);
    const insurer = parseInsurer(input.insurer);
    const policyNumber = parsePolicyNumber(input.policyNumber);
    const sumInsuredPaise = parseSumInsuredPaise(input.sumInsuredPaise);
    const startsOn = parseDay(input.startsOn, 'Start date');
    const renewsOn = parseDay(input.renewsOn, 'Renewal date');
    if (renewsOn.getTime() <= startsOn.getTime()) throw new BadRequestException('The renewal date must be after the start date');
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    // One active policy at a time: a new (replacement) policy ends the current one in the same transaction. People
    // enrolled only under the old policy are then no longer covered until HR enrols them under the new one.
    const { created, replaced } = await this.prisma.$transaction(async (tx) => {
      const ended = await tx.groupInsurancePolicy.updateMany({ where: { status: 'active' }, data: { status: 'ended', updatedByStaffId: actor.id } });
      const row = await tx.groupInsurancePolicy.create({
        data: { kind: INSURANCE_KINDS[0], insurer, policyNumberEnc: encryptHrValue(policyNumber), policyNumberLast4: last4(policyNumber), sumInsuredPaise, startsOn, renewsOn, status: 'active', note, createdByStaffId: actor.id },
      });
      return { created: row, replaced: ended.count };
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.insurance_policy_created', entityType: 'GroupInsurancePolicy', entityCode: created.id, changedFields: replaced > 0 ? ['insurer', 'policyNumber', 'sumInsured', 'startsOn', 'renewsOn', 'previousPolicyStatus'] : ['insurer', 'policyNumber', 'sumInsured', 'startsOn', 'renewsOn'] });
    return this.policyView(created, actor, 0);
  }

  /** Renew (new dates), correct, or end a policy. CEO only (route). */
  async updatePolicy(id: string, body: Record<string, unknown>, actor: HrActor) {
    const input = body ?? {};
    onlyKeys(input, ['insurer', 'policyNumber', 'sumInsuredPaise', 'startsOn', 'renewsOn', 'status', 'note']);
    const existing = await this.prisma.groupInsurancePolicy.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Policy not found');
    const changed: string[] = [];
    let insurer = existing.insurer;
    let policyNumberEnc = existing.policyNumberEnc;
    let policyNumberLast4 = existing.policyNumberLast4;
    let sumInsuredPaise = existing.sumInsuredPaise;
    let startsOn = existing.startsOn;
    let renewsOn = existing.renewsOn;
    let status = existing.status;
    let note = existing.note;
    if ('insurer' in input) { insurer = parseInsurer(input.insurer); changed.push('insurer'); }
    if ('policyNumber' in input) { const n = parsePolicyNumber(input.policyNumber); policyNumberEnc = encryptHrValue(n); policyNumberLast4 = last4(n); changed.push('policyNumber'); }
    if ('sumInsuredPaise' in input) { sumInsuredPaise = parseSumInsuredPaise(input.sumInsuredPaise); changed.push('sumInsured'); }
    if ('startsOn' in input) { startsOn = parseDay(input.startsOn, 'Start date'); changed.push('startsOn'); }
    if ('renewsOn' in input) { renewsOn = parseDay(input.renewsOn, 'Renewal date'); changed.push('renewsOn'); }
    if ('status' in input) {
      if (typeof input.status !== 'string' || !(INSURANCE_POLICY_STATUSES as readonly string[]).includes(input.status)) throw new BadRequestException(`Status must be one of ${INSURANCE_POLICY_STATUSES.join(', ')}`);
      status = input.status;
      if (status === 'active' && existing.status !== 'active') {
        const other = await this.prisma.groupInsurancePolicy.count({ where: { status: 'active', id: { not: id } } });
        if (other > 0) throw new ConflictException('Another policy is active. End it first, or add the new policy to replace it');
      }
      changed.push('status');
    }
    if ('note' in input) { note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null; changed.push('note'); }
    if (changed.length === 0) throw new BadRequestException('Nothing to change');
    if (renewsOn.getTime() <= startsOn.getTime()) throw new BadRequestException('The renewal date must be after the start date');
    const saved = await this.prisma.groupInsurancePolicy.update({ where: { id }, data: { insurer, policyNumberEnc, policyNumberLast4, sumInsuredPaise, startsOn, renewsOn, status, note, updatedByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.insurance_policy_changed', entityType: 'GroupInsurancePolicy', entityCode: id, changedFields: changed });
    const enrolled = await this.prisma.staffInsuranceMember.count({ where: { policyId: id, coveredTo: null } });
    return this.policyView(saved, actor, enrolled);
  }

  // ------------------------------------------------------------------ one person's cover

  async forPerson(staffId: string) {
    await findHrPerson(this.prisma, staffId);
    const members = await this.prisma.staffInsuranceMember.findMany({ where: { staffId }, include: { policy: { select: { insurer: true, policyNumberLast4: true, status: true } } }, orderBy: { coveredFrom: 'desc' } });
    const policies = await this.prisma.groupInsurancePolicy.findMany({ where: { status: 'active' }, select: { id: true, insurer: true, policyNumberLast4: true, renewsOn: true } });
    return {
      staffId,
      // The policies HR may enrol the person under (no amount).
      availablePolicies: policies.map((p) => ({ id: p.id, insurer: p.insurer, policyNumberLast4: p.policyNumberLast4, renewsOn: ymd(p.renewsOn) })),
      cover: members.map((m) => ({
        id: m.id,
        policyId: m.policyId,
        insurer: m.policy.insurer,
        policyNumberLast4: m.policy.policyNumberLast4,
        coveredFrom: ymd(m.coveredFrom),
        coveredTo: ymd(m.coveredTo),
        active: m.coveredTo === null && m.policy.status === 'active',
        nominee: { saved: Boolean(m.nomineeNameEnc) },
        memberRef: { saved: Boolean(m.memberRefEnc), last4: m.memberRefLast4 },
      })),
    };
  }

  async enrol(staffId: string, body: Record<string, unknown>, actor: HrActor) {
    const input = body ?? {};
    onlyKeys(input, ['policyId', 'coveredFrom', 'nomineeName', 'memberRef']);
    const staff = await findHrPerson(this.prisma, staffId);
    if (typeof input.policyId !== 'string') throw new BadRequestException('Choose the policy');
    const policy = await this.prisma.groupInsurancePolicy.findUnique({ where: { id: input.policyId }, select: { id: true, status: true } });
    if (!policy) throw new NotFoundException('Policy not found');
    if (policy.status !== 'active') throw new ConflictException('That policy has ended');
    // Cover starts on the joining day (owner decision, O12). A person with a joining date gets that day; any other day is refused.
    let coveredFrom: Date;
    if (staff.joinedOn) {
      if (input.coveredFrom !== undefined && input.coveredFrom !== null && input.coveredFrom !== '' && parseDay(input.coveredFrom, 'Cover starts on').getTime() !== staff.joinedOn.getTime()) {
        throw new BadRequestException('Cover starts on the joining day. Leave the start date as it is');
      }
      coveredFrom = staff.joinedOn;
    } else {
      coveredFrom = parseDay(input.coveredFrom, 'Cover starts on');
    }
    const nominee = input.nomineeName !== undefined && input.nomineeName !== null && input.nomineeName !== '' ? parseNomineeName(input.nomineeName) : null;
    const ref = input.memberRef !== undefined && input.memberRef !== null && input.memberRef !== '' ? parseMemberRef(input.memberRef) : null;
    const existing = await this.prisma.staffInsuranceMember.findUnique({ where: { policyId_staffId: { policyId: policy.id, staffId } } });
    const changed = ['coveredFrom'];
    if (nominee) changed.push('nomineeName');
    if (ref) changed.push('memberRef');
    if (existing) {
      await this.prisma.staffInsuranceMember.update({
        where: { id: existing.id },
        data: {
          coveredFrom,
          coveredTo: null,
          nomineeNameEnc: nominee ? encryptHrValue(nominee) : existing.nomineeNameEnc,
          memberRefEnc: ref ? encryptHrValue(ref) : existing.memberRefEnc,
          memberRefLast4: ref ? last4(ref) : existing.memberRefLast4,
          updatedByStaffId: actor.id,
        },
      });
    } else {
      await this.prisma.staffInsuranceMember.create({
        data: { policyId: policy.id, staffId, coveredFrom, nomineeNameEnc: nominee ? encryptHrValue(nominee) : null, memberRefEnc: ref ? encryptHrValue(ref) : null, memberRefLast4: ref ? last4(ref) : null, createdByStaffId: actor.id },
      });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.insurance_enrolled', entityType: 'StaffInsuranceMember', entityCode: staff.code, changedFields: changed });
    return this.forPerson(staffId);
  }

  async endCover(staffId: string, body: Record<string, unknown>, actor: HrActor) {
    const input = body ?? {};
    onlyKeys(input, ['coveredTo']);
    const staff = await findHrPerson(this.prisma, staffId);
    const coveredTo = parseDay(input.coveredTo, 'Cover ends on');
    const active = await this.prisma.staffInsuranceMember.findFirst({ where: { staffId, coveredTo: null }, orderBy: { coveredFrom: 'desc' } });
    if (!active) throw new ConflictException('This person has no cover to end');
    if (coveredTo.getTime() < active.coveredFrom.getTime()) throw new BadRequestException('The cover cannot end before it started');
    await this.prisma.staffInsuranceMember.update({ where: { id: active.id }, data: { coveredTo, updatedByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.insurance_ended', entityType: 'StaffInsuranceMember', entityCode: staff.code, changedFields: ['coveredTo'] });
    return this.forPerson(staffId);
  }

  /** Shows the nominee's name or the member reference once. Audited (the field name, never the value); limited per hour. */
  async reveal(staffId: string, body: Record<string, unknown>, actor: HrActor) {
    const input = body ?? {};
    onlyKeys(input, ['field']);
    if (typeof input.field !== 'string' || !(INSURANCE_REVEAL_FIELDS as readonly string[]).includes(input.field)) throw new BadRequestException(`Field must be one of ${INSURANCE_REVEAL_FIELDS.join(', ')}`);
    const field = input.field as InsuranceRevealField;
    const staff = await findHrPerson(this.prisma, staffId);
    const since = new Date(this.clock.now().getTime() - 3600_000);
    const used = await this.prisma.auditLog.count({ where: { actorId: actor.id, action: INSURANCE_REVEAL_ACTION, createdAt: { gte: since } } });
    if (used >= REVEAL_LIMIT_PER_HOUR) throw new HttpException('Too many details opened this hour. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    const member = await this.prisma.staffInsuranceMember.findFirst({ where: { staffId }, orderBy: [{ coveredTo: { sort: 'desc', nulls: 'first' } }, { coveredFrom: 'desc' }] });
    const stored = field === 'nomineeName' ? member?.nomineeNameEnc : member?.memberRefEnc;
    await this.audit.log({ actorId: actor.id, action: INSURANCE_REVEAL_ACTION, entityType: 'StaffInsuranceMember', entityCode: staff.code, changedFields: [field] });
    return { field, value: stored ? decryptHrValue(stored) : null, remainingThisHour: REVEAL_LIMIT_PER_HOUR - used - 1 };
  }
}
