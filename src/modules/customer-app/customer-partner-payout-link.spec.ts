import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerRequestsService } from './customer-requests.service';

process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || 'https://app.laboura.test';

/**
 * Customer app v3 (owner, 6 Dec 2026): a referral partner changes his UPI ID or bank account from
 * the app (the payout-details link, with its code and 48-hour wait), once his ID check passed.
 * Partner test (21 Dec 2026): opening the change page needs a fresh step-up `payout_details` (the PIN
 * in PIN sign-in, a code otherwise), and a waiting change can be cancelled with the same step-up.
 */
describe('CustomerRequestsService.issueLink payout_details for a partner', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');

  function setup(identity: { status: string } | null, opts: { stepUp?: boolean; pending?: boolean } = {}) {
    const prisma = {
      customerAccount: { findUniqueOrThrow: jest.fn(async () => ({ status: 'active', language: 'en' })) },
      publicLink: { count: jest.fn(async () => 0) },
      referralIdentityVerification: { findFirst: jest.fn(async () => identity) },
    };
    const profile = { id: 'p-3', accountId: 'acc-1', kind: 'referral', role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: 'rf-1' };
    const scope = { profile: jest.fn(async () => profile), assertBusinessOwner: jest.fn() };
    const payouts = {
      createPageLinkForCustomer: jest.fn(async () => ({ token: 'tok-1', expiresAt: new Date(NOW.getTime() + 3_600_000) })),
      pendingChange: jest.fn(async () => (opts.pending === false ? null : { id: 'pa-new' })),
      cancelPendingChange: jest.fn(async () => ({ cancelled: true, payoutDetails: { type: 'upi', masked: 'ol••@ybl' }, activeFrom: NOW })),
    };
    const signIn = {
      consumeStepUp: jest.fn(async () => {
        if (opts.stepUp === false) throw new CustomerApiError(403, 'STEP_UP_REQUIRED', 'Confirm with your PIN', { purpose: 'payout_details' });
      }),
    };
    const service = new CustomerRequestsService(
      prisma as never, { now: () => NOW } as never, scope as never, {} as never, {} as never, {} as never, {} as never, signIn as never, {} as never, {} as never, {} as never, payouts as never,
    );
    return { service, payouts, signIn };
  }

  it('a verified partner gets a payout-details link for his own record, after a fresh step-up', async () => {
    const { service, payouts, signIn } = setup({ status: 'verified' });
    const out = await service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' }, 'sess-1');
    expect(signIn.consumeStepUp).toHaveBeenCalledWith('sess-1', 'payout_details');
    expect(payouts.createPageLinkForCustomer).toHaveBeenCalledWith('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(out).toMatchObject({ purpose: 'payout_details' });
    expect(out.url).toContain('tok-1');
  });

  it('someone holding his unlocked phone, without the PIN (no fresh step-up): 403 STEP_UP_REQUIRED, no link', async () => {
    const { service, payouts } = setup({ status: 'verified' }, { stepUp: false });
    await expect(service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' }, 'sess-1')).rejects.toMatchObject({ response: { code: 'STEP_UP_REQUIRED' } });
    expect(payouts.createPageLinkForCustomer).not.toHaveBeenCalled();
    // No session to check against: refused too.
    await expect(service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' })).rejects.toMatchObject({ response: { code: 'STEP_UP_REQUIRED' } });
  });

  it('a partner whose ID check has not passed adds them in his own steps (400), and his step-up is not used up', async () => {
    const { service, payouts, signIn } = setup({ status: 'pending' });
    await expect(service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' }, 'sess-1')).rejects.toBeInstanceOf(CustomerApiError);
    expect(payouts.createPageLinkForCustomer).not.toHaveBeenCalled();
    expect(signIn.consumeStepUp).not.toHaveBeenCalled();
  });

  it('cancelling a waiting change: the step-up, then the old details come back', async () => {
    const { service, payouts, signIn } = setup({ status: 'verified' });
    const out = await service.cancelPayoutChange('acc-1', 'sess-1', 'p-3');
    expect(signIn.consumeStepUp).toHaveBeenCalledWith('sess-1', 'payout_details');
    expect(payouts.cancelPendingChange).toHaveBeenCalledWith('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(out).toMatchObject({ cancelled: true, payoutDetails: { masked: 'ol••@ybl' } });
  });

  it('nothing waiting: 409, and the step-up is not used up', async () => {
    const { service, payouts, signIn } = setup({ status: 'verified' }, { pending: false });
    await expect(service.cancelPayoutChange('acc-1', 'sess-1', 'p-3')).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
    expect(signIn.consumeStepUp).not.toHaveBeenCalled();
    expect(payouts.cancelPendingChange).not.toHaveBeenCalled();
  });

  it('without the step-up the change is not cancelled', async () => {
    const { service, payouts } = setup({ status: 'verified' }, { stepUp: false });
    await expect(service.cancelPayoutChange('acc-1', 'sess-1', 'p-3')).rejects.toMatchObject({ response: { code: 'STEP_UP_REQUIRED' } });
    expect(payouts.cancelPendingChange).not.toHaveBeenCalled();
  });
});
