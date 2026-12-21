import { calculateGst, calculatePlacementFee } from '../../common/money/money';

/**
 * A business's first hire (owner, 1 Dec 2026):
 * - "starter" (the default): ₹499, paid right after signing the agreement. A suitable person,
 *   nothing more: no replacement and no refund once the person is given (the ₹499 is refunded
 *   only when no one is selected within 15 days, unless the business turned down 2 people).
 * - "guarantee": 15% of the first month's salary, with the guarantee (60 days, up to 2 free
 *   replacements, 100% refund if no replacement in 15 days). The ₹499 already paid counts toward it.
 * - "full_at_selection" (owner, 20 Dec 2026): nothing is paid now. Candidates are shown and interviews booked without
 *   the ₹499; at selection the software asks for the full 15% + GST of the selected salary, with the guarantee as for
 *   "guarantee". Only an agent sets it, never the customer. A ₹499 already paid before the plan was switched counts
 *   toward the 15%, exactly as for "guarantee" (never charged twice).
 * - Every later hire is 15%, whatever the first choice was.
 * A starter can move to "guarantee" while that first worker is still in the job; once the worker
 * has left, the next person is simply a second hire at 15%.
 */
export const FIRST_HIRE_PLANS = ['starter', 'guarantee', 'full_at_selection'] as const;
export type FirstHirePlan = (typeof FIRST_HIRE_PLANS)[number];

/** Any stored or sent value as a plan; anything unknown (or never set) is the company default, ₹499 "starter". */
export function normaliseFirstHirePlan(value: unknown): FirstHirePlan {
  return isFirstHirePlan(value) ? value : 'starter';
}

/** The plans that carry the guarantee (60 days, free replacements, refund): everything but the ₹499 starter. */
export function planHasGuarantee(plan: unknown): boolean {
  return normaliseFirstHirePlan(plan) !== 'starter';
}

/**
 * Whether the ₹499 is still due BEFORE any candidate is shown: the business accepted it (agreement 1.3+),
 * it is not paid, and the plan is not "full_at_selection" (nothing now). Every "₹499 before candidates" gate
 * goes through this one function.
 */
export function upfrontFirstHireDue(business: {
  firstHireRequired?: boolean | null;
  firstHirePlan: string | null | undefined;
  firstHirePaidAt?: Date | null;
}): boolean {
  return Boolean(business.firstHireRequired) && business.firstHirePlan !== 'full_at_selection' && !business.firstHirePaidAt;
}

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

/** A ₹499 recorded by Finance or the CEO as paid outside the app (Payment.confirmedBy). */
export const FIRST_HIRE_OUTSIDE_CONFIRMED_BY = 'recorded_outside';
/** How a ₹499 paid outside the app was paid (Payment.method); "other" when not said. */
export const OUTSIDE_PAYMENT_METHODS = ['cash', 'upi_direct', 'bank_transfer', 'other'] as const;
export type OutsidePaymentMethod = (typeof OUTSIDE_PAYMENT_METHODS)[number];
export function isOutsidePaymentMethod(value: unknown): value is OutsidePaymentMethod {
  return typeof value === 'string' && (OUTSIDE_PAYMENT_METHODS as readonly string[]).includes(value);
}
export const GUARANTEE_UPGRADE_PAYMENT_TYPE = 'guarantee_upgrade';

/**
 * What the first selection costs. Money in integer paise.
 * - starter: the fee is the ₹499 (GST per the agreement's GST setting, 0 until Laboura is
 *   GST-registered — owner, 4 Dec 2026), already paid, so nothing more to pay.
 * - guarantee and full_at_selection: the full fee + GST on the agreed salary, less what was paid for the ₹499
 *   (nothing for full_at_selection unless a ₹499 was paid before the plan was switched).
 * `creditPaise` is what the business paid for the ₹499 (fee + its GST); `firstHireFeePaise`
 * the ₹499 fee itself (defaults to the credit, as before GST applied to it).
 */
export function firstHireFee(input: {
  plan: FirstHirePlan;
  salaryPaise: number;
  feePercent: number;
  gstPercent: number;
  creditPaise: number;
  firstHireFeePaise?: number;
}): { placementFee: number; gstAmount: number; creditPaise: number; dueNow: number } {
  if (input.plan === 'starter' && input.creditPaise > 0) {
    // CEO check 5 Dec 2026 (C2-30): a ₹499 recorded as paid outside the app is what was received,
    // with any GST inside it. The ₹499 plan is exactly what was paid: nothing more is asked.
    const agreed = input.firstHireFeePaise ?? input.creditPaise;
    if (input.creditPaise < agreed + calculateGst(agreed, input.gstPercent)) {
      const inside = splitFirstHireCredit(input.creditPaise, agreed, input.gstPercent);
      return { placementFee: inside.feePaise, gstAmount: inside.gstPaise, creditPaise: input.creditPaise, dueNow: 0 };
    }
  }
  const placementFee = input.plan === 'starter' ? (input.firstHireFeePaise ?? input.creditPaise) : calculatePlacementFee(input.salaryPaise, input.feePercent);
  const gstAmount = calculateGst(placementFee, input.gstPercent);
  const credit = Math.min(input.creditPaise, placementFee + gstAmount);
  return { placementFee, gstAmount, creditPaise: credit, dueNow: placementFee + gstAmount - credit };
}

