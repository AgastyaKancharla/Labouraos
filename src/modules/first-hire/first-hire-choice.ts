import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { isFirstHirePlan, type FirstHirePlan } from './first-hire.rules';

/**
 * Owner, 18 Dec 2026: "when they open the payment link, it should not be just 499 automatically done. We should give the
 * choice there, showing that 499 what happens, this one what happens." The business itself picks, on its own link (the
 * ₹499 pay page and the one-link journey), between:
 * - "starter": ₹499 fills the first vacancy, nothing more (no replacement, no guarantee);
 * - "guarantee": the percentage of the first month's salary with the guarantee (free replacements, refund).
 * Nothing is picked for him: until he chooses on this link the page shows the two plans and no way to pay.
 * The ₹499 is paid now with either plan (agreement 1.3); with the guarantee it counts toward the percentage.
 * Every later hire is the percentage. Plain functions so the pay page (payment module) and the journey share them.
 */

export interface PricingNow {
  placementFeePercent: number;
  gstPercent: number;
  firstHireFeePaise: number;
  firstHireRefundDays: number;
  firstHireRefundTurnDowns: number;
  replacementWindowDays: number;
  replacementSearchDays: number;
  maxFreeReplacements: number;
}

export interface FirstHireChoice {
  plan: FirstHirePlan;
  /** A plan was picked on purpose (on a link, or by his agent with him): the page may show the way to pay. */
  chosen: boolean;
  /** The first person is already selected: the plan can no longer change here. */
  locked: boolean;
  feePaise: number;
  percent: number;
  gstPercent: number;
  refundDays: number;
  refundTurnDowns: number;
  guaranteeDays: number;
  replacementSearchDays: number;
  freeReplacements: number;
}

const FIRST_PLACEMENT_WHERE = (businessId: string) => ({ businessId, status: { not: 'cancelled' }, replacementNumber: 0 });

/** What the two plans are for this business, and whether a plan was picked on purpose (never the silent default). */
export async function firstHireChoice(
  prisma: PrismaService,
  policy: PricingNow,
  businessId: string,
): Promise<FirstHireChoice | null> {
  const [business, first, agreement] = await Promise.all([
    prisma.business.findUnique({ where: { id: businessId }, select: { firstHirePlan: true, firstHirePlanChangedAt: true, firstHireFeePaise: true } }),
    prisma.placement.findFirst({ where: FIRST_PLACEMENT_WHERE(businessId), select: { id: true, firstHirePlan: true } }),
    prisma.businessAgreement.findFirst({ where: { businessId }, orderBy: { signedAt: 'desc' }, select: { feePercent: true, gstPercent: true } }),
  ]);
  if (!business) return null;
  const plan = ((first?.firstHirePlan ?? business.firstHirePlan) === 'guarantee' ? 'guarantee' : 'starter') as FirstHirePlan;
  return {
    plan,
    chosen: Boolean(first) || Boolean(business.firstHirePlanChangedAt),
    locked: Boolean(first),
    feePaise: business.firstHireFeePaise ?? policy.firstHireFeePaise,
    percent: agreement?.feePercent ?? policy.placementFeePercent,
    gstPercent: agreement?.gstPercent ?? policy.gstPercent,
    refundDays: policy.firstHireRefundDays,
    refundTurnDowns: policy.firstHireRefundTurnDowns,
    guaranteeDays: policy.replacementWindowDays,
    replacementSearchDays: policy.replacementSearchDays,
    freeReplacements: policy.maxFreeReplacements,
  };
}

/** Saves his pick from the link (always stamped, so "chosen" holds when he reopens it). Refused once the first person is selected. */
export async function saveFirstHireChoice(
  prisma: PrismaService,
  audit: { log: (entry: Record<string, unknown>) => Promise<unknown> } | undefined,
  businessId: string,
  plan: unknown,
  actorId: string,
  now: Date,
  by = 'business on its link',
): Promise<void> {
  if (!isFirstHirePlan(plan)) throw new BadRequestException("plan must be 'starter' (₹499) or 'guarantee' (the percentage)");
  const business = await prisma.business.findUnique({ where: { id: businessId }, select: { id: true, code: true, city: true, firstHirePlan: true } });
  if (!business) throw new BadRequestException('Business not found');
  const first = await prisma.placement.findFirst({ where: FIRST_PLACEMENT_WHERE(businessId), select: { id: true } });
  if (first) throw new ConflictException('The first person is already selected: the plan can no longer change here');
  await prisma.business.update({ where: { id: business.id }, data: { firstHirePlan: plan, firstHirePlanChangedAt: now } });
  await audit?.log({
    action: 'business.first_hire_plan_chosen', entityType: 'Business', entityCode: business.code, actorId, city: business.city,
    before: { firstHirePlan: business.firstHirePlan }, after: { firstHirePlan: plan, by },
  });
}
