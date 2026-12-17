import { PrismaService } from '../../common/prisma/prisma.service';
import { firstHireChoice, type PricingNow } from './first-hire-choice';

/** Owner, 18 Dec 2026: nothing is picked for the business; the page shows both plans until a plan is picked on purpose. */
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

  it('the silent default (₹499, never picked) is not a choice', async () => {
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
});
