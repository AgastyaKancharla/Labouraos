import type { PrismaService } from '../../common/prisma/prisma.service';
import type { AuditService } from '../../common/audit/audit.service';

/**
 * ID checks that wait for a Team Lead's decision.
 *
 * - Another ID (PAN, driving licence, voter ID): a live photo of the card (vendor team_lead_check).
 * - 3 Dec 2026 (Agastya): a genuine Aadhaar (UIDAI's signature passed, 18 or older) whose name does
 *   not match the registered name (initials, spelling, surname order). The Team Lead compares the
 *   QR photo with the live selfie and the names, then approves or rejects (vendor uidai_secure_qr).
 */
export const TEAM_LEAD_REVIEW_VENDORS = ['team_lead_check', 'uidai_secure_qr'] as const;

/** Prisma where for an ID check waiting for the Team Lead. */
export const WAITING_FOR_TEAM_LEAD = { status: 'pending', vendor: { in: [...TEAM_LEAD_REVIEW_VENDORS] } };

export function isWaitingForTeamLead(row: { status: string; vendor: string | null } | null | undefined): boolean {
  return Boolean(row && row.status === 'pending' && (TEAM_LEAD_REVIEW_VENDORS as readonly string[]).includes(row.vendor ?? ''));
}

/** A genuine Aadhaar whose name differs, waiting for the Team Lead (not a card photo). */
export function isAadhaarNameReview(row: { status: string; vendor: string | null } | null | undefined): boolean {
  return Boolean(row && row.status === 'pending' && row.vendor === 'uidai_secure_qr');
}

/**
 * After checks waiting for the Team Lead were replaced by a newer one (their photos already deleted
 * by the caller): an Aadhaar's name, date of birth and area read from the QR go too, so a replaced
 * check keeps only its results, and each replacement is audited (Codex on #254).
 */
export async function replacedChecksDone(
  prisma: PrismaService,
  audit: Pick<AuditService, 'log'>,
  subject: { type: 'job_seeker' | 'referral' },
  verificationIds: string[],
  reason: string,
  actorId: string,
): Promise<void> {
  if (!verificationIds.length) return;
  await prisma.idCheckDetail.deleteMany({ where: { verificationId: { in: verificationIds }, kind: 'aadhaar_qr', photoPath: null } });
  for (const id of verificationIds) {
    await audit.log({
      actorId,
      action: 'identity.check_replaced',
      entityType: subject.type === 'referral' ? 'referral_identity_verification' : 'identity_verification',
      entityCode: id,
      before: { status: 'pending' },
      after: { status: 'failed', reason },
      changedFields: ['status'],
    });
  }
}
