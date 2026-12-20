import { PrismaService } from '../../common/prisma/prisma.service';
import { firstHireChoice, type PricingNow } from './first-hire-choice';

/** The plan a business has (the default ₹499 until its agent sets one; owner, 19 Dec 2026), and whether it was set on purpose. */
describe('firstHireChoice', () => {
  const policy: PricingNow = {
    placementFeePercent: 15, gstPercent: 0, firstHireFeePaise: 49900, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2,
    replacementWindowDays: 60, replacementSearchDays: 15, maxFreeReplacements: 2,
  };
  const prismaWith = (business: unknown, first: unknown = null, agreement: unknown = null) => ({
    business: { findUnique: jest.fn().mockResolvedValue(business) },
    placement: { findFirst: jest.fn().mockResolvedValue(first) },
    businessAgreement: { findFirst: jest.fn().mockResolvedValue(agreement) },
  }) as unknown as PrismaService;

  it('the default (₹499, never set) is the plan, marked as not set on purpose', async () => {
    const choice = await firstHireChoice(prismaWith({ firstHirePlan: 'starter', firstHirePlanChangedAt: null, firstHireFeePaise: null }), policy, 'b1');
    expect(choice).toMatchObject({ plan: 'starter', chosen: false, locked: false, feePaise: 49900, percent: 15, guaranteeDays: 60, freeReplacements: 2, refundDays: 15 });
  });

  it('a plan picked on purpose is chosen; the signed agreement\'s numbers win over Settings', async () => {
    const choice = await firstHireChoice(
      prismaWith({ firstHirePlan: 'guarantee', firstHirePlanChangedAt: new Date(), firstHireFeePaise: 49900 }, null, { feePercent: 12, gstPercent: 18 }),
      policy, 'b1',
    );
    expect(choice).toMatchObject({ plan: 'guarantee', chosen: true, percent: 12, gstPercent: 18 });
  });

  it('once the first person is selected the plan is that placement\'s and is locked', async () => {
    const choice = await firstHireChoice(prismaWith({ firstHirePlan: 'starter', firstHirePlanChangedAt: null, firstHireFeePaise: null }, { id: 'p1', firstHirePlan: 'guarantee' }), policy, 'b1');
    expect(choice).toMatchObject({ plan: 'guarantee', chosen: true, locked: true });
  });

  it('the third plan is read as itself, never as the ₹499 default', async () => {
    const choice = await firstHireChoice(prismaWith({ firstHirePlan: 'full_at_selection', firstHirePlanChangedAt: new Date(), firstHireFeePaise: null }), policy, 'b1');
    expect(choice).toMatchObject({ plan: 'full_at_selection', chosen: true, locked: false });
    const locked = await firstHireChoice(prismaWith({ firstHirePlan: 'starter', firstHirePlanChangedAt: null, firstHireFeePaise: null }, { id: 'p1', firstHirePlan: 'full_at_selection' }), policy, 'b1');
    expect(locked).toMatchObject({ plan: 'full_at_selection', locked: true });
  });
});
