import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { refundBasis } from '../placement/chain-refund';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { RECEIVED_STATUSES, sumPaise } from '../ceo-portal/ceo-common';
import { isCoveredByFirstHire, receivedGstPaise } from '../ceo-portal/ceo-money.service';
import { invoicedOnPlacement } from '../placement/placement-invoice';

/** How a payment came in, for the books' "Paid by" column (a ₹499 recorded outside the app says how). */
export function paidByLabel(method: string | null | undefined): string {
  switch (method) {
    case 'gateway_card':
      return 'Card';
    case 'cash':
      return 'Cash';
    case 'bank_transfer':
      return 'Bank transfer';
    case 'other':
      return 'Outside the app';
    default:
      return 'UPI';
  }
}
import { financialYear, istDay } from './finance-rules';
import { CsvValue, rupees, toCsv } from './finance-csv';
import { invoiceGstSplit } from '../placement/invoice-gst-split';
import { filingDates, isMonthKey, monthBounds, monthLabel } from './payroll-rules';

const OUT_TYPES = ['refund', 'duplicate_refund', 'referral_payout'];
/**
 * A business refund returns the fee only (owner decision 11 Nov): the GST on
 * it stays owed until the CA answers, so it never reduces the GST to pay and
 * no credit note goes into the GST data.
 */
/** The fee part of a business refund: never more than the fees it returns (the first fee plus paid salary differences, review M1). */
function refundedFee(amount: number, refundParts: Prisma.JsonValue | null, placement: { placementFee: number; gstAmount: number } | null): number {
  const basis = refundBasis(refundParts, placement);
  if (basis.feePaise <= 0) return 0;
  return Math.min(amount, basis.feePaise);
}

/**
 * Tax (FN-Tax) and the downloads for the CA (FN-Reports; Phase 22 Part B).
 * GST collected and payable each month from the placement invoices (a
 * business refund returns the fee only and its GST stays owed until the CA
 * answers);
 * TDS businesses deducted from our fees (PR #94); referral commission totals
 * against the TDS limit (warning only — the CA confirms); filing dates as
 * reminders. CEO and Finance only.
 */
