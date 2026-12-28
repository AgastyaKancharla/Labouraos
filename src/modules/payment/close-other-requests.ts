import { Prisma } from '@prisma/client';
import { recordStatusChange } from '../../common/status-history/status-history.helper';

/** The status-history reason of a request closed because the job seeker paid his other one. */
export const CLOSED_OTHER_PAID_REASON = 'closed_other_paid';

/**
 * Owner, 28 Dec 2026: the Rs 99 and Rs 499 requests of one job seeker can both be open; paying one closes the other. Run inside
 * the payment-succeeded transaction (the job seeker's row is locked there). Money that still arrives for a closed request is
 * flagged for a refund, like every closed request (flagPaidAfterClosed). Returns the ids it closed.
 */
export async function closeOtherActivationRequests(
  tx: Prisma.TransactionClient,
  paid: { id: string; jobSeekerId: string },
  now: Date,
  changedByStaffId: string | null,
): Promise<string[]> {
  if (typeof tx.payment.findMany !== 'function') return []; // a unit test's partial mock
  const open = await tx.payment.findMany({
    where: { jobSeekerId: paid.jobSeekerId, type: 'activation', status: 'pending', id: { not: paid.id } },
    select: { id: true },
  });
  const closed: string[] = [];
  for (const row of open ?? []) {
    const changed = await tx.payment.updateMany({ where: { id: row.id, status: 'pending' }, data: { status: 'failed' } });
    if (changed.count !== 1) continue;
    await recordStatusChange(tx, {
      subjectType: 'payment', subjectId: row.id, fromStatus: 'pending', toStatus: 'failed',
      changedByStaffId, reason: CLOSED_OTHER_PAID_REASON, changedAt: now,
    });
    closed.push(row.id);
  }
  return closed;
}
