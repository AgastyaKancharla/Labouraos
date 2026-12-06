import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { mobileLookupValues, sameIndianMobile } from '../phone/indian-mobile';
import type { AuditService } from '../audit/audit.service';
import { sendPhoneChangedNotice } from '../phone/phone-change-notice';
import { findBan } from '../../modules/conduct/permanent-ban.check';

type AuditLike = Pick<AuditService, 'log'>;
type Messenger = Parameters<typeof sendPhoneChangedNotice>[0];
type RecordType = 'job_seeker' | 'referral' | 'business';
interface OtherRecord { type: RecordType; id: string; code: string }

export type FollowResult = 'moved' | 'no_account' | 'skipped_new_number_has_account';

/**
 * Staff finish a "lost old SIM" change (owner, 6 Dec 2026): when a staff edit moves a job
 * seeker's, partner's or business's number (OTP on the new number), the Laboura app account
 * on the OLD number that has an active profile on that record moves to the new number too —
 * the account phone and its phone sign-in — and its sessions end, so the person signs in
 * again with the new number. If another app account already has the new number, nothing is
 * moved and the skip is audited (staff sort it out). Never a number in the audit row.
 */
export async function moveCustomerAccountWithRecord(
  prisma: PrismaService,
  audit: AuditLike | undefined,
  input: {
    subjectType: 'job_seeker' | 'referral' | 'business';
    subjectId: string;
    subjectCode: string;
    oldPhone: string;
    newPhone: string;
    actorId: string;
    now: Date;
    /** Tells the old number about each OTHER record that moves (the edited one is told by its own edit). */
    messaging?: Messenger;
  },
): Promise<FollowResult> {
  // Unit-test doubles without the customer tables.
  if (!(prisma as { customerAccount?: unknown }).customerAccount) return 'no_account';
  const oldValues = mobileLookupValues(input.oldPhone);
  const newValues = mobileLookupValues(input.newPhone);
  const profileWhere: Prisma.CustomerProfileWhereInput = input.subjectType === 'job_seeker'
    ? { status: 'active', jobSeekerId: input.subjectId }
    : input.subjectType === 'referral'
      ? { status: 'active', referralId: input.subjectId }
      // Only the owner's account follows a business's number (owner-only rule, Codex #291).
      : { status: 'active', businessId: input.subjectId, branchId: null, role: 'owner' };
  const account = await prisma.customerAccount.findFirst({
    where: { phone: { in: oldValues }, status: { in: ['active', 'deletion_requested'] }, profiles: { some: profileWhere } },
    select: { id: true },
  });
  if (!account) return 'no_account';
  const other = await prisma.customerAccount.findFirst({
    where: { id: { not: account.id }, OR: [{ phone: { in: newValues } }, { identities: { some: { provider: 'phone', subject: { in: newValues } } } }] },
    select: { id: true },
  });
  if (other) {
    await audit?.log({
      actorId: input.actorId,
      action: 'customer.phone_follow_skipped',
      entityType: 'customer_account',
      entityCode: account.id,
      after: { record: input.subjectCode, reason: 'new_number_has_another_app_account', otherAccount: other.id },
      reason: 'The record\'s number changed but another Laboura app account already has the new number: the app account was left on the old number',
    });
    return 'skipped_new_number_has_account';
  }
  // The account's OTHER records on the old number move too, so none of its profiles is revoked
  // for no longer matching the account's number (CustomerScopeService.stillMine). A record whose
  // move would clash (the new number on another record of that kind) or a banned new number is
  // skipped and logged, as in the app's own change.
  const { move, skipped, branchIds } = await otherRecords(prisma, account.id, input);
  try {
    const ended = await prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({ where: { id: account.id }, data: { phone: input.newPhone, phoneVerifiedAt: input.now } });
      for (const row of move) {
        if (row.type === 'job_seeker') {
          await tx.jobSeeker.update({ where: { id: row.id }, data: { phone: input.newPhone, phoneVerified: true } });
        } else if (row.type === 'referral') {
          await tx.referral.update({ where: { id: row.id }, data: { phone: input.newPhone, phoneVerified: true } });
        } else {
          await tx.business.update({ where: { id: row.id }, data: { phone: input.newPhone, phoneVerified: true } });
          await tx.business.updateMany({ where: { id: row.id, additionalContactPhone: { in: oldValues } }, data: { additionalContactPhone: input.newPhone } });
        }
      }
      if (branchIds.length) {
        await tx.businessBranch.updateMany({ where: { id: { in: branchIds }, contactPersonPhone: { in: oldValues } }, data: { contactPersonPhone: input.newPhone } });
      }
      // Links sent to the old number stop working, as when staff change a number.
      const movedSeekers = move.filter((r) => r.type === 'job_seeker').map((r) => r.id);
      const movedPartners = move.filter((r) => r.type === 'referral').map((r) => r.id);
      if (movedSeekers.length) {
        await tx.publicLink.updateMany({
          where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: { in: movedSeekers }, usedAt: null, revokedAt: null, expiresAt: { gt: input.now } },
          data: { revokedAt: input.now },
        });
      }
      if (movedPartners.length) {
        await tx.publicLink.updateMany({
          where: { purpose: 'referral_registration', subjectType: 'referral', subjectId: { in: movedPartners }, usedAt: null, revokedAt: null, expiresAt: { gt: input.now } },
          data: { revokedAt: input.now },
        });
      }
      await tx.customerIdentity.updateMany({
        where: { accountId: account.id, provider: 'phone', subject: { in: oldValues } },
        data: { subject: input.newPhone, verifiedAt: input.now },
      });
      const sessions = await tx.customerSession.updateMany({
        where: { accountId: account.id, revokedAt: null },
        data: { revokedAt: input.now, endedReason: 'phone_changed_by_staff' },
      });
      return sessions.count;
    });
    await audit?.log({
      actorId: input.actorId,
      action: 'customer.phone_changed_by_staff',
      entityType: 'customer_account',
      entityCode: account.id,
      after: { record: input.subjectCode, sessionsEnded: ended, otherRecordsMoved: move.map((r) => r.code), branches: branchIds.length },
      reason: 'The record\'s number was changed by staff after an OTP on the new number: the Laboura app account moved with it',
    });
    for (const row of skipped) {
      await audit?.log({
        actorId: input.actorId,
        action: 'customer.phone_follow_record_skipped',
        entityType: row.type,
        entityCode: row.code,
        after: { account: account.id, reason: row.reason, changedRecord: input.subjectCode },
        reason: 'The app account moved to the new number but this record of the same person could not (staff check it)',
      });
    }
    // M3: the old number is told about each other record that moved.
    for (const row of move) {
      await sendPhoneChangedNotice(input.messaging, { subjectType: row.type, subjectId: row.id, code: row.code, oldPhone: input.oldPhone, newPhone: input.newPhone });
    }
    return 'moved';
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      await audit?.log({
        actorId: input.actorId,
        action: 'customer.phone_follow_skipped',
        entityType: 'customer_account',
        entityCode: account.id,
        after: { record: input.subjectCode, reason: 'new_number_taken_meanwhile' },
      });
      return 'skipped_new_number_has_account';
    }
    throw error;
  }
}