@Injectable()
export class FinanceTaxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  private month(value: unknown): string {
    if (!isMonthKey(value)) throw new BadRequestException('month must look like 2026-10');
    return value;
  }

  private async invoicesIn(month: string) {
    const { from, to } = monthBounds(month);
    const rows = await this.prisma.placement.findMany({
      where: { paidAt: { gte: from, lte: to }, invoiceCode: { not: null } },
      select: { id: true, code: true, invoiceCode: true, paidAt: true, placementFee: true, gstAmount: true, invoiceFeePaise: true, invoiceGstPaise: true, gstPercentAtCreation: true, business: { select: { code: true, name: true, legalName: true, gstNumber: true, gstLegalName: true } } },
      orderBy: { paidAt: 'asc' },
    });
    // What each invoice printed when it was issued: adding the guarantee never rewrites it (owner, 4 Dec 2026).
    return rows.map((r) => {
      const invoiced = invoicedOnPlacement(r);
      return { ...r, placementFee: invoiced.feePaise, gstAmount: invoiced.gstPaise };
    });
  }

  /**
   * Invoices issued on a payment (owner, 4 Dec 2026): the business ₹499 first hire and a ₹499 first
   * hire adding the guarantee, each dated in the month paid, GST per the GST setting.
   */
  private async paymentInvoicesIn(month: string) {
    const { from, to } = monthBounds(month);
    const rows = await this.prisma.payment.findMany({
      where: { invoiceCode: { not: null }, status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
      select: {
        id: true, code: true, type: true, amount: true, invoiceCode: true, invoiceFeePaise: true, invoiceGstPaise: true, confirmedAt: true, paidAt: true,
        business: { select: { code: true, name: true, legalName: true, gstNumber: true, gstLegalName: true } },
        placement: { select: { code: true, gstPercentAtCreation: true } },
      },
    });
    return rows
      .map((r) => ({
        ...r,
        at: r.confirmedAt ?? r.paidAt!,
        feePaise: r.invoiceFeePaise ?? r.amount - (r.invoiceGstPaise ?? 0),
        gstPaise: r.invoiceGstPaise ?? 0,
      }))
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  /**
   * Paid no-bypass charges in a month (B3, 12 Nov): GST invoices from the same
   * INV series as placement fees, with the fee + penalty as the taxable value
   * and the GST printed on the charge.
   */
  private async bypassInvoicesIn(month: string) {
    const { from, to } = monthBounds(month);
    const payments = await this.prisma.payment.findMany({
      where: { type: 'bypass_charge', status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
      select: { id: true, code: true, amount: true, confirmedAt: true, paidAt: true, bankUtr: true, method: true, tdsReceivable: { select: { amountPaise: true } } },
    });
    if (!payments.length) return [];
    // The same rule as the money totals (withBypassCharges): a cancelled charge is no invoice.
    const charges = await this.prisma.bypassCharge.findMany({ where: { paymentId: { in: payments.map((p) => p.id) }, status: { not: 'cancelled' } } });
    const businesses = await this.prisma.business.findMany({
      where: { id: { in: [...new Set(charges.map((c) => c.businessId))] } },
      select: { id: true, code: true, name: true, legalName: true, gstNumber: true, gstLegalName: true },
    });
    const pay = new Map(payments.map((p) => [p.id, p]));
    const biz = new Map(businesses.map((b) => [b.id, b]));
    return charges
      .map((c) => {
        const p = pay.get(c.paymentId!)!;
        return {
          code: c.code,
          invoiceCode: c.invoiceCode,
          at: p.confirmedAt ?? p.paidAt!,
          taxablePaise: c.feePaise + c.penaltyPaise,
          gstPaise: c.gstPaise,
          gstPercent: c.gstPercent,
          totalPaise: c.totalPaise,
          payment: p,
          business: biz.get(c.businessId) ?? null,
        };
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  private async invoiceRefundsIn(month: string) {
    const { from, to } = monthBounds(month);
    return this.prisma.payment.findMany({
      where: { type: 'refund', placementId: { not: null }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: from, lte: to } },
      select: { id: true, code: true, amount: true, paidAt: true, refundParts: true, placement: { select: { code: true, invoiceCode: true, placementFee: true, gstAmount: true, business: { select: { name: true, legalName: true, gstNumber: true, gstLegalName: true } } } } },
      orderBy: { paidAt: 'asc' },
    });
  }

  async tax(monthValue: unknown, now = new Date()) {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const policy = await this.pricing.current();
    const [invoices, bypass, refunds, receipts, tds, fyPayouts, openPayouts, firstHire] = await Promise.all([
      this.invoicesIn(month),
      this.bypassInvoicesIn(month),
      this.invoiceRefundsIn(month),
      this.prisma.payment.count({ where: { type: { in: ['activation', 'reactivation', 'activation_balance'] }, status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] } }),
      this.prisma.tdsReceivable.findMany({
        where: { OR: [{ recordedAt: { gte: from, lte: to } }, { status: 'certificate_due', recordedAt: { lte: to } }] },
        select: { id: true, amountPaise: true, sectionNote: true, status: true, recordedAt: true, placement: { select: { code: true, invoiceCode: true, business: { select: { name: true } } } } },
        orderBy: { recordedAt: 'asc' },
      }),
      (() => {
        const fy = financialYear(to);
        return this.prisma.payment.groupBy({ by: ['referralId'], where: { type: 'referral_payout', status: { in: RECEIVED_STATUSES }, referralId: { not: null }, paidAt: { gte: fy.from, lte: to } }, _sum: { amount: true }, _count: { _all: true } });
      })(),
      this.prisma.payment.groupBy({ by: ['referralId'], where: { type: 'referral_payout', status: { in: ['pending', 'approved', 'processing'] }, referralId: { not: null } }, _sum: { amount: true } }),
      this.paymentInvoicesIn(month),
    ]);
    const fy = financialYear(to);
    const bypassFee = sumPaise(bypass.map((b) => b.taxablePaise));
    const bypassGst = sumPaise(bypass.map((b) => b.gstPaise));
    const placementFee = sumPaise(invoices.map((i) => i.placementFee));
    const placementGst = sumPaise(invoices.map((i) => i.gstAmount));
    const firstHireFee = sumPaise(firstHire.map((i) => i.feePaise));
    const firstHireGst = sumPaise(firstHire.map((i) => i.gstPaise));
    // Every GST invoice of the month: placement fees, paid no-bypass charges and the first-hire
    // invoices issued on their payments (the business ₹499, a guarantee added later).
    const invoiceFee = placementFee + bypassFee + firstHireFee;
    const invoiceGst = placementGst + bypassGst + firstHireGst;
    const invoiceCount = invoices.length + bypass.length + firstHire.length;
    const refundFee = sumPaise(refunds.map((r) => refundedFee(r.amount, r.refundParts, r.placement)));
    const partnerIds = [...new Set([...fyPayouts, ...openPayouts].map((g) => g.referralId).filter((x): x is string => Boolean(x)))];
    const partners = partnerIds.length ? await this.prisma.referral.findMany({ where: { id: { in: partnerIds } }, select: { id: true, code: true, name: true } }) : [];
    const limit = policy.referralTdsYearlyLimitPaise;
    const nextPayout = policy.referralPayoutPaise;
    const referralRows = partnerIds
      .map((id) => {
        const paid = fyPayouts.find((g) => g.referralId === id)?._sum.amount ?? 0;
        const pending = openPayouts.find((g) => g.referralId === id)?._sum.amount ?? 0;
        const partner = partners.find((p) => p.id === id);
        const status = paid > limit ? 'over' : paid + Math.max(pending, nextPayout) > limit ? 'crosses_next' : 'below';
        return { referralId: id, code: partner?.code ?? null, name: partner?.name ?? null, paidThisYearPaise: paid, pendingPaise: pending, payouts: fyPayouts.find((g) => g.referralId === id)?._count._all ?? 0, status };
      })
      .filter((r) => r.paidThisYearPaise > 0 || r.pendingPaise > 0)
      .sort((a, b) => b.paidThisYearPaise + b.pendingPaise - (a.paidThisYearPaise + a.pendingPaise));
    const dates = filingDates(month);
    const today = istDay(now);
    const reminder = (key: string, label: string, due: string, what: string) => ({ key, label, due, what, daysLeft: Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) });
    return {
      month,
      label: monthLabel(month),
      gst: {
        invoices: { count: invoiceCount, feePaise: invoiceFee, gstPaise: invoiceGst },
        placementFees: { count: invoices.length, feePaise: placementFee, gstPaise: placementGst },
        bypassCharges: { count: bypass.length, feePaise: bypassFee, gstPaise: bypassGst },
        firstHire: { count: firstHire.length, feePaise: firstHireFee, gstPaise: firstHireGst },
        // Business refunds this month: fee only; their GST is still owed (no credit note until the CA answers).
        creditNotes: { count: refunds.length, feePaise: refundFee, gstPaise: 0 },
        receipts: { count: receipts },
        payablePaise: invoiceGst,
        ratePercent: policy.gstPercent,
        companyGstin: policy.companyGstin,
      },
      dates: [
        reminder('gstr1', 'GSTR-1 (sales)', dates.gstr1, invoiceCount ? 'Invoice data ready' : 'No invoices this month — file a nil return'),
        reminder('gstr3b', 'GSTR-3B (pay GST)', dates.gstr3b, `Pay ${rupees(invoiceGst)} GST`),
        reminder('tds_pay', 'TDS we took', dates.tdsPay, 'Nothing deducted yet (the CA confirms the referral TDS rule)'),
        reminder('tds_return', 'TDS returns', dates.tdsReturn, 'Every quarter · the CA'),
      ],
      tdsReceivable: tds.map((t) => ({ id: t.id, business: t.placement?.business?.name ?? null, placementCode: t.placement?.code ?? null, invoiceCode: t.placement?.invoiceCode ?? null, amountPaise: t.amountPaise, note: t.sectionNote, status: t.status, recordedAt: t.recordedAt.toISOString() })),
      tdsReceivableTotalPaise: sumPaise(tds.map((t) => t.amountPaise)),
      referralTds: { financialYear: fy.label, limitPaise: limit, nextPayoutPaise: nextPayout, rows: referralRows },
      notes: {
        gst: 'Placement fees, no-bypass charges and the business first hire (₹499, and a guarantee added later, each its own invoice) carry GST at the GST setting · ₹499 registration fees carry no GST · monthly filing assumed — the CA may choose quarterly · a business refund returns the fee only — its GST stays owed until the CA answers (no credit note yet)',
        referral: `Referral payouts are commission: Finance is warned before a partner crosses ${rupees(limit)} in a financial year · deducting TDS waits for the CA`,
      },
    };
  }

  /**
   * GST data in the GSTR-1 layout: one row per invoice, with exactly the
   * CGST/SGST/IGST split printed on the stored invoice (invoiceGstSplit).
   * Fee-only business refunds are not credit notes, so none are listed.
   */
  async gstr1Csv(monthValue: unknown): Promise<{ filename: string; csv: string }> {
    const month = this.month(monthValue);
    const [invoices, bypass, firstHire, policy] = await Promise.all([this.invoicesIn(month), this.bypassInvoicesIn(month), this.paymentInvoicesIn(month), this.pricing.current()]);
    const header = ['Section', 'GSTIN of recipient', 'Receiver name', 'Invoice number', 'Date', 'Value (Rs)', 'Place of supply', 'Reverse charge', 'Rate %', 'Taxable value (Rs)', 'IGST (Rs)', 'CGST (Rs)', 'SGST (Rs)', 'SAC (CA to confirm)', 'Placement'];
    type Line = { at: Date; cells: CsvValue[] };
    const lines: Line[] = invoices.map((i) => {
      const gstin = i.business?.gstNumber ?? null;
      const t = invoiceGstSplit(i.gstAmount, i.gstPercentAtCreation ?? policy.gstPercent);
      return { at: i.paidAt!, cells: [gstin ? 'B2B' : 'B2C', gstin ?? '', i.business?.gstLegalName ?? i.business?.legalName ?? i.business?.name ?? '', i.invoiceCode ?? '', istDay(i.paidAt!), rupees(i.placementFee + i.gstAmount), '29-Karnataka', 'N', i.gstPercentAtCreation ?? policy.gstPercent, rupees(i.placementFee), rupees(t.igstAmountPaise), rupees(t.cgstAmountPaise), rupees(t.sgstAmountPaise), '998512', i.code] };
    });
    for (const b of bypass) {
      const gstin = b.business?.gstNumber ?? null;
      const t = invoiceGstSplit(b.gstPaise, b.gstPercent);
      lines.push({ at: b.at, cells: [gstin ? 'B2B' : 'B2C', gstin ?? '', b.business?.gstLegalName ?? b.business?.legalName ?? b.business?.name ?? '', b.invoiceCode, istDay(b.at), rupees(b.totalPaise), '29-Karnataka', 'N', b.gstPercent, rupees(b.taxablePaise), rupees(t.igstAmountPaise), rupees(t.cgstAmountPaise), rupees(t.sgstAmountPaise), '998512', `No-bypass charge ${b.code}`] });
    }
    for (const f of firstHire) {
      const gstin = f.business?.gstNumber ?? null;
      const rate = f.feePaise > 0 ? Math.round((f.gstPaise * 100) / f.feePaise) : 0;
      const t = invoiceGstSplit(f.gstPaise, f.placement?.gstPercentAtCreation ?? rate);
      lines.push({ at: f.at, cells: [gstin ? 'B2B' : 'B2C', gstin ?? '', f.business?.gstLegalName ?? f.business?.legalName ?? f.business?.name ?? '', f.invoiceCode ?? '', istDay(f.at), rupees(f.feePaise + f.gstPaise), '29-Karnataka', 'N', f.placement?.gstPercentAtCreation ?? rate, rupees(f.feePaise), rupees(t.igstAmountPaise), rupees(t.cgstAmountPaise), rupees(t.sgstAmountPaise), '998512', f.type === 'guarantee_upgrade' ? `First hire guarantee ${f.placement?.code ?? f.code}` : `First hire ${f.code}`] });
    }
    lines.sort((a, b) => a.at.getTime() - b.at.getTime());
    return { filename: `gstr1-data-${month}.csv`, csv: toCsv(header, lines.map((l) => l.cells)) };
  }

  /** TDS registers: TDS businesses took from our fees, and referral commission against the TDS limit (financial year of the month). */
  async tdsCsv(monthValue: unknown): Promise<{ filename: string; csv: string }> {
    const month = this.month(monthValue);
    const { to } = monthBounds(month);
    const fy = financialYear(to);
    const policy = await this.pricing.current();
    const [taken, payouts] = await Promise.all([
      this.prisma.tdsReceivable.findMany({
        where: { recordedAt: { gte: fy.from, lte: to } },
        select: { amountPaise: true, sectionNote: true, status: true, recordedAt: true, payment: { select: { amount: true, bankUtr: true } }, placement: { select: { code: true, invoiceCode: true, placementFee: true, gstAmount: true, invoiceFeePaise: true, invoiceGstPaise: true, business: { select: { name: true, gstNumber: true } } } } },
        orderBy: { recordedAt: 'asc' },
      }),
      this.prisma.payment.findMany({
        where: { type: 'referral_payout', status: { in: RECEIVED_STATUSES }, paidAt: { gte: fy.from, lte: to } },
        select: { amount: true, paidAt: true, bankUtr: true, code: true, referral: { select: { code: true, name: true } } },
        orderBy: { paidAt: 'asc' },
      }),
    ]);
    const header = ['Register', 'Date', 'Party', 'GSTIN', 'Invoice / payout', 'Amount (Rs)', 'TDS (Rs)', 'Section / note', 'Status', 'Running total this year (Rs)', 'UTR'];
    const rows: CsvValue[][] = taken.map((t) => [
      'TDS taken by businesses from our fees', istDay(t.recordedAt), t.placement?.business?.name ?? '', t.placement?.business?.gstNumber ?? '', t.placement?.invoiceCode ?? t.placement?.code ?? '',
      rupees(t.placement ? invoicedOnPlacement(t.placement).totalPaise : 0), rupees(t.amountPaise), t.sectionNote, t.status === 'certificate_received' ? 'Certificate received' : 'Certificate due', '', t.payment?.bankUtr ?? '',
    ]);
    const running = new Map<string, number>();
    for (const p of payouts) {
      const key = p.referral?.code ?? p.code;
      const total = (running.get(key) ?? 0) + p.amount;
      running.set(key, total);
      rows.push(['Referral commission (TDS by us — CA to confirm)', istDay(p.paidAt!), `${p.referral?.code ?? ''} ${p.referral?.name ?? ''}`.trim(), '', p.code, rupees(p.amount), '0.00', `Limit ${rupees(policy.referralTdsYearlyLimitPaise)} a year`, total > policy.referralTdsYearlyLimitPaise ? 'Over the limit — ask the CA' : 'Below the limit', rupees(total), p.bankUtr ?? '']);
    }
    return { filename: `tds-registers-${fy.label}-to-${month}.csv`, csv: toCsv(header, rows) };
  }

  /** Tax summary for the CA ("Download for the CA" on Tax): the month's GST lines and TDS. */
  async taxCsv(monthValue: unknown, now = new Date()): Promise<{ filename: string; csv: string }> {
    const view = await this.tax(monthValue, now);
    const rows: CsvValue[][] = [
      ['GST', 'Placement invoices', view.gst.placementFees.count, rupees(view.gst.placementFees.feePaise), rupees(view.gst.placementFees.gstPaise)],
      ['GST', 'No-bypass charge invoices', view.gst.bypassCharges.count, rupees(view.gst.bypassCharges.feePaise), rupees(view.gst.bypassCharges.gstPaise)],
      ['GST', 'First hire invoices (₹499 and guarantees added)', view.gst.firstHire.count, rupees(view.gst.firstHire.feePaise), rupees(view.gst.firstHire.gstPaise)],
      ['GST', 'Business refunds (fee only — GST stays owed until the CA answers)', view.gst.creditNotes.count, rupees(-view.gst.creditNotes.feePaise), '0.00'],
      ['GST', 'GST to pay', '', '', rupees(view.gst.payablePaise)],
      ['GST', '₹499 registration receipts (no GST)', view.gst.receipts.count, '', '0.00'],
      ...view.tdsReceivable.map((t) => ['TDS taken by businesses', `${t.business ?? ''} · ${t.invoiceCode ?? t.placementCode ?? ''}`, 1, '', rupees(t.amountPaise)] as CsvValue[]),
      ...view.referralTds.rows.map((r) => ['Referral commission this year', `${r.code ?? ''} ${r.name ?? ''}`.trim(), r.payouts, rupees(r.paidThisYearPaise), r.status] as CsvValue[]),
      ...view.dates.map((d) => ['Due date', d.label, '', d.due, d.what] as CsvValue[]),
    ];
    return { filename: `tax-${view.month}.csv`, csv: toCsv(['Area', 'What', 'Count', 'Value (Rs)', 'Tax (Rs) / status'], rows) };
  }

  /** The books for a month: every rupee in and out, with invoice, receipt and UTR. */
  async booksCsv(monthValue: unknown): Promise<{ filename: string; csv: string }> {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const [received, bypass, out, expenses, salaries, returns, unmatched, matchedLater, setAside] = await Promise.all([
      this.prisma.payment.findMany({
        where: { type: { in: ['activation', 'reactivation', 'activation_balance', 'placement_fee', 'replacement_upgrade', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'] }, status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
        select: { code: true, type: true, laterVacancy: true, amount: true, confirmedAt: true, confirmedBy: true, paidAt: true, bankUtr: true, method: true, invoiceCode: true, invoiceGstPaise: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { name: true } }, placement: { select: { code: true, invoiceCode: true, placementFee: true, gstAmount: true, firstHirePlan: true, firstHireCreditPaise: true, invoiceGstPaise: true, business: { select: { name: true } } } }, tdsReceivable: { select: { amountPaise: true } } },
      }),
      this.bypassInvoicesIn(month),
      this.prisma.payment.findMany({
        where: { type: { in: OUT_TYPES }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: from, lte: to } },
        select: { code: true, type: true, amount: true, paidAt: true, bankUtr: true, refundKind: true, jobSeeker: { select: { code: true, name: true } }, referral: { select: { code: true, name: true } }, business: { select: { name: true } }, placement: { select: { code: true, invoiceCode: true, business: { select: { name: true } } } } },
      }),
      this.prisma.expense.findMany({ where: { status: 'paid', paidAt: { gte: from, lte: to } }, select: { code: true, category: true, supplier: true, description: true, amountPaise: true, gstPaise: true, paidAt: true, paidFrom: true, paymentReference: true } }),
      this.prisma.payrollLine.findMany({ where: { status: 'paid', paidAt: { gte: from, lte: to } }, select: { staffCode: true, name: true, netPaise: true, paidAt: true, utr: true, paidFrom: true, run: { select: { month: true } } } }),
      this.prisma.bankCredit.findMany({ where: { status: 'returned', returnedAt: { gte: from, lte: to } }, select: { bankUtr: true, amountPaise: true, returnedAt: true, returnedUtr: true, payerName: true } }),
      this.prisma.bankCredit.findMany({ where: { status: 'unmatched', receivedAt: { gte: from, lte: to } }, select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true } }),
      // In the bank this month, matched after the month closed and booked in a later month: still shown here, marked.
      this.prisma.bankCredit.findMany({
        where: { status: 'matched', receivedAt: { gte: from, lte: to }, matchedPayment: { confirmedAt: { gt: to } } },
        select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, matchedPayment: { select: { code: true, confirmedAt: true } } },
      }),
      // In the bank but not Laboura's money (set aside): a line of its own, never income.
      this.prisma.bankCredit.findMany({ where: { status: 'ignored', receivedAt: { gte: from, lte: to } }, select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, ignoredReason: true } }),
    ]);
    type Row = { at: Date; cells: CsvValue[] };
    const lines: Row[] = [];
    for (const p of received) {
      // A ₹0 fee covered by the ₹499 first hire is not money in: the ₹499 has its own line (4 Dec 2026).
      if (isCoveredByFirstHire(p)) continue;
      const at = p.confirmedAt ?? p.paidAt!;
      const isUpgrade = p.type === 'replacement_upgrade';
      // 1 Dec 2026: the business's ₹499 first hire and a first hire adding the guarantee are business money.
      const isFirstHire = p.type === 'first_hire_fee';
      const isGuarantee = p.type === 'guarantee_upgrade';
      const isFee = p.type === 'placement_fee' || isUpgrade || isGuarantee;
      const isPosition = p.type === 'position_fee';
      const isBusiness = isFee || isFirstHire || isPosition;
      // The same GST rule as the money totals and the P&L (receivedGstPaise, audit 4 Dec 2026): none on
      // either ₹499; a first-hire balance or guarantee carries the placement's GST; a ₹499 first hire
      // carries none even after it later took the guarantee (its upgrade payment carries it).
      const gst = receivedGstPaise(p);
      const party = isBusiness ? (p.placement?.business?.name ?? p.business?.name ?? '') : `${p.jobSeeker?.code ?? ''} ${p.jobSeeker?.name ?? ''}`.trim();
      const what = isUpgrade ? 'Replacement salary difference' : isGuarantee ? 'First hire · guarantee added' : isFirstHire ? (p.laterVacancy ? 'Later vacancy ₹499 upfront (business)' : 'First hire ₹499 (business)') : isPosition ? 'Position fee (Laboura app)' : isFee ? 'Placement fee' : 'Registration fee';
      // An invoice issued on the payment itself (the business ₹499, a guarantee added later) first.
      const ref = p.invoiceCode ?? (isFee ? (p.placement?.invoiceCode ?? p.code) : p.code);
      lines.push({ at, cells: [istDay(at), 'In', what, party, ref, rupees(p.amount), rupees(gst), rupees(p.tdsReceivable?.amountPaise ?? 0), p.bankUtr ?? '', paidByLabel(p.method)] });
    }
    for (const b of bypass) {
      lines.push({ at: b.at, cells: [istDay(b.at), 'In', 'No-bypass charge', b.business?.name ?? '', b.invoiceCode, rupees(b.payment.amount), rupees(b.gstPaise), rupees(b.payment.tdsReceivable?.amountPaise ?? 0), b.payment.bankUtr ?? '', paidByLabel(b.payment.method)] });
    }
    for (const p of out) {
      // S5 (5 Dec 2026): a business's ₹499 first hire refunded (nobody selected in time) has no
      // placement and no job seeker: it is the business's refund, with the business as the party.
      const firstHireRefund = p.type === 'refund' && !p.placement && !p.jobSeeker && (p.refundKind === 'first_hire_unfilled' || Boolean(p.business));
      const what =
        p.type === 'referral_payout' ? 'Referral payout' : p.type === 'duplicate_refund' ? 'Paid twice · extra refunded' : p.placement ? 'Business refund' : firstHireRefund ? (p.refundKind === 'position_fee' ? 'Position fee refund (Laboura app)' : 'Business first-hire refund') : 'Registration refund';
      const party = p.referral ? `${p.referral.code} ${p.referral.name}` : p.placement ? (p.placement.business?.name ?? p.placement.code) : firstHireRefund ? (p.business?.name ?? '') : `${p.jobSeeker?.code ?? ''} ${p.jobSeeker?.name ?? ''}`.trim();
      lines.push({ at: p.paidAt!, cells: [istDay(p.paidAt!), 'Out', what, party, p.placement?.invoiceCode ? `${p.code} (against ${p.placement.invoiceCode})` : p.code, rupees(-p.amount), '', '', p.bankUtr ?? '', 'UPI'] });
    }
    for (const e of expenses) lines.push({ at: e.paidAt!, cells: [istDay(e.paidAt!), 'Out', `Expense · ${e.category}`, e.supplier, e.code, rupees(-e.amountPaise), rupees(e.gstPaise), '', e.paymentReference ?? '', e.paidFrom ?? ''] });
    for (const l of salaries) lines.push({ at: l.paidAt!, cells: [istDay(l.paidAt!), 'Out', `Salary · ${monthLabel(l.run.month)}`, `${l.staffCode} ${l.name}`, '', rupees(-l.netPaise), '', '', l.utr ?? '', l.paidFrom ?? ''] });
    for (const r of returns) lines.push({ at: r.returnedAt!, cells: [istDay(r.returnedAt!), 'Out', 'Unclaimed money returned', r.payerName ?? '', `Credit ${r.bankUtr}`, rupees(-r.amountPaise), '', '', r.returnedUtr ?? '', 'UPI'] });
    for (const c of matchedLater) {
      const booked = monthLabel(istDay(c.matchedPayment!.confirmedAt!).slice(0, 7));
      lines.push({ at: c.receivedAt, cells: [istDay(c.receivedAt), 'In', `Matched later, booked in ${booked}`, c.payerName ?? '', c.matchedPayment?.code ?? '', rupees(c.amountPaise), '', '', c.bankUtr, 'UPI'] });
    }
    for (const c of setAside) {
      lines.push({ at: c.receivedAt, cells: [istDay(c.receivedAt), 'In', "Held, not Laboura's (set aside)", [c.payerName, c.ignoredReason].filter(Boolean).join(' · '), `Credit ${c.bankUtr}`, rupees(c.amountPaise), '', '', c.bankUtr, 'UPI'] });
    }
    for (const u of unmatched) lines.push({ at: u.receivedAt, cells: [istDay(u.receivedAt), 'In', 'Not matched yet', u.payerName ?? '', '', rupees(u.amountPaise), '', '', u.bankUtr, 'UPI'] });
    // S4 (5 Dec 2026): the "In" side of money that came in and went back out — a credit returned to
    // the payer and a duplicate ₹499 (its refund is an "Out" line above) — so the file's net equals
    // the bank's movement.
    const [returnedIn, duplicatesIn] = await Promise.all([
      this.prisma.bankCredit.findMany({ where: { status: 'returned', receivedAt: { gte: from, lte: to } }, select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, returnedUtr: true } }),
      this.prisma.bankCredit.findMany({
        where: { status: 'matched', receivedAt: { gte: from, lte: to }, matchedPayment: { type: 'duplicate_refund' } },
        select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, matchedPayment: { select: { code: true, jobSeeker: { select: { code: true, name: true } } } } },
      }),
    ]);
    for (const c of returnedIn) {
      lines.push({ at: c.receivedAt, cells: [istDay(c.receivedAt), 'In', 'Unclaimed money (returned to the payer)', c.payerName ?? '', `Credit ${c.bankUtr}`, rupees(c.amountPaise), '', '', c.bankUtr, 'UPI'] });
    }
    for (const c of duplicatesIn) {
      const js = c.matchedPayment?.jobSeeker;
      const party = js ? `${js.code} ${js.name}`.trim() : (c.payerName ?? '');
      lines.push({ at: c.receivedAt, cells: [istDay(c.receivedAt), 'In', 'Paid twice (₹499 again, to refund)', party, c.matchedPayment?.code ?? `Credit ${c.bankUtr}`, rupees(c.amountPaise), '', '', c.bankUtr, 'UPI'] });
    }
    lines.sort((a, b) => a.at.getTime() - b.at.getTime());
    return {
      filename: `books-${month}.csv`,
      csv: toCsv(['Date', 'In / out', 'What', 'Party', 'Invoice / receipt / code', 'Amount (Rs)', 'GST (Rs)', 'TDS (Rs)', 'UTR / reference', 'Paid by'], lines.map((l) => l.cells)),
    };
  }
}
