import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { payPageTokenFor, payPageTokenHash } from '../payment/pay-page-token';
import { CustomerPartnerService } from './customer-partner.service';
import { CustomerPaymentsService } from './customer-payments.service';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'ci_jwt_secret_testing_only_32_characters_minimum';
process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || 'https://app.laboura.test';

/** Customer app v3 (owner, 6 Dec 2026): Payments (every kind) and the partner's referrals and earnings. */
describe('CustomerPaymentsService and CustomerPartnerService', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const clock = { now: () => NOW };

  function pay(over: Record<string, unknown> = {}) {
    return {
      id: 'pay-1', code: 'PAY-00013', type: 'activation', status: 'succeeded', amount: 49900, expectedAmountPaise: null, method: 'upi_direct',
      paidAt: new Date('2026-12-03T18:00:00Z'), confirmedAt: new Date('2026-12-03T18:42:00Z'), updatedAt: NOW, bankUtr: '123456789012',
      gatewayReference: null, placementId: null, pageTokenHash: null, createdAt: new Date('2026-12-03T17:00:00Z'),
      ...over,
    };
  }

  const jobSeekerProfile = { id: 'p-1', accountId: 'acc-1', kind: 'job_seeker', role: 'self', jobSeekerId: 'js-1', businessId: null, branchId: null, referralId: null };
  const ownerProfile = { id: 'p-2', accountId: 'acc-1', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'bz-1', branchId: null, referralId: null };
  const partnerProfile = { id: 'p-3', accountId: 'acc-1', kind: 'referral', role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: 'rf-1' };

  function setup(opts: { profile?: Record<string, unknown>; payments?: Array<Record<string, unknown>>; payout?: Record<string, unknown> | null; people?: unknown[]; leads?: unknown[] } = {}) {
    const prisma = {
      payment: { findMany: jest.fn(async () => opts.payments ?? []) },
      payoutAccount: { findFirst: jest.fn(async () => (opts.payout === undefined ? null : opts.payout)) },
      jobSeeker: { findMany: jest.fn(async () => opts.people ?? []) },
      customerReferralLead: { findMany: jest.fn(async () => opts.leads ?? []) },
    };
    const profile = opts.profile ?? jobSeekerProfile;
    const scope = {
      profile: jest.fn(async () => profile),
      assertBusinessOwner: jest.fn((p: { role: string; branchId: string | null }) => {
        if (p.role !== 'owner' || p.branchId) throw new CustomerApiError(403, 'NOT_ALLOWED', 'Only the business owner can do this');
      }),
    };
    const payments = new CustomerPaymentsService(prisma as never, clock as never, scope as never);
    const pricing = { current: jest.fn(async () => ({ referralPayoutPaise: 15000 })) };
    const partners = new CustomerPartnerService(prisma as never, clock as never, scope as never, pricing as never, payments);
    return { payments, partners, prisma, scope };
  }

  describe('payments', () => {
    it('a job seeker sees his ₹499 with a receipt link and the last 4 of the reference, and his refund', async () => {
      const { payments, prisma } = setup({
        payments: [pay(), pay({ id: 'pay-2', type: 'refund', status: 'approved', amount: 49900, bankUtr: null })],
        payout: { method: 'upi', maskedValue: 'ra••••@okicici', activeFrom: new Date('2026-12-01T00:00:00Z') },
      });
      const out = await payments.payments('acc-1', 'p-1');
      expect(prisma.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { jobSeekerId: 'js-1', type: { in: ['activation', 'reactivation', 'activation_balance', 'refund'] } } }));
      expect(out.due).toEqual([]);
      expect(out.paid).toHaveLength(1);
      expect(out.paid[0]).toMatchObject({ kind: 'job_seeker_fee', amountPaise: 49900, referenceLast4: '9012', invoiceUrl: null });
      expect(out.paid[0].receiptUrl).toContain('/payments/pay-1/receipt?token=');
      expect(out.refunds).toEqual([{ id: 'pay-2', amountPaise: 49900, status: 'approved', paidAt: null, referenceLast4: null }]);
      expect(out.payoutDetails).toMatchObject({ type: 'upi', masked: 'ra••••@okicici' });
    });

    it('a pending request is due, with its pay-page token only when the page has one', async () => {
      const { payments } = setup({
        payments: [
          pay({ id: 'pay-a', status: 'pending', expectedAmountPaise: 49900, pageTokenHash: payPageTokenHash(payPageTokenFor('pay-a')) }),
          pay({ id: 'pay-b', status: 'pending', pageTokenHash: null }),
        ],
      });
      const out = await payments.payments('acc-1', 'p-1');
      expect(out.due).toEqual([
        { id: 'pay-a', kind: 'job_seeker_fee', amountPaise: 49900, label: 'PAY-00013', payPageToken: payPageTokenFor('pay-a'), checking: false },
        { id: 'pay-b', kind: 'job_seeker_fee', amountPaise: 49900, label: 'PAY-00013', payPageToken: null, checking: false },
      ]);
    });

    it('a business owner sees fees with the invoice copy for a placement fee; a business refund only', async () => {
      const { payments, prisma } = setup({
        profile: ownerProfile,
        payments: [
          pay({ id: 'f-1', type: 'first_hire_fee' }),
          pay({ id: 'f-2', type: 'placement_fee', placementId: 'pl-1', amount: 270000 }),
        ],
      });
      const out = await payments.payments('acc-1', 'p-2');
      const where = (prisma.payment.findMany.mock.calls[0] as unknown as [{ where: unknown }])[0].where;
      expect(where).toEqual({
        OR: [
          { businessId: 'bz-1', type: { in: ['first_hire_fee', 'placement_fee', 'guarantee_upgrade', 'replacement_upgrade', 'position_fee'] } },
          { placement: { businessId: 'bz-1' }, type: { in: ['first_hire_fee', 'placement_fee', 'guarantee_upgrade', 'replacement_upgrade', 'position_fee'] } },
          { businessId: 'bz-1', type: 'refund', jobSeekerId: null },
        ],
      });
      expect(out.paid.map((p) => p.kind)).toEqual(['first_hire', 'placement_fee']);
      expect(out.paid[0].invoiceUrl).toBeNull();
      expect(out.paid[1].invoiceUrl).toContain('/placements/pl-1/invoice/copy?token=');
    });

    it('a business manager (not the owner) is refused', async () => {
      const { payments, prisma } = setup({ profile: { ...ownerProfile, role: 'manager' } });
      await expect(payments.payments('acc-1', 'p-2')).rejects.toMatchObject({ status: 403 });
      expect(prisma.payment.findMany).not.toHaveBeenCalled();
    });
  });

  describe('partner', () => {
    const person = (over: Record<string, unknown>) => ({
      id: 'js-1', name: 'Ravi Kumar', status: 'active', createdAt: new Date('2026-12-01T00:00:00Z'), paymentReceivedAt: null, interviews: [], placements: [], ...over,
    });

    it('referrals: a step for each person (first names only), leads in the same list, earning when joined, newest first', async () => {
      const { partners, scope } = setup({
        profile: partnerProfile,
        people: [
          person({ id: 'js-1', createdAt: new Date('2026-12-05T00:00:00Z') }),
          person({ id: 'js-2', name: 'Suma Devi', paymentReceivedAt: NOW, createdAt: new Date('2026-12-04T00:00:00Z') }),
          person({ id: 'js-3', name: 'Mani R', paymentReceivedAt: NOW, interviews: [{ id: 'iv-1' }], createdAt: new Date('2026-12-03T00:00:00Z') }),
          person({ id: 'js-4', name: 'Raju', placements: [{ joinedDate: new Date('2026-12-02T00:00:00Z') }], createdAt: new Date('2026-12-02T00:00:00Z') }),
          person({ id: 'js-5', name: 'Kiran', status: 'refunded', createdAt: new Date('2026-12-01T00:00:00Z') }),
        ],
        leads: [{ id: 'ld-1', name: 'Anil Kumar', kind: 'job_seeker', status: 'new', createdAt: new Date('2026-12-06T00:00:00Z') }],
        payments: [{ jobSeekerId: 'js-4', amount: 15000, status: 'completed', paidAt: NOW, bankUtr: '999988887777', gatewayReference: null }],
      });
      const rows = await partners.referrals('acc-1', 'p-3');
      expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-3', 'referral');
      expect(rows.map((r) => [r.firstName, r.stage])).toEqual([
        ['Anil', 'lead_sent'], ['Ravi', 'registered'], ['Suma', 'paid'], ['Mani', 'interview'], ['Raju', 'joined'], ['Kiran', 'not_joined'],
      ]);
      expect(rows[4].earning).toEqual({ amountPaise: 15000, status: 'paid', paidAt: NOW, referenceLast4: '7777' });
      expect(rows[1].next).toBe('waiting_for_payment');
      expect(JSON.stringify(rows)).not.toMatch(/Kumar|Devi/);
    });

    it('earnings: due, approved and paid this year, a line per person, payout details and the 48-hour wait', async () => {
      const { partners } = setup({
        profile: partnerProfile,
        payments: [
          { amount: 15000, status: 'pending', paidAt: null, createdAt: NOW, bankUtr: null, gatewayReference: null, jobSeeker: { name: 'Ravi Kumar' }, placement: { joinedDate: new Date('2026-12-02T00:00:00Z') } },
          { amount: 15000, status: 'approved', paidAt: null, createdAt: NOW, bankUtr: null, gatewayReference: null, jobSeeker: { name: 'Suma' }, placement: null },
          { amount: 15000, status: 'completed', paidAt: new Date('2026-11-10T00:00:00Z'), createdAt: NOW, bankUtr: '111122223333', gatewayReference: null, jobSeeker: { name: 'Mani' }, placement: null },
          // Last financial year: not in "this year".
          { amount: 20000, status: 'completed', paidAt: new Date('2026-03-10T00:00:00Z'), createdAt: NOW, bankUtr: '444455556666', gatewayReference: null, jobSeeker: { name: 'Old' }, placement: null },
        ],
        payout: { method: 'upi', maskedValue: 'su••@ybl', activeFrom: new Date(NOW.getTime() + 24 * 60 * 60 * 1000) },
      });
      const out = await partners.earnings('acc-1', 'p-3');
      expect(out).toMatchObject({ rewardPaise: 15000, duePaise: 15000, approvedPaise: 15000, paidThisYearPaise: 15000 });
      expect(out.lines[0]).toEqual({ firstName: 'Ravi', joinedOn: new Date('2026-12-02T00:00:00Z'), amountPaise: 15000, status: 'due', paidAt: null, referenceLast4: null });
      expect(out.lines[2]).toMatchObject({ status: 'paid', referenceLast4: '3333' });
      expect(out.payoutDetails).toEqual({ type: 'upi', masked: 'su••@ybl' });
      expect(out.changePendingUntil).toEqual(new Date(NOW.getTime() + 24 * 60 * 60 * 1000));
    });

    it('a payout the bank refused stays on Earnings and My people as failed, with its amount, counted once (21 Dec 2026)', async () => {
      const { partners, prisma } = setup({
        profile: partnerProfile,
        payments: [
          { jobSeekerId: 'js-4', amount: 15000, status: 'failed', paidAt: null, createdAt: NOW, bankUtr: null, gatewayReference: null, jobSeeker: { name: 'Imran Khan' }, placement: { joinedDate: new Date('2026-12-02T00:00:00Z') } },
          { jobSeekerId: 'js-5', amount: 15000, status: 'pending', paidAt: null, createdAt: NOW, bankUtr: null, gatewayReference: null, jobSeeker: { name: 'Ravi' }, placement: null },
        ],
        people: [person({ id: 'js-4', name: 'Imran Khan', placements: [{ joinedDate: new Date('2026-12-02T00:00:00Z') }] })],
      });
      const out = await partners.earnings('acc-1', 'p-3');
      // Failed is its own figure: not "due", not "on the way", not lost.
      expect(out).toMatchObject({ duePaise: 15000, approvedPaise: 0, failedPaise: 15000, paidThisYearPaise: 0 });
      expect(out.lines[0]).toMatchObject({ firstName: 'Imran', amountPaise: 15000, status: 'failed', paidAt: null, referenceLast4: null });
      // Only payouts that will never be paid are left out; a failed one is asked for.
      const where = (prisma.payment.findMany.mock.calls[0] as unknown as [{ where: { status: { notIn: string[] } } }])[0].where;
      expect(where.status.notIn).not.toContain('failed');
      const rows = await partners.referrals('acc-1', 'p-3');
      expect(rows[0]).toMatchObject({ firstName: 'Imran', stage: 'joined', earning: { amountPaise: 15000, status: 'failed', paidAt: null, referenceLast4: null } });
    });
  });
});
