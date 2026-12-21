import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { feePlanAtSelectionOn, FEE_PLAN_AT_SELECTION_OFF_MESSAGE } from './fee-plan-switch';
import { isFirstHirePlan, normaliseFirstHirePlan, type FirstHirePlan } from './first-hire.rules';

/**
 * The three first-hire plans:
 * - "starter": ₹499 fills the first vacancy, nothing more (no replacement, no guarantee);
 * - "guarantee": the percentage of the first month's salary with the guarantee (free replacements, refund);
 * - "full_at_selection" (owner, 20 Dec 2026): the same percentage, but nothing is paid now: it is asked at selection.
 * The ₹499 is paid now with either plan (agreement 1.3); with the guarantee it counts toward the percentage.
 * Every later hire is the percentage.
 *
 * Owner, 19 Dec 2026 (replaces the 18 Dec "the business picks on its link"): "I don't want to give options to
 * customers … they just get the link, they just pay it." The AGENT sets the plan (POST /businesses/:id/first-hire/plan)
 * before sending the link; a plan never set is the company default, ₹499 ("starter"). The links (the ₹499 pay page and
 * the one-link journey) only show the plan and hand out the way to pay at once; they never change it.
 * Plain functions so the pay page (payment module) and the journey share them.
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
  /** The plan was set on purpose by the agent (else it is the default ₹499). Information only: the way to pay shows either way. */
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

const PLAN_ERROR = "plan must be 'starter' (₹499), 'guarantee' (15%, ₹499 now) or 'full_at_selection' (15% at selection, nothing now)";

const FIRST_PLACEMENT_WHERE = (businessId: string) => ({ businessId, status: { not: 'cancelled' }, replacementNumber: 0 });

/** The plan of this business (the default ₹499 when never set), its numbers, and whether it was set on purpose. */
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
  const plan = normaliseFirstHirePlan(first?.firstHirePlan ?? business.firstHirePlan);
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

/** Saves the plan the agent picked on the business form (always stamped). Refused once the first person is selected. */
export async function saveFirstHireChoice(
  prisma: PrismaService,
  audit: { log: (entry: Record<string, unknown>) => Promise<unknown> } | undefined,
  businessId: string,
  plan: unknown,
  actorId: string,
  now: Date,
  by = 'staff',
): Promise<void> {
  if (!isFirstHirePlan(plan)) throw new BadRequestException(PLAN_ERROR);
  if (plan === 'full_at_selection' && !feePlanAtSelectionOn()) throw new ConflictException(FEE_PLAN_AT_SELECTION_OFF_MESSAGE);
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

/**
 * Owner, 19 Dec 2026: the customer never changes the plan on a link. The two old link routes stay for pages still open
 * from before: asking for the plan the business already has is answered as before (nothing written); any other plan is
 * refused with a message to call the agent, who sets it.
 */
export async function refuseFirstHirePlanChangeOnLink(prisma: PrismaService, businessId: string, plan: unknown): Promise<void> {
  if (!isFirstHirePlan(plan)) throw new BadRequestException(PLAN_ERROR);
  const [business, first] = await Promise.all([
    prisma.business.findUnique({ where: { id: businessId }, select: { firstHirePlan: true } }),
    prisma.placement.findFirst({ where: FIRST_PLACEMENT_WHERE(businessId), select: { id: true, firstHirePlan: true } }),
  ]);
  if (!business) throw new BadRequestException('Business not found');
  const current = normaliseFirstHirePlan(first?.firstHirePlan ?? business.firstHirePlan);
  if (plan !== current) throw new ConflictException('Your Laboura agent sets the plan. To change it, call your agent.');
}
