import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { mobileLookupValues } from '../phone/indian-mobile';
import type { AuditService } from '../audit/audit.service';

type AuditLike = Pick<AuditService, 'log'>;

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
      : { status: 'active', businessId: input.subjectId, branchId: null };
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
  try {
    const ended = await prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({ where: { id: account.id }, data: { phone: input.newPhone, phoneVerifiedAt: input.now } });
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
      after: { record: input.subjectCode, sessionsEnded: ended },
      reason: 'The record\'s number was changed by staff after an OTP on the new number: the Laboura app account moved with it',
    });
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
