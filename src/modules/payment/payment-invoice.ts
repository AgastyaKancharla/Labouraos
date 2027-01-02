import { formatINR } from '../../common/money/money';
import { LATER_VACANCY_WORDS } from '../first-hire/later-vacancy';
import { invoiceGstSplit } from '../placement/invoice-gst-split';
import { InvoicePageInput } from '../placement/invoice-page';

/** What the invoice builder needs from a payment (with its business) and the Settings company details. */
export interface PaymentInvoiceSource {
  type: string;
  /** The ₹499 paid upfront for a vacancy after the first (owner, 31 Dec 2026). */
  laterVacancy?: boolean;
  amount: number;
  invoiceCode: string | null;
  invoiceFeePaise: number | null;
  invoiceGstPaise: number | null;
  confirmedAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  business: { id: string; code: string; name: string; gstNumber: string | null; address: string | null; city: string } | null;
}

export interface PaymentInvoicePolicy {
  gstPercent: number;
  companyLegalName?: string | null;
  companyGstin?: string | null;
  companyAddress?: string | null;
}

const WHAT: Record<string, string> = {
  first_hire_fee: 'First-hire fee (adjusted against the first placement fee)',
  guarantee_upgrade: 'First-hire fee with the replacement guarantee (adjusted against the first placement fee)',
  // Paid in the Laboura app before the interview (app-meeting): the invoice code is on the payment itself.
  position_fee: 'Fee for one position, paid in the Laboura app',
};

/** True for the payment types that carry an invoice of their own. */
export function paymentHasInvoice(source: Pick<PaymentInvoiceSource, 'type' | 'invoiceCode' | 'business'>): boolean {
  return Boolean(source.invoiceCode && source.business && WHAT[source.type]);
}

/**
 * The tax invoice for a business's own payment: fee and GST as printed when the payment was confirmed
 * (stored on the payment), split half CGST and half SGST like every other invoice. The GST rate shown is the
 * one the stored amounts imply (Settings rate while the GST is zero).
 */
export function buildPaymentInvoice(source: PaymentInvoiceSource, policy: PaymentInvoicePolicy): InvoicePageInput {
  if (!source.invoiceCode || !source.business || !WHAT[source.type]) throw new Error('This payment has no invoice');
  const what = source.type === 'first_hire_fee' && source.laterVacancy ? LATER_VACANCY_WORDS : WHAT[source.type]!;
  const gstPaise = source.invoiceGstPaise ?? 0;
  const feePaise = source.invoiceFeePaise ?? source.amount - gstPaise;
  const gstPercent = feePaise > 0 && gstPaise > 0 ? Math.round((gstPaise * 100) / feePaise) : policy.gstPercent;
  const total = feePaise + gstPaise;
  return {
    invoiceNumber: source.invoiceCode,
    invoiceDate: (source.confirmedAt ?? source.paidAt ?? source.createdAt).toISOString(),
    supplier: {
      legalName: policy.companyLegalName?.trim() || process.env.COMPANY_LEGAL_NAME?.trim() || 'Laboura Private Limited',
      gstin: policy.companyGstin?.trim() || process.env.COMPANY_GSTIN || 'GSTIN_PENDING_REGISTRATION',
      address: policy.companyAddress?.trim() || process.env.COMPANY_ADDRESS || 'Bengaluru, Karnataka, India',
      state: 'Karnataka',
      stateCode: '29',
    },
    customer: {
      businessId: source.business.id,
      businessCode: source.business.code,
      businessName: source.business.name,
      gstin: source.business.gstNumber ?? null,
      address: source.business.address,
      city: source.business.city,
      state: 'Karnataka',
      stateCode: '29',
    },
    subject: { title: source.laterVacancy ? 'Your next vacancy' : 'First hire', text: `${what} · paid in full` },
    lineItems: [
      {
        itemNumber: 1,
        description: what,
        sacCode: '9985',
        baseAmountPaise: feePaise,
        taxRatePercent: gstPercent,
        ...invoiceGstSplit(gstPaise, gstPercent),
        totalAmountPaise: total,
      },
    ],
    summary: { subtotalPaise: feePaise, totalTaxPaise: gstPaise, totalAmountPaise: total, currency: 'INR', amountInWords: formatINR(total) },
  };
}
