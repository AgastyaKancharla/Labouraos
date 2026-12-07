import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { OwnTeam, personOwners } from '../../common/rbac/own-team';
import { managerRecordWheres, managerSeesRecord } from '../../common/rbac/manager-scope';
import { PricingService } from '../pricing/pricing.service';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { compareGender } from '../aadhaar-qr/partly-verified';

/** The details a job seeker or partner may change in the app that an ID check also records (owner, 7 Dec 2026). */
export type IdentityField = 'name' | 'dateOfBirth' | 'gender';
export type DetailSubjectType = 'job_seeker' | 'referral';

export const IDENTITY_FIELD_LABELS: Record<IdentityField, string> = { name: 'Name', dateOfBirth: 'Date of birth', gender: 'Gender' };

/** What the ID check recorded (the Aadhaar QR's details); a field is null when the check kept none. */
export interface IdCheckValues {
  name: string | null;
  dateOfBirth: string | null;
  gender: string | null;
}

/** Name compared after normalising case, spaces and dots ("R.K. Ravi" = "r k  ravi"). */
export function normalisedName(value: string): string {
  return value.toLocaleLowerCase('en-IN').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Does the new value match what the ID check recorded? Name: after normalising case, spaces and
 * dots. Date of birth: exactly the same day (a card that shows only the year never matches). Gender:
 * the same (typed female / male / other against the card's F / M / T). No ID value: no match.
 */
export function matchesIdCheck(field: IdentityField, value: string, id: IdCheckValues | null): boolean {
  if (!id) return false;
  if (field === 'name') return Boolean(id.name) && normalisedName(value) === normalisedName(id.name!);
  if (field === 'dateOfBirth') return Boolean(id.dateOfBirth) && /^\d{4}-\d{2}-\d{2}$/.test(id.dateOfBirth!) && id.dateOfBirth === value;
  return Boolean(id.gender) && compareGender(value, id.gender) === 'same';
}

const ID_CHECK_STATUSES = ['verified', 'pending'];
const NOTE_PREFIX = 'Change of details to check: ';
const STAFF_DECIDERS = ['team_lead', 'manager', 'ceo'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export interface StaffActor {
  id: string;
  role: string;
}

/**
 * "Change of details" (owner, 7 Dec 2026). A job seeker's or partner's name, date of birth or gender
 * changed in the app after an ID check passed or is waiting, that does not match the ID check, is kept
 * here for the Laboura team instead of being applied, with a "Change of details" call task. A Team
 * Lead (own team), a Manager (own tree) or the CEO approves it (the value is written, with the edit
 * rules checked again) or rejects it. Audited with field names only.
 */
@Injectable()
export class CustomerDetailChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
  ) {}

  /** The details the person's ID check recorded: a passed check first, else one waiting; the newest of each. */
  async idCheckValues(subjectType: DetailSubjectType, subjectId: string): Promise<IdCheckValues | null> {
    const checks = subjectType === 'job_seeker'
      ? await this.prisma.identityVerification.findMany({ where: { jobSeekerId: subjectId, status: { in: ID_CHECK_STATUSES } }, select: { id: true, status: true, createdAt: true } })
      : await this.prisma.referralIdentityVerification.findMany({ where: { referralId: subjectId, status: { in: ID_CHECK_STATUSES } }, select: { id: true, status: true, createdAt: true } });
    if (!checks.length) return null;
    const details = await this.prisma.idCheckDetail.findMany({
      where: { subjectType, subjectId, verificationId: { in: checks.map((c) => c.id) }, kind: 'aadhaar_qr' },
      select: { verificationId: true, nameOnId: true, dateOfBirth: true, gender: true },
    });
    const ordered = [...checks].sort((a, b) => Number(b.status === 'verified') - Number(a.status === 'verified') || b.createdAt.getTime() - a.createdAt.getTime());
    for (const check of ordered) {
      const detail = details.find((d) => d.verificationId === check.id);
      if (detail && (detail.nameOnId || detail.dateOfBirth || detail.gender)) {
        return { name: detail.nameOnId, dateOfBirth: detail.dateOfBirth, gender: detail.gender };
      }
    }
    return null;
  }

  /** Pending changes for the app: field → when it was asked. */
  async pendingFor(subjectType: DetailSubjectType, subjectId: string): Promise<Record<string, { requestedAt: Date }>> {
    const rows = await this.prisma.customerPendingDetailChange.findMany({
      where: { subjectType, subjectId, status: 'pending' },
      select: { field: true, requestedAt: true },
    });
    const out: Record<string, { requestedAt: Date }> = {};
    for (const row of rows) out[row.field] = { requestedAt: row.requestedAt };
    return out;
  }

  /**
   * Keeps the requested values for the team (one pending row per field; a newer request replaces the
   * older one, the same value again changes nothing) and makes sure a "Change of details" call task
   * is on its way (CustomerCallbackRequest, topic profile_change, labels only). Under a per-person
   * lock so two requests at once leave one pending row per field.
   */
  async request(
    subject: { type: DetailSubjectType; id: string; code: string },
    who: { accountId: string; profileId: string },
    changes: Array<{ field: IdentityField; value: string }>,
  ): Promise<IdentityField[]> {
    if (!changes.length) return [];
    const now = this.clock.now();
    const lockKey = `pending-detail:${subject.type}:${subject.id}`;
    const fresh = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const open = await tx.customerPendingDetailChange.findMany({
        where: { subjectType: subject.type, subjectId: subject.id, status: 'pending' },
        select: { id: true, field: true, requestedValue: true },
      });
      const added: IdentityField[] = [];
      for (const change of changes) {
        const same = open.find((o) => o.field === change.field);
        if (same && same.requestedValue === change.value) continue;
        if (same) {
          await tx.customerPendingDetailChange.updateMany({ where: { id: same.id, status: 'pending' }, data: { status: 'replaced', decidedAt: now } });
        }
        await tx.customerPendingDetailChange.create({
          data: {
            subjectType: subject.type,
            subjectId: subject.id,
            profileId: who.profileId,
            accountId: who.accountId,
            field: change.field,
            requestedValue: change.value,
            status: 'pending',
            requestedAt: now,
          },
        });
        added.push(change.field);
      }
      if (!added.length) return added;
      // The call team's task: one open "Change of details" request per profile, its note naming every field waiting.
      const waiting = await tx.customerPendingDetailChange.findMany({
        where: { subjectType: subject.type, subjectId: subject.id, status: 'pending' },
        select: { field: true },
      });
      const labels = (['name', 'dateOfBirth', 'gender'] as IdentityField[])
        .filter((field) => waiting.some((w) => w.field === field))
        .map((field) => IDENTITY_FIELD_LABELS[field]);
      const note = `${NOTE_PREFIX}${labels.join(', ')}`;
      const callback = await tx.customerCallbackRequest.findFirst({
        where: { accountId: who.accountId, profileId: who.profileId, topic: 'profile_change', status: 'open', note: { startsWith: NOTE_PREFIX } },
        select: { id: true },
      });
      const callbackId = callback
        ? (await tx.customerCallbackRequest.update({ where: { id: callback.id }, data: { note }, select: { id: true } })).id
        : (await tx.customerCallbackRequest.create({
            data: { accountId: who.accountId, profileId: who.profileId, topic: 'profile_change', note, preferredFrom: null, preferredTo: null },
            select: { id: true },
          })).id;
      await tx.customerPendingDetailChange.updateMany({
        where: { subjectType: subject.type, subjectId: subject.id, status: 'pending', field: { in: added } },
        data: { callbackRequestId: callbackId },
      });
      return added;
    });
    if (fresh.length) {
      await this.audit.log({
        actorId: `customer:${who.accountId}`,
        action: 'customer.profile_change_requested',
        entityType: subject.type,
        entityCode: subject.code,
        // Names only: the requested values are personal data (§6).
        changedFields: fresh,
        after: { fields: fresh, via: 'laboura_app', waitsFor: 'laboura_team' },
        reason: 'Changed in the Laboura app; does not match the ID check, so the Laboura team checks it first',
      });
    }
    return fresh;
  }

  /** A value written another way (matching the ID check, or no ID check any more) replaces what was waiting. */
  async closeFor(client: Prisma.TransactionClient | PrismaService, subjectType: DetailSubjectType, subjectId: string, fields: string[]): Promise<void> {
    if (!fields.length) return;
    await client.customerPendingDetailChange.updateMany({
      where: { subjectType, subjectId, status: 'pending', field: { in: fields } },
      data: { status: 'replaced', decidedAt: this.clock.now() },
    });
  }

  // ─── Staff ────────────────────────────────────────────────────────────

  private async subject(subjectType: DetailSubjectType, id: string) {
    const row = subjectType === 'job_seeker'
      ? await this.prisma.jobSeeker.findUnique({ where: { id }, select: { id: true, code: true, name: true, registeredByStaffId: true, assignedStaffId: true, anonymisedAt: true } })
      : await this.prisma.referral.findUnique({ where: { id }, select: { id: true, code: true, name: true, registeredByStaffId: true, assignedStaffId: true, anonymisedAt: true } });
    if (!row || row.anonymisedAt) throw new NotFoundException('Not found');
    return row;
  }

  /**
   * Who may see and decide: the CEO; a Manager for his own tree's records and records with no owner
   * (manager-scope.ts); a Team Lead for his own team's (the registering or assigned agent, or the agent
   * the app sign-up was given to). Anyone else, or another team's record: 404, like the other profiles.
   */
  private async assertMayDecide(actor: StaffActor, subjectType: DetailSubjectType, row: { id: string; registeredByStaffId: string | null; assignedStaffId: string | null }) {
    if (!STAFF_DECIDERS.includes(actor.role)) throw new NotFoundException('Not a record in your teams');
    if (actor.role === 'ceo') return;
    if (actor.role === 'manager') {
      const wheres = await managerRecordWheres(this.prisma, actor.id);
      if (await managerSeesRecord(this.prisma, wheres, subjectType, row.id)) return;
      throw new NotFoundException('Not a record in your teams');
    }
    const tracker = await this.prisma.signupTracker.findFirst({
      where: { subjectType, subjectId: row.id, assignedStaffId: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { assignedStaffId: true },
    });
    const owners = [...personOwners(row), tracker?.assignedStaffId];
    if (await new OwnTeam(this.prisma).includesAny(actor.id, owners)) return;
    throw new NotFoundException('Not a record in your teams');
  }

  /** GET: the person's changes (newest first), with the values, for those who decide them. */
  async list(actor: StaffActor, subjectType: DetailSubjectType, id: string) {
    const row = await this.subject(subjectType, id);
    await this.assertMayDecide(actor, subjectType, row);
    const [changes, idCheck] = await Promise.all([
      this.prisma.customerPendingDetailChange.findMany({
        where: { subjectType, subjectId: row.id },
        orderBy: { requestedAt: 'desc' },
        take: 50,
        select: { id: true, field: true, requestedValue: true, status: true, requestedAt: true, decidedAt: true, decidedByStaffId: true, decisionReason: true },
      }),
      this.idCheckValues(subjectType, row.id),
    ]);
    return { subjectType, code: row.code, idCheck, changes };
  }

  /**
   * POST: `{ decision: 'approve' | 'reject', reason? }`. Approve writes the value with the app edit's
   * checks run again (a full name without numbers; a real date and 18 or older; a gender up to 30
   * characters); reject keeps the record as it is. Only a change still pending (409 otherwise).
   */
  async decide(actor: StaffActor, subjectType: DetailSubjectType, id: string, changeId: string, body: Record<string, unknown>) {
    const row = await this.subject(subjectType, id);
    await this.assertMayDecide(actor, subjectType, row);
    const decision = body?.decision;
    if (decision !== 'approve' && decision !== 'reject') throw new BadRequestException('decision must be approve or reject');
    const rawReason = body?.reason;
    if (rawReason !== undefined && rawReason !== null && typeof rawReason !== 'string') throw new BadRequestException('reason must be text');
    const reason = typeof rawReason === 'string' && rawReason.trim() ? rawReason.trim().slice(0, 300) : null;
    if (reason && /\d{9,}/.test(reason.replace(/[\s-]/g, ''))) throw new BadRequestException('Do not write ID or phone numbers in the reason');
    const change = typeof changeId === 'string' && changeId.length <= 64
      ? await this.prisma.customerPendingDetailChange.findFirst({ where: { id: changeId, subjectType, subjectId: row.id } })
      : null;
    if (!change) throw new NotFoundException('Change not found');
    if (change.status !== 'pending') throw new ConflictException('This change was already decided');
    const field = change.field as IdentityField;
    const now = this.clock.now();

    let value: string | null = null;
    if (decision === 'approve') value = await this.checkedValue(subjectType, field, change.requestedValue, now);

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.customerPendingDetailChange.updateMany({
        where: { id: change.id, status: 'pending' },
        data: { status: decision === 'approve' ? 'approved' : 'rejected', decidedAt: now, decidedByStaffId: actor.id, decisionReason: reason },
      });
      if (claimed.count !== 1) throw new ConflictException('This change was already decided');
      if (decision !== 'approve') return;
      if (subjectType === 'job_seeker') {
        if (field === 'name') await tx.jobSeeker.update({ where: { id: row.id }, data: { name: value as string } });
        else if (field === 'dateOfBirth') await tx.jobSeeker.update({ where: { id: row.id }, data: { dateOfBirth: new Date(`${value as string}T00:00:00.000Z`) } });
        else await tx.jobSeeker.update({ where: { id: row.id }, data: { gender: value as string } });
      } else {
        if (field !== 'name') throw new BadRequestException('A partner has no such detail');
        await tx.referral.update({ where: { id: row.id }, data: { name: value as string } });
      }
    });
    await this.audit.log({
      actorId: actor.id,
      action: decision === 'approve' ? 'customer.profile_change_approved' : 'customer.profile_change_rejected',
      entityType: subjectType,
      entityCode: row.code,
      // Field names only, never the value or the typed reason (personal data stays out of the audit log).
      changedFields: decision === 'approve' ? [field] : [],
      after: { field, decision, changeId: change.id },
      reason: decision === 'approve' ? 'Change of details from the Laboura app approved' : 'Change of details from the Laboura app rejected',
    });
    return this.list(actor, subjectType, row.id);
  }

  /** The app edit's checks, run again at approval (the rules may have tightened, or a date may now be under 18). */
  private async checkedValue(subjectType: DetailSubjectType, field: IdentityField, raw: string, now: Date): Promise<string> {
    const value = raw.trim().replace(/\s+/g, ' ');
    if (field === 'name') {
      if (value.length < 2 || value.length > 120 || /\d/.test(value)) throw new BadRequestException('The name is not a valid full name');
      return value;
    }
    if (subjectType !== 'job_seeker') throw new BadRequestException('A partner has no such detail');
    if (field === 'dateOfBirth') {
      const day = new Date(`${value}T00:00:00.000Z`);
      if (!YMD.test(value) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) throw new BadRequestException('The date of birth is not a date');
      const policy = await this.pricing.current();
      if (calculateAge(day, now) < policy.adultMinimumAge) throw new BadRequestException(`The date of birth is under ${policy.adultMinimumAge}`);
      return value;
    }
    if (!value || value.length > 30) throw new BadRequestException('The gender is not valid');
    return value;
  }
}
