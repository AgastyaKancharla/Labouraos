import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerRequestsService } from './customer-requests.service';

process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || 'https://app.laboura.test';

/**
 * Customer app v3 (owner, 6 Dec 2026): a referral partner changes his UPI ID or bank account from
 * the app (the payout-details link, with its code and 48-hour wait), once his ID check passed.
 */
describe('CustomerRequestsService.issueLink payout_details for a partner', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');

  function setup(identity: { status: string } | null) {
    const prisma = {
      customerAccount: { findUniqueOrThrow: jest.fn(async () => ({ status: 'active', language: 'en' })) },
      publicLink: { count: jest.fn(async () => 0) },
      referralIdentityVerification: { findFirst: jest.fn(async () => identity) },
    };
    const profile = { id: 'p-3', accountId: 'acc-1', kind: 'referral', role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: 'rf-1' };
    const scope = { profile: jest.fn(async () => profile), assertBusinessOwner: jest.fn() };
    const payouts = { createPageLinkForCustomer: jest.fn(async () => ({ token: 'tok-1', expiresAt: new Date(NOW.getTime() + 3_600_000) })) };
    const service = new CustomerRequestsService(
      prisma as never, { now: () => NOW } as never, scope as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, payouts as never,
    );
    return { service, payouts };
  }

  it('a verified partner gets a payout-details link for his own record', async () => {
    const { service, payouts } = setup({ status: 'verified' });
    const out = await service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' });
    expect(payouts.createPageLinkForCustomer).toHaveBeenCalledWith('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(out).toMatchObject({ purpose: 'payout_details' });
    expect(out.url).toContain('tok-1');
  });

  it('a partner whose ID check has not passed adds them in his own steps (400)', async () => {
    const { service, payouts } = setup({ status: 'pending' });
    await expect(service.issueLink('acc-1', 'p-3', { purpose: 'payout_details' })).rejects.toBeInstanceOf(CustomerApiError);
    expect(payouts.createPageLinkForCustomer).not.toHaveBeenCalled();
  });
});
