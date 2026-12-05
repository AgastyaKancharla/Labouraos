import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';

/** A row of GET /finance/refunds. */
export interface RefundRow {
  ref: string;
  kind: 'job_seeker' | 'business';
  subject: { id: string | null; code: string | null; name: string | null };
  placement: { id: string; code: string } | null;
  amountPaise: number;
  why: string;
  check: { eligible: boolean; text: string };
  approval: 'within_limit' | 'needs_ceo' | 'with_ceo';
  approvalText: string;
  state: 'due' | 'to_pay' | 'with_ceo' | 'failed' | 'processing';
  paymentId: string | null;
  paymentCode: string | null;
  jobSeekerId: string | null;
  placementId: string | null;
  daysOwed: number | null;
  since: string | null;
  /** NB-03 (5 Dec 2026): who receives a raised refund, and whether their payout details are ready. */
  owner?: { ownerType: 'job_seeker' | 'business'; ownerId: string } | null;
  details?: 'ok' | 'none' | 'waiting_48h' | 'flagged' | 'other_payer' | null;
  payableAt?: string | null;
  approvedDaysAgo?: number | null;
  /** P2-05: the raised refund's own status (approved / failed: only the CEO cancels it). */
  paymentStatus?: string | null;
}

/** Refunds are paid within 7 days of approval (FN-Refunds' rule line): "3 days left", "2 days late". */
export function daysLeftText(approvedDaysAgo: number | null | undefined): string | null {
  if (approvedDaysAgo === null || approvedDaysAgo === undefined) return null;
  const left = 7 - approvedDaysAgo;
  return left >= 0 ? `${left} day${left === 1 ? '' : 's'} left to pay` : `${-left} day${left === -1 ? '' : 's'} late`;
}

/** What stops a raised refund being paid today, in plain words (null when it can be paid). */
export function detailsText(r: Pick<RefundRow, 'details' | 'payableAt'>): string | null {
  if (r.details === 'none') return 'Waiting for bank details — send the payout details link';
  if (r.details === 'flagged') return 'Payout details flagged — sort it out on Payouts';
  if (r.details === 'waiting_48h') return 'Payout details changed — 48-hour wait';
  // Codex on #283: goes back to whoever paid by the payment-only link, not the job seeker.
  if (r.details === 'other_payer') return 'Goes back to the person who paid (not the job seeker) — no payout link for them in the app';
  return null;
}

export interface PayValues {
  utr: string;
  receiverNameShown: string;
  /** 5 Dec 2026: the day the money left the bank (yyyy-mm-dd, IST); the server defaults to today. */
  paidOn?: string;
}

/**
 * Approve (if not yet raised) and pay one refund with the existing endpoints:
 * POST /job-seekers/:id/refund or POST /placements/:id/refund raise it (every
 * rule and limit is checked there), then POST /finance/payouts/:id/pay records
 * the UTR. A business refund above Finance's limit is passed to the CEO by the
 * API instead — that comes back as `{ sentToCeo: true }`.
 */
export async function approveAndPay(row: Pick<RefundRow, 'state' | 'kind' | 'paymentId' | 'jobSeekerId' | 'placementId'>, pay: PayValues): Promise<{ sentToCeo: boolean; message?: string }> {
  let paymentId = row.paymentId;
  if (!paymentId) {
    try {
      const raised =
        row.kind === 'job_seeker'
          ? await api.post<{ id: string }>(`/job-seekers/${row.jobSeekerId}/refund`, {})
          : await api.post<{ id: string; message?: string; ceoApprovalReason?: string | null; status?: string }>(`/placements/${row.placementId}/refund`, {});
      paymentId = raised.id;
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && /sent to the CEO/i.test(e.message)) return { sentToCeo: true, message: e.message };
      throw e;
    }
  }
  await api.post(`/finance/payouts/${paymentId}/pay`, { utr: pay.utr, receiverNameShown: pay.receiverNameShown, paidOn: pay.paidOn || undefined });
  return { sentToCeo: false };
}

/**
 * FN-Refund "Reject": the refund is not owed, with the reason. Finance only
 * within its limits (the API refuses one above ₹15,000 or outside the rules).
 */
export function rejectRefund(ref: string, reason: string) {
  return api.post<{ ref: string; status: string }>(`/finance/refunds/${encodeURIComponent(ref)}/reject`, { reason });
}

/** Finance can always send a business refund to the CEO instead of approving it. */
export function sendToCeo(placementId: string, reason: string) {
  return api.post<{ message?: string }>(`/placements/${placementId}/refund`, { sendToCeo: true, reason });
}