/** The ₹499 request: the agreed ₹499 plus GST at the agreement's rate (0 until GST-registered). */
export function firstHireRequestAmount(firstHireFeePaise: number, gstPercent: number): { feePaise: number; gstPaise: number; amountPaise: number } {
  const gstPaise = calculateGst(firstHireFeePaise, gstPercent);
  return { feePaise: firstHireFeePaise, gstPaise, amountPaise: firstHireFeePaise + gstPaise };
}

/**
 * CEO check 5 Dec 2026 (C2-30): a ₹499 paid outside the app is recorded as the money received —
 * the agreed ₹499, never ₹499 + GST. Any GST at the agreement's rate is inside it
 * (₹499 at 18% = ₹422.88 + ₹76.12); at 0% (not GST-registered) it is all fee.
 */
export function firstHirePaidOutsideAmount(firstHireFeePaise: number, gstPercent: number): { feePaise: number; gstPaise: number; amountPaise: number } {
  const inside = gstInside(firstHireFeePaise, gstPercent);
  return { ...inside, amountPaise: firstHireFeePaise };
}

/**
 * Codex on #287 (C2-30): the GST rate inside a ₹499 paid outside the app. GST is 0 until Laboura
 * is GST-registered — the Settings GST rate (`PricingPolicy.gstPercent`) is 0 until then (AGENTS.md
 * §6) — whatever rate an earlier agreement froze; once registered, the signed agreement's rate.
 */
export function paidOutsideGstPercent(settingsGstPercent: number | null | undefined, agreementGstPercent: number | null | undefined): number {
  if (!settingsGstPercent || settingsGstPercent <= 0) return 0;
  return agreementGstPercent ?? settingsGstPercent;
}

/** The fee and GST inside an amount that already includes GST at `gstPercent` (paise, rounded once). */
export function gstInside(amountPaise: number, gstPercent: number): { feePaise: number; gstPaise: number } {
  if (!gstPercent || gstPercent <= 0) return { feePaise: amountPaise, gstPaise: 0 };
  const feePaise = Math.round((amountPaise * 100) / (100 + gstPercent));
  return { feePaise, gstPaise: amountPaise - feePaise };
}

/**
 * The fee and GST inside what was paid for the ₹499 (the credit a first hire carries): the
 * ₹499 fee first, the rest its GST. When less than the ₹499 + its GST was paid (a ₹499 recorded
 * as paid outside the app, C2-30), the GST at `gstPercent` is inside it instead.
 */
export function splitFirstHireCredit(creditPaise: number, firstHireFeePaise: number | null | undefined, gstPercent = 0): { feePaise: number; gstPaise: number } {
  const agreed = firstHireFeePaise ?? creditPaise;
  if (gstPercent > 0 && creditPaise > 0 && creditPaise < agreed + calculateGst(agreed, gstPercent)) return gstInside(creditPaise, gstPercent);
  const feePaise = Math.min(creditPaise, agreed);
  return { feePaise, gstPaise: creditPaise - feePaise };
}

/**
 * What a first hire's later invoice says (owner, 4 Dec 2026): the ₹499 is invoiced on its own
 * payment, so the 15% balance at selection, or the guarantee added later, invoices the rest —
 * the fee and GST less the ₹499's fee and GST, adding up to `amountPaise` (what is paid).
 */
export function firstHireBalanceInvoice(input: {
  placementFee: number;
  gstAmount: number;
  creditPaise: number;
  firstHireFeePaise: number | null | undefined;
  amountPaise: number;
  /** The placement's GST rate (C2-30: a ₹499 paid outside carries its GST inside). */
  gstPercent?: number | null;
}): { feePaise: number; gstPaise: number } {
  const credit = splitFirstHireCredit(input.creditPaise, input.firstHireFeePaise, input.gstPercent ?? 0);
  const gstPaise = Math.max(0, Math.min(input.amountPaise, input.gstAmount - credit.gstPaise));
  return { feePaise: input.amountPaise - gstPaise, gstPaise };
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
