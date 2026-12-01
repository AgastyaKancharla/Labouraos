import { calculateGst, calculatePlacementFee } from '../../common/money/money';

/**
 * A business's first hire (owner, 1 Dec 2026):
 * - "starter" (the default): ₹499, paid right after signing the agreement. A suitable person,
 *   nothing more: no replacement and no refund once the person is given (the ₹499 is refunded
 *   only when no one is selected within 15 days, unless the business turned down 2 people).
 * - "guarantee": 15% of the first month's salary, with the guarantee (60 days, up to 2 free
 *   replacements, 100% refund if no replacement in 15 days). The ₹499 already paid counts toward it.
 * - Every later hire is 15%, whatever the first choice was.
 * A starter can move to "guarantee" while that first worker is still in the job; once the worker
 * has left, the next person is simply a second hire at 15%.
 */
export const FIRST_HIRE_PLANS = ['starter', 'guarantee'] as const;
export type FirstHirePlan = (typeof FIRST_HIRE_PLANS)[number];

export function isFirstHirePlan(value: unknown): value is FirstHirePlan {
  return typeof value === 'string' && (FIRST_HIRE_PLANS as readonly string[]).includes(value);
}

/** A claim on a ₹499 first hire (no replacement, owner 1 Dec 2026). */
export const FIRST_HIRE_NO_GUARANTEE_MESSAGE =
  'This first hire was on the ₹499 plan: it has no replacement or refund. The business can add the guarantee (15%) while the worker is still in the job';

/** Placement statuses in which the first worker is still in the job (an upgrade is allowed). */
export const FIRST_HIRE_UPGRADE_STATUSES = ['confirmed', 'active'] as const;

/** Payment types this feature adds: the ₹499 itself, and a starter moving to the guarantee. */
export const FIRST_HIRE_PAYMENT_TYPE = 'first_hire_fee';
export const GUARANTEE_UPGRADE_PAYMENT_TYPE = 'guarantee_upgrade';

/**
 * What the first selection costs. Money in integer paise.
 * - starter: the fee is the ₹499 already paid, no GST (Laboura is not GST-registered; the CEO
 *   switches GST on later), nothing more to pay.
 * - guarantee: the full fee + GST on the agreed salary, less the ₹499 already paid.
 */
export function firstHireFee(input: {
  plan: FirstHirePlan;
  salaryPaise: number;
  feePercent: number;
  gstPercent: number;
  creditPaise: number;
}): { placementFee: number; gstAmount: number; creditPaise: number; dueNow: number } {
  if (input.plan === 'starter') {
    return { placementFee: input.creditPaise, gstAmount: 0, creditPaise: input.creditPaise, dueNow: 0 };
  }
  const placementFee = calculatePlacementFee(input.salaryPaise, input.feePercent);
  const gstAmount = calculateGst(placementFee, input.gstPercent);
  const credit = Math.min(input.creditPaise, placementFee + gstAmount);
  return { placementFee, gstAmount, creditPaise: credit, dueNow: placementFee + gstAmount - credit };
}

/** What a starter pays to move to the guarantee: the 15% fee + GST, less the ₹499 it already paid. */
export function guaranteeUpgradeDue(input: { salaryPaise: number; feePercent: number; gstPercent: number; creditPaise: number }): {
  placementFee: number; gstAmount: number; dueNow: number;
} {
  const r = firstHireFee({ ...input, plan: 'guarantee' });
  return { placementFee: r.placementFee, gstAmount: r.gstAmount, dueNow: r.dueNow };
}

/**
 * The ₹499 is refunded in full when no one has been selected within `refundDays` of the payment,
 * unless the business turned down `turnDowns` suitable people (owner recorded "not selected").
 */
export function firstHireRefundDue(input: {
  paidAt: Date | null;
  now: Date;
  refundDays: number;
  turnDownLimit: number;
  turnDowns: number;
  anySelection: boolean;
}): boolean {
  if (!input.paidAt || input.anySelection) return false;
  if (input.turnDowns >= input.turnDownLimit) return false;
  return input.now.getTime() - input.paidAt.getTime() >= input.refundDays * 24 * 60 * 60 * 1000;
}

/** The business agreement version that brought the ₹499 first hire in (v1.3, 1 Dec 2026). */
export const FIRST_HIRE_AGREEMENT_VERSION = '1.3';

/** Whether signing this agreement version makes the ₹499 first-hire payment due before any candidate. */
export function agreementAsksFirstHirePayment(version: string): boolean {
  const [major, minor] = version.split('.').map((part) => Number.parseInt(part, 10));
  const [wantMajor, wantMinor] = FIRST_HIRE_AGREEMENT_VERSION.split('.').map((part) => Number.parseInt(part, 10));
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;
  return major > wantMajor || (major === wantMajor && minor >= wantMinor);
}