/** The account's other active records (and branch contacts) still on the old number; which can move. */
async function otherRecords(
  prisma: PrismaService,
  accountId: string,
  input: { subjectType: RecordType; subjectId: string; oldPhone: string; newPhone: string },
): Promise<{ move: OtherRecord[]; skipped: Array<OtherRecord & { reason: string }>; branchIds: string[] }> {
  const profiles = await prisma.customerProfile.findMany({
    where: { accountId, status: 'active' },
    select: {
      role: true,
      jobSeeker: { select: { id: true, code: true, phone: true } },
      referral: { select: { id: true, code: true, phone: true } },
      business: { select: { id: true, code: true, phone: true } },
      branch: { select: { id: true, contactPersonPhone: true } },
    },
  });
  const seen = new Set<string>([`${input.subjectType}:${input.subjectId}`]);
  const candidates: OtherRecord[] = [];
  const notOwner: OtherRecord[] = [];
  const branchIds = new Set<string>();
  for (const p of profiles) {
    if (p.branch) {
      if (sameIndianMobile(p.branch.contactPersonPhone, input.oldPhone)) branchIds.add(p.branch.id);
      continue;
    }
    const rows: Array<[RecordType, { id: string; code: string; phone: string } | null]> = [['job_seeker', p.jobSeeker], ['referral', p.referral], ['business', p.business]];
    for (const [type, row] of rows) {
      if (!row || !sameIndianMobile(row.phone, input.oldPhone) || seen.has(`${type}:${row.id}`)) continue;
      seen.add(`${type}:${row.id}`);
      // A business's own number moves only with its owner (Codex #291); a manager's is left and logged.
      if (type === 'business' && p.role !== 'owner') notOwner.push({ type, id: row.id, code: row.code });
      else candidates.push({ type, id: row.id, code: row.code });
    }
  }
  const skippedNotOwner = notOwner.map((row) => ({ ...row, reason: 'business_number_owner_only' }));
  if (!candidates.length) return { move: [], skipped: skippedNotOwner, branchIds: [...branchIds] };
  const newValues = mobileLookupValues(input.newPhone);
  const banned = Boolean(await findBan(prisma, { phone: input.newPhone }));
  const move: OtherRecord[] = [];
  const skipped: Array<OtherRecord & { reason: string }> = [...skippedNotOwner];
  for (const row of candidates) {
    if (banned) {
      skipped.push({ ...row, reason: 'new_number_banned' });
      continue;
    }
    const clash = row.type === 'job_seeker'
      ? await prisma.jobSeeker.findFirst({ where: { phone: { in: newValues }, id: { not: row.id } }, select: { id: true } })
      : row.type === 'referral'
        ? await prisma.referral.findFirst({ where: { phone: { in: newValues }, id: { not: row.id } }, select: { id: true } })
        : await prisma.business.findFirst({ where: { phone: { in: newValues }, id: { not: row.id } }, select: { id: true } });
    if (clash) skipped.push({ ...row, reason: 'new_number_on_another_record' });
    else move.push(row);
  }
  return { move, skipped, branchIds: [...branchIds] };
}
