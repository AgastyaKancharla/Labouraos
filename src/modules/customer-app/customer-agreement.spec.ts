import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { isValidLegalCopyToken } from '../legal/legal-copy-link';
import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';
import { CustomerAgreementService } from './customer-agreement.service';

/** "My agreement" for the business owner (owner, 7 Dec 2026). */
describe('CustomerAgreementService', () => {
  const NOW = new Date('2026-12-07T06:00:00.000Z');
  const SIGNED = new Date('2026-12-02T05:00:00.000Z');
  const owner = { id: 'p-1', accountId: 'acc-1', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'b-1', branchId: null, referralId: null };
  // Today's Settings differ from what he signed: the frozen numbers must win.
  const original = { secret: process.env.JWT_SECRET, url: process.env.PUBLIC_APP_URL };
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';
    process.env.PUBLIC_APP_URL = 'https://app.laboura.com';
  });
  afterAll(() => {
    if (original.secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original.secret;
    if (original.url === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = original.url;
  });
  const policy = { ...SEEDED_PRICING_POLICY, placementFeePercent: 20, gstPercent: 18, noBypassMonths: 24, noBypassPenaltyPercent: 80, firstHireFeePaise: 99900 };

  function setup(opts: { profile?: Record<string, unknown>; agreement?: Record<string, unknown> | null; business?: Record<string, unknown>; acceptanceId?: string | null } = {}) {
    const prisma = {
      businessAgreement: {
        findFirst: jest.fn().mockResolvedValue(opts.agreement === undefined
          ? { version: '1.4', signedAt: SIGNED, feePercent: 15, gstPercent: 0, noBypassMonths: 12, noBypassPenaltyPercent: 50 }
          : opts.agreement),
      },
      business: { findUniqueOrThrow: jest.fn().mockResolvedValue({ firstHireRequired: true, firstHireFeePaise: 49900, ...opts.business }) },
    };
    const scope = {
      profile: jest.fn().mockResolvedValue({ ...owner, ...opts.profile }),
      assertBusinessOwner: CustomerScopeService.prototype.assertBusinessOwner,
    };
    const legal = { latestAcceptanceId: jest.fn().mockResolvedValue(opts.acceptanceId === undefined ? 'acc-legal-1' : opts.acceptanceId) };
    const service = new CustomerAgreementService(prisma as never, scope as never, { now: () => NOW } as never, { current: jest.fn().mockResolvedValue(policy) } as never, legal as never);
    return { service, prisma, scope, legal };
  }

  async function errorOf(promise: Promise<unknown>) {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(CustomerApiError);
      return { status: (error as CustomerApiError).getStatus(), ...((error as CustomerApiError).getResponse() as Record<string, unknown>) };
    }
    throw new Error('expected an error');
  }

  it('the owner gets the date, version, the numbers frozen on his agreement and a signed expiring link to his copy', async () => {
    const { service, scope, legal, prisma } = setup();
    const out = await service.agreement('acc-1', 'p-1');
    expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-1', 'business');
    expect(prisma.businessAgreement.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { businessId: 'b-1' } }));
    expect(legal.latestAcceptanceId).toHaveBeenCalledWith('business', 'b-1', 'business_agreement');
    expect(out).toMatchObject({
      signedAt: SIGNED,
      version: '1.4',
      summary: {
        firstHireFeePaise: 49900,
        placementFeePercent: 15,
        gstPercent: 0,
        bypassMonths: 12,
        bypassPenaltyPercent: 50,
        guaranteeDays: policy.replacementWindowDays,
        freeReplacements: policy.maxFreeReplacements,
        replacementRefundDays: policy.replacementSearchDays,
        claimReportDays: policy.claimReportDays,
      },
    });
    const url = new URL(out.signedCopyUrl!);
    expect(url.origin).toBe('https://app.laboura.com');
    expect(url.pathname).toBe('/legal/copy/acc-legal-1');
    expect(isValidLegalCopyToken('acc-legal-1', url.searchParams.get('token'), NOW)).toBe(true);
    // It expires (7 days).
    expect(isValidLegalCopyToken('acc-legal-1', url.searchParams.get('token'), new Date(NOW.getTime() + 8 * 86_400_000))).toBe(false);
  });

  it('an agreement before the ₹499 first hire has none; no acceptance record means no copy link', async () => {
    const { service } = setup({ business: { firstHireRequired: false, firstHireFeePaise: null }, acceptanceId: null });
    const out = await service.agreement('acc-1', 'p-1');
    expect(out.summary?.firstHireFeePaise).toBeNull();
    expect(out.signedCopyUrl).toBeNull();
  });

  it('not signed yet: nothing to show', async () => {
    const { service } = setup({ agreement: null });
    await expect(service.agreement('acc-1', 'p-1')).resolves.toEqual({ signedAt: null, version: null, summary: null, signedCopyUrl: null });
  });

  it('a manager or a branch profile of the business is refused (403 NOT_ALLOWED) and nothing is read', async () => {
    for (const profile of [{ role: 'manager' }, { role: 'supervisor' }, { branchId: 'br-1' }]) {
      const { service, prisma } = setup({ profile });
      await expect(errorOf(service.agreement('acc-1', 'p-1'))).resolves.toMatchObject({ status: 403, code: 'NOT_ALLOWED' });
      expect(prisma.businessAgreement.findFirst).not.toHaveBeenCalled();
    }
  });

  it('a job seeker or partner profile is refused by the scope (business profiles only)', async () => {
    const { service, scope } = setup();
    scope.profile.mockRejectedValueOnce(new CustomerApiError(400, 'PROFILE_KIND_MISMATCH', 'This is for a business profile'));
    await expect(errorOf(service.agreement('acc-1', 'p-js'))).resolves.toMatchObject({ status: 400, code: 'PROFILE_KIND_MISMATCH' });
  });
});
