import { CustomerPaymentsService } from './customer-payments.service';
import { payPageTokenFor, payPageTokenHash } from '../payment/pay-page-token';

/**
 * 21 Dec 2026 (job seeker scenario test, problem 5): a ₹499 he says he paid (UPI reference typed, or the
 * "I have paid" tap in the last 24 hours) is marked `checking`, so the app shows "Checking your payment"
 * instead of a Pay button. It stays in `due` until the bank confirms (a claim is never proof).
 */
describe('Payments: a due ₹499 he says he paid is "checking"', () => {
  const now = new Date('2026-12-21T06:00:00.000Z');
  const HOUR = 60 * 60 * 1000;
  const row = (over: Record<string, unknown>) => ({
    id: 'pay-1', code: 'PAY-00001', type: 'activation', status: 'pending', amount: 49900, expectedAmountPaise: 49900, method: 'upi_direct',
    paidAt: null, confirmedAt: null, updatedAt: now, bankUtr: null, gatewayReference: null, placementId: null,
    pageTokenHash: payPageTokenHash(payPageTokenFor('pay-1')), createdAt: now, payerUtrHint: null, payerSaidPaidAt: null, ...over,
  });
  const profile = { id: 'p1', accountId: 'a1', kind: 'job_seeker' as const, role: 'self', jobSeekerId: 'js1', businessId: null, branchId: null, referralId: null };

  function service(rows: Array<Record<string, unknown>>) {
    const prisma = {
      payment: { findMany: jest.fn().mockResolvedValue(rows) },
      payoutAccount: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    return new CustomerPaymentsService(prisma as never, { now: () => now } as never, { profile: jest.fn().mockResolvedValue(profile) } as never);
  }

  beforeAll(() => {
    process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL ?? 'https://app.example.test';
  });

  it('nothing said: due with a Pay button', async () => {
    const view = await service([row({})]).payments('a1', 'p1');
    expect(view.due).toEqual([expect.objectContaining({ id: 'pay-1', amountPaise: 49900, checking: false })]);
  });

  it('"I have paid" 2 hours ago: checking; 25 hours ago: due again', async () => {
    expect((await service([row({ payerSaidPaidAt: new Date(now.getTime() - 2 * HOUR) })]).payments('a1', 'p1')).due[0]).toMatchObject({ checking: true });
    expect((await service([row({ payerSaidPaidAt: new Date(now.getTime() - 25 * HOUR) })]).payments('a1', 'p1')).due[0]).toMatchObject({ checking: false });
  });

  it('a typed UPI reference: checking (any time), and the reference itself is never sent', async () => {
    const view = await service([row({ payerUtrHint: '123456789012' })]).payments('a1', 'p1');
    expect(view.due[0]).toMatchObject({ checking: true });
    expect(JSON.stringify(view)).not.toContain('123456789012');
  });
});
