import { firstHireBalanceInvoice } from '../first-hire/first-hire.rules';

/**
 * A placement's invoice (owner decisions, 4 Dec 2026; docs/audits/money-totals-2026-12-04.md).
 * The business ₹499 first hire is invoiced on its own payment, so:
 * - a ₹499 first hire ("starter") has no placement invoice (the ₹499 invoice covers it, and
 *   adding the guarantee later is an invoice of its own on that payment);
 * - a first hire on 15% with the guarantee invoices the fee and GST less the ₹499's;
 * - a later hire whose ₹499 was paid upfront (owner, 31 Dec 2026) invoices the rest in the same way;
 * - every other placement invoices its fee and GST.
 * The amounts are frozen on the placement when the invoice is issued, so a later change to
 * placementFee/gstAmount (the guarantee and refund basis) never rewrites an invoice.
 */
export interface InvoiceablePlacement {
  placementFee: number;
  gstAmount: number;
  firstHirePlan?: string | null;
  firstHireCreditPaise?: number | null;
  firstHireUpgradedAt?: Date | null;
  gstPercentAtCreation?: number | null;
  /** Laboura app: covered by a position whose payment has its own invoice. */
  appPositionId?: string | null;
}

/** What a placement's invoice says when it is issued, or null when the placement has none. */
export function placementInvoiceAmounts(
  placement: InvoiceablePlacement,
  firstHireFeePaise: number | null | undefined,
): { feePaise: number; gstPaise: number } | null {
  if (placement.firstHirePlan === 'starter' || placement.firstHireUpgradedAt || placement.appPositionId) return null;
  const credit = placement.firstHireCreditPaise ?? 0;
  if (credit > 0) {
    return firstHireBalanceInvoice({
      placementFee: placement.placementFee,
      gstAmount: placement.gstAmount,
      creditPaise: credit,
      firstHireFeePaise,
      amountPaise: owedOnPlacement(placement),
      gstPercent: placement.gstPercentAtCreation ?? 0,
    });
  }
  return { feePaise: placement.placementFee, gstPaise: placement.gstAmount };
}

/** The fee and GST a placement's issued invoice printed (older invoices: the placement's own). */
export function invoicedOnPlacement(p: { placementFee: number; gstAmount: number; invoiceFeePaise?: number | null; invoiceGstPaise?: number | null }): {
  feePaise: number;
  gstPaise: number;
  totalPaise: number;
} {
  const feePaise = p.invoiceFeePaise ?? p.placementFee;
  const gstPaise = p.invoiceGstPaise ?? p.gstAmount;
  return { feePaise, gstPaise, totalPaise: feePaise + gstPaise };
}

/** What the business still owes on a placement waiting for payment: the ₹499 already paid comes off a first hire. */
export function owedOnPlacement(p: { placementFee: number; gstAmount: number; firstHireCreditPaise?: number | null }): number {
  return Math.max(0, p.placementFee + p.gstAmount - (p.firstHireCreditPaise ?? 0));
}
