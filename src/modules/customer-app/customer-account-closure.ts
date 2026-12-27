import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { checkEraseBlockers, disputeAndMoneyBlockers, EraseBlockerCode } from '../../common/anonymisation/erase-blockers';

/**
 * The parts of "Delete my account" shared by its two ways: the CEO's desk (customer-deletion-desk.service.ts) and
 * deleting at once in the app (customer-self-deletion.service.ts): whose records they are, what stands in the way of
 * erasing each one, and closing the app account. One copy, so the two can never differ (docs/customer-app-api.md §11).
 */
export type RecordKind = 'job_seeker' | 'business' | 'referral';

export type DeletionBlockerCode = EraseBlockerCode | 'staff_member' | 'shared_business';

export interface LinkedRecord {
  profileId: string;
  kind: RecordKind;
  /** owner, manager, hr, supervisor (business); self (others). */
  role: string;
  /** A business profile that is not the owner of the whole business. */
  staffMember: boolean;
  recordId: string;
  code: string;
  name: string;
  erasedAt: Date | null;
}

export interface MoneyFlags {
  guaranteeRunning: boolean;
  refundOwed: boolean;
}

export const RECORD_SELECT = { select: { id: true, code: true, name: true, anonymisedAt: true } } as const;
export const PROFILE_SELECT = {
  id: true, kind: true, role: true, branchId: true, status: true, revokedAt: true,
  jobSeeker: RECORD_SELECT, referral: RECORD_SELECT, business: RECORD_SELECT,
} as const;

type Held = { id: string; code: string; name: string; anonymisedAt: Date | null } | null;
export interface ProfileWithRecord {
  id: string;
  role: string;
  branchId: string | null;
  status: string;
  revokedAt: Date | null;
  jobSeeker: Held;
  referral: Held;
  business: Held;
}

/**
 * The person's records: every active link, plus (once they asked, `askedAt`) a link that ended afterwards because
 * the record was erased (the app cuts an erased record off by itself). A link that ended for another reason, like
 * a corrected number, is no longer theirs.
 */
export function linkedRecords(profiles: readonly ProfileWithRecord[], askedAt: Date | null): LinkedRecord[] {
  const out: LinkedRecord[] = [];
  for (const p of profiles) {
    const record = p.jobSeeker ?? p.referral ?? p.business;
    if (!record) continue;
    const erasedAfterAsking = Boolean(askedAt && record.anonymisedAt && p.revokedAt && p.revokedAt.getTime() >= askedAt.getTime());
    if (p.status !== 'active' && !erasedAfterAsking) continue;
    const kind: RecordKind = p.jobSeeker ? 'job_seeker' : p.referral ? 'referral' : 'business';
    out.push({
      profileId: p.id, kind, role: p.role, staffMember: kind === 'business' && (p.role !== 'owner' || Boolean(p.branchId)),
      recordId: record.id, code: record.code, name: record.name, erasedAt: record.anonymisedAt,
    });
  }
  return out;
}

/** Everything that stands in the way of erasing this record now (empty: it can). Reads only. */
export async function recordBlockers(
  prisma: PrismaService,
  accountId: string,
  record: LinkedRecord,
  options: { flags: MoneyFlags | null; guaranteeAcknowledged: boolean; now: Date },
): Promise<{ code: DeletionBlockerCode; text: string }[]> {
  if (record.erasedAt) return [];
  const { recordId } = record;
  if (record.kind === 'business') {
    if (record.staffMember) return [{ code: 'staff_member', text: 'this person works for the business in the app and is not its owner, so erasing the business is not what they asked. There is no rule for this yet.' }];
    const others = await prisma.customerProfile.count({ where: { businessId: recordId, status: 'active', accountId: { not: accountId } } });
    if (others) return [{ code: 'shared_business', text: 'other people use this business in the app too. There is no rule for this yet.' }];
  }
  // One check for every way of erasing (erase-blockers.ts): money, refunds, the guarantee, a live placement,
  // an open interview, an open vacancy, an open claim and a bypass flag. A referral partner has only the
  // flag and the money checks. The two money facts come from the app account (deletionInfo), as before.
  if (record.kind === 'referral') return disputeAndMoneyBlockers(prisma, 'referral', recordId);
  const check = await checkEraseBlockers(prisma, null, record.kind, recordId, {
    flags: record.kind === 'job_seeker' ? options.flags : { guaranteeRunning: false, refundOwed: false },
    guaranteeAcknowledged: options.guaranteeAcknowledged,
    now: options.now,
  });
  return check.reasons;
}

/**
 * The app account itself: no personal data, no way to sign in, every phone signed out. The mobile's
 * identity goes, so the number can sign up again as a new person (§11). "A worker left" reports and
 * partners' leads stay without the account (§7.3b, §8.2). The request must be `in_progress`.
 * `staffId` is null when the person deleted it themselves.
 */
export async function closeCustomerAccount(
  prisma: PrismaService,
  request: { id: string; accountId: string },
  by: { staffId: string | null; note: string; now: Date },
): Promise<void> {
  const { accountId } = request;
  const { staffId, note, now } = by;
  await prisma.$transaction(async (tx) => {
    const closed = await tx.customerDeletionRequest.updateMany({
      where: { id: request.id, status: 'in_progress' },
      data: { status: 'done', handledByStaffId: staffId, handledAt: now, outcomeNote: note },
    });
    if (closed.count !== 1) throw new ConflictException('This request was closed by someone else');
    await tx.customerIdentity.deleteMany({ where: { accountId } });
    await tx.customerSession.updateMany({ where: { accountId, revokedAt: null }, data: { revokedAt: now, endedReason: 'deleted' } });
    await tx.customerDevice.updateMany({ where: { accountId }, data: { pushToken: null, pushTokenUpdatedAt: now, revokedAt: now } });
    await tx.customerProfile.updateMany({ where: { accountId, status: 'active' }, data: { status: 'revoked', revokedAt: now } });
    await tx.appChat.deleteMany({ where: { accountId } });
    await tx.customerWorkerLeftReport.updateMany({ where: { accountId }, data: { accountId: null } });
    await tx.customerReferralLead.updateMany({ where: { accountId }, data: { accountId: null } });
    await tx.customerAccount.update({
      where: { id: accountId },
      data: {
        status: 'deleted', deletedAt: now, phone: null, phoneVerifiedAt: null, email: null, displayName: null, lastProfileId: null,
        pinHash: null, pinSetAt: null, pinFailedAttempts: 0, pinLockedUntil: null, pinLockCount: 0, pinSetupAllowedUntil: null,
      },
    });
  });
}
