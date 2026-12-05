import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RefundDetail from '../FN-Refund';
import MatchPayment from '../FN-Match';
import { flagEvidence } from './flags';

/** Finance phase-2 test fixes (5 Dec 2026). */
const NOW = new Date('2026-12-05T09:30:00Z');
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 0, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [], 'GET /finance/refunds': { rows: [], summary: {} } };
const ref = 'pay-40b2613e-0000-4000-8000-000000000001';
const row = {
  ref, kind: 'job_seeker', subject: { id: 'j6', code: 'JS-00006', name: 'Ravi' }, placement: null, amountPaise: 49900, why: 'refund requested by the job seeker (id not verified)',
  check: { eligible: true, text: 'Approved · ready to pay' }, approval: 'within_limit', approvalText: 'Approved', state: 'to_pay', paymentId: '40b2613e-0000-4000-8000-000000000001', paymentCode: 'PAY-00018',
  jobSeekerId: 'j6', placementId: null, daysOwed: null, since: '2026-12-05T05:00:00Z', owner: { ownerType: 'job_seeker', ownerId: 'j6' }, details: 'ok', approvedDaysAgo: 0, paymentStatus: 'approved',
};
const detail = { ref, kind: 'job_seeker', row, decided: { status: 'approved', paidAt: null, utr: null, approvedAt: '2026-12-05T05:00:00Z' }, jobSeeker: { id: 'j6', code: 'JS-00006', name: 'Ravi', status: 'paid_waiting_id' }, why: 'Refund requested', amountPaise: 49900, checks: [], payTo: { method: 'upi', masked: 'r***@okaxis', verifiedName: 'Ravi', status: 'verified' }, withinLimit: true, limitPaise: 1500000 };

describe('P2-05: an approved refund — Finance asks the CEO to cancel (no Reject)', () => {
  it('Finance sees "Ask the CEO to cancel" and sends the reason', async () => {
    const api = mockApi({ ...common, [`GET /finance/refunds/${ref}`]: detail, [`POST /finance/refunds/${ref}/ask-ceo-cancel`]: { ref, status: 'pending', withCeo: true } });
    signInAs('finance');
    renderScreen(<RefundDetail />, { portal: 'finance', path: `/finance/refunds/${ref}`, route: '/finance/refunds/:id', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Ask the CEO to cancel' }));
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    await userEvent.type(screen.getByLabelText(/Why it should be cancelled/), 'Raised by mistake');
    await userEvent.click(screen.getByRole('button', { name: 'Send to the CEO' }));
    await waitFor(() => expect(api.calls(`POST /finance/refunds/${ref}/ask-ceo-cancel`)[0]?.body).toEqual({ reason: 'Raised by mistake' }));
  });

  it('a refund not approved yet keeps Reject for Finance', async () => {
    mockApi({ ...common, [`GET /finance/refunds/${ref}`]: { ...detail, row: { ...row, paymentStatus: 'pending' } } });
    signInAs('finance');
    renderScreen(<RefundDetail />, { portal: 'finance', path: `/finance/refunds/${ref}`, route: '/finance/refunds/:id', now: NOW });
    expect(await screen.findByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask the CEO to cancel' })).toBeNull();
  });
});

describe('P2-13: a voided credit on Match', () => {
  it('shows the UTR as typed and why, not VOID-…', async () => {
    mockApi({ ...common, 'GET /finance/bank-credits/c1/matches': { credit: { id: 'c1', utr: '534912050003', voidReason: 'TEST line not on the statement', amountPaise: 60000, at: '2026-12-05T05:00:00Z', payerName: null, payerVpaMasked: null, remark: null, status: 'void', returnedUtr: null }, candidates: [] } });
    signInAs('finance');
    renderScreen(<MatchPayment />, { portal: 'finance', path: '/finance/money-in/match?credit=c1', now: NOW });
    expect(await screen.findByText('Voided (not on the statement)')).toBeInTheDocument();
    expect(screen.queryByText(/VOID-/)).toBeNull();
  });
});

describe('P2-10: flag evidence in rupees and plain words', () => {
  it('never shows paise', () => {
    expect(flagEvidence({ reason: 'amount_mismatch', amountPaise: 60000, expectedAmountPaise: 49900, shortByPaise: 0, bankUtr: '431212008877' })).toBe('amount does not match · received ₹600 · owed ₹499 · ₹101 more');
    expect(flagEvidence({ reason: 'short_possible_tds', shortByPaise: 9900 })).toBe('less than owed (TDS?) · ₹99 less');
    expect(flagEvidence({ reason: 'no_reference', amountPaise: 49900 })).not.toMatch(/paise/);
  });
});

describe('C2-01 / C2-02: CEO Money out', () => {
  it('shows the PAY- code, the same status words as Finance, and lets the CEO cancel an approved refund', async () => {
    const { default: PaymentsOut } = await import('../../ceo/C-Payments-Out');
    const row = (over: Record<string, unknown>) => ({ id: 'p1', code: 'PAY-00018', type: 'refund', amountPaise: 49900, status: 'approved', withCeo: false, approvedBy: null, paidAt: null, utr: null, to: { id: 'j1', code: 'JS-00006', name: 'Ravi' }, toKind: 'job_seeker', placement: null, ceoApprovalReason: null, payState: 'no_details', ...over });
    const api = mockApi({
      ...common,
      'GET /ceo/payments/out': { rows: [row({})], total: 1, page: 1, pageSize: 50, summary: { refundsPaidPaise: 0, refundsWithCeoPaise: 0, refundsWithCeoCount: 0, referralDuePaise: 0, referralDueCount: 0, rewardDuePaise: 0, rewardDueCount: 0, failedCount: 0 } },
      'POST /finance/refunds/pay-p1/reject': { ref: 'pay-p1', status: 'rejected' },
    });
    signInAs('ceo');
    renderScreen(<PaymentsOut />, { portal: 'ceo', path: '/ceo/payments/out', now: NOW });
    expect(await screen.findByText('PAY-00018')).toBeInTheDocument();
    expect(screen.getByText('Approved · waiting for bank details')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ravi · JS-00006' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel this refund' }));
    await userEvent.type(screen.getByRole('textbox'), 'Raised by mistake in testing');
    const confirm = screen.getAllByRole('button', { name: /Cancel refund PAY-00018|Confirm|Cancel this refund/ }).pop()!;
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /finance/refunds/pay-p1/reject')[0]?.body).toEqual({ reason: 'Raised by mistake in testing' }));
  });
});
