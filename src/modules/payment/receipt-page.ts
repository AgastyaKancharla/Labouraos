import { formatINR } from '../../common/money/money';
import { printButtonHtml } from '../../common/printable-page';
import { formatDateTime12IST } from '../../common/time/clock12';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!);
}

/** What the payer sees about Laboura on the receipt (Settings: company name, address, CIN, GSTIN, grievance contact). */
export interface ReceiptCompany {
  legalName: string;
  registeredOffice?: string | null;
  cin?: string | null;
  gstin?: string | null;
  supportLine?: string | null;
}

export interface ReceiptInput {
  /** PricingPolicy first-payment prices: an amount among them is shown as the first payment. */
  firstPaymentPrices?: readonly number[];
  paymentCode: string;
  amountPaise: number;
  status: string;
  confirmedAt: Date | null;
  type: string;
  /** Paid in the app because an interview waited (owner, 26 Dec 2026): the interview fee, GST inside it, not a registration. */
  forInterviews?: boolean;
  /** The ₹499 a business paid upfront for a vacancy after its first (owner, 31 Dec 2026). */
  laterVacancy?: boolean;
  /** 7 Dec: the proper receipt. All of these are optional so an older caller still works. */
  payerName?: string | null;
  payerCode?: string | null;
  /** Already masked, e.g. ******3531: never the full number. */
  payerPhoneMasked?: string | null;
  /** How it was paid: upi_direct, gateway_card, cash, bank_transfer, other. */
  method?: string | null;
  /** Last 4 characters of the bank reference (UTR) only. */
  bankReferenceLast4?: string | null;
  company?: ReceiptCompany | null;
}

const METHOD_LABEL: Record<string, string> = {
  upi_direct: 'UPI',
  gateway_card: 'Card',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  other: 'Other',
};

const WHAT_LABEL: Record<string, string> = {
  first_hire_fee: 'Laboura first hire',
  position_fee: 'Interview fee for a position',
  guarantee_upgrade: 'Laboura guarantee for your first hire',
};

/**
 * What the receipt says the money was for. The registration line follows the amount really paid: the Rs 499 as before, the Rs 99
 * first payment, and the Rs 400 balance (owner, 22 Dec 2026), so a Rs 99 receipt never says Rs 499.
 */
export function whatFor(type: string, amountPaise: number, forInterviews = false, firstPaymentPrices: readonly number[] = []): string {
  if (type === 'activation' && forInterviews) return `Interview fee, for up to 3 interviews · ${formatINR(amountPaise)}, GST included`;
  if (type === 'activation_balance') return `Laboura registration · balance ${formatINR(amountPaise)} · no GST added`;
  if (type === 'activation' && firstPaymentPrices.includes(amountPaise)) return `Laboura registration · first payment ${formatINR(amountPaise)} · no GST added`;
  if (type === 'activation') return `Laboura registration · ${formatINR(amountPaise)} · no GST added`;
  return WHAT_LABEL[type] ?? 'Laboura payment';
}

/**
 * What the payer sees when the receipt link opens in a browser: a proper receipt (receipt number, date and
 * time, who paid, what for, how, Laboura's company details) with "Print or save as PDF" (the phone's own
 * print dialog saves the PDF). It shows "received" only for money confirmed in Laboura's bank.
 * The page needs the print button's script hash in its Content-Security-Policy (PRINTABLE_PAGE_CSP).
 */
export function renderReceiptPage(receipt: ReceiptInput): string {
  const received = ['succeeded', 'completed'].includes(receipt.status) && receipt.confirmedAt;
  const when = receipt.confirmedAt
    ? formatDateTime12IST(receipt.confirmedAt)
    : '';
  const what = receipt.type === 'first_hire_fee' && receipt.laterVacancy ? 'Laboura, upfront for your next vacancy' : whatFor(receipt.type, receipt.amountPaise, receipt.forInterviews ?? false, receipt.firstPaymentPrices);
  const row = (label: string, valueHtml: string) => `<div class="row"><span>${escapeHtml(label)}</span>${valueHtml}</div>`;
  const rows: string[] = [
    row('Receipt no.', `<strong>${escapeHtml(receipt.paymentCode)}</strong>`),
    row('Status', received ? `<span class="ok">Received by the bank · ${escapeHtml(when)}</span>` : '<span class="wait">Not received yet</span>'),
  ];
  if (receipt.payerName) {
    const who = receipt.payerCode ? `${receipt.payerName} · ${receipt.payerCode}` : receipt.payerName;
    rows.push(row('Paid by', `<span>${escapeHtml(who)}</span>`));
  }
  if (receipt.payerPhoneMasked) rows.push(row('Mobile', `<span>${escapeHtml(receipt.payerPhoneMasked)}</span>`));
  rows.push(row('For', `<span>${escapeHtml(what)}</span>`));
  rows.push(row('Amount', `<strong>${escapeHtml(formatINR(receipt.amountPaise))}</strong>`));
  if (receipt.method && METHOD_LABEL[receipt.method]) rows.push(row('Paid through', `<span>${escapeHtml(METHOD_LABEL[receipt.method]!)}</span>`));
  if (receipt.bankReferenceLast4) rows.push(row('Bank reference', `<span>…${escapeHtml(receipt.bankReferenceLast4)}</span>`));

  const c = receipt.company;
  const companyLines = c
    ? [
        `<strong>${escapeHtml(c.legalName)}</strong>`,
        c.registeredOffice ? escapeHtml(c.registeredOffice) : '',
        c.cin ? `CIN ${escapeHtml(c.cin)}` : '',
        c.gstin ? `GSTIN ${escapeHtml(c.gstin)}` : '',
        c.supportLine ? escapeHtml(c.supportLine) : '',
      ].filter(Boolean)
    : [];

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Receipt ${escapeHtml(receipt.paymentCode)}</title><style>body{margin:0;background:#EEF3FC;color:#0B1E4A;font:15px/1.5 system-ui,sans-serif}main{max-width:480px;margin:0 auto;padding:16px}.card{background:#fff;border:1px solid #DCE4F3;border-radius:16px;padding:18px}h1{font:700 19px system-ui,sans-serif;color:#032B73;margin:0 0 10px}.row{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid #DCE4F3}.row:last-child{border:0}.ok{color:#1C9A6C;font-weight:700;text-align:right}.wait{color:#92670A;font-weight:700}.co{margin-top:14px;padding-top:12px;border-top:1px solid #DCE4F3;font-size:13px;color:#49588A;line-height:1.5}.co div{margin:2px 0}.fine{margin-top:10px;font-size:12px;color:#49588A}@media print{body{background:#fff}.card{border:0;padding:0}}</style></head><body>${printButtonHtml()}<main><div class="card"><h1>Receipt</h1>
${rows.join('\n')}
${companyLines.length ? `<div class="co">${companyLines.map((line) => `<div>${line}</div>`).join('')}</div>` : ''}
<div class="fine">Keep this receipt for your records. It is generated by Laboura and valid without a signature.</div>
</div></main></body></html>`;
}
