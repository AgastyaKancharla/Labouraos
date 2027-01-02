import { LATER_VACANCY_WORDS } from '../first-hire/later-vacancy';
import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { refundBasis } from '../placement/chain-refund';
import { invoiceGstSplit } from '../placement/invoice-gst-split';
import { invoicedOnPlacement } from '../placement/placement-invoice';
import { PricingService } from '../pricing/pricing.service';
import { CsvValue, rupees, toCsv } from './finance-csv';
import { istDay } from './finance-rules';
import { isMonthKey, monthBounds } from './payroll-rules';
import { CaInvoice, pdfRupees } from './ca-pack/invoice-pdf';
import { paidByLabel } from './finance-tax.service';

/** The most invoices one pack ZIP holds (a month is nowhere near this; it caps memory and time). */
export const CA_PACK_MAX_INVOICES = 3000;
export const CA_PACK_AUDIT_ACTION = 'finance.ca_pack_downloaded';
export const CA_PACK_AUDIT_ENTITY = 'ca_pack';

const MONEY_IN_TYPES = ['activation', 'reactivation', 'activation_balance', 'placement_fee', 'replacement_upgrade', 'first_hire_fee', 'guarantee_upgrade', 'position_fee', 'bypass_charge'];
const REFUND_TYPES = ['refund', 'duplicate_refund'];
const PAYOUT_TYPES = ['referral_payout'];
const SAC_ON_INVOICE = '9985';

export type CaPackFile = 'invoices-register' | 'receipts' | 'refunds' | 'payouts' | 'invoices-zip';

interface Actor {
  id: string;
  role: string;
}

/**
 * The month-end pack for the company's CA (read only): the invoices register, receipts matched to bank
 * credits, refunds (with the credit note position), referral payouts and a ZIP of every invoice as a
 * PDF. Finance and the CEO download it and put it in the shared Drive folder; nothing is sent from
 * here. Only columns the books already hold are used. No phone number of anyone is in any file, and
 * nothing here writes to a money record: only the audit row of the download itself.
 */
@Injectable()
export class CaPackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
  ) {}

  month(value: unknown): string {
    if (!isMonthKey(value)) throw new BadRequestException('month must look like 2026-10');
    return value;
  }

  /** Every download is audit-logged before it starts: who, which file, which month, how many rows (no personal data). */
  async record(actor: Actor, file: CaPackFile, month: string, rows: number): Promise<void> {
    await this.audit.log({
      actorId: actor.id,
      action: CA_PACK_AUDIT_ACTION,
      entityType: CA_PACK_AUDIT_ENTITY,
      entityCode: month,
      after: { file, month, rows, role: actor.role },
    });
  }

  // Invoices ----------------------------------------------------------------

  private async supplier() {
    const policy = await this.pricing.current();
    return {
      policy,
      supplier: {
        legalName: policy.companyLegalName?.trim() || process.env.COMPANY_LEGAL_NAME?.trim() || 'Laboura Private Limited',
        gstin: policy.companyGstin?.trim() || process.env.COMPANY_GSTIN || 'GSTIN_PENDING_REGISTRATION',
        address: policy.companyAddress?.trim() || process.env.COMPANY_ADDRESS || 'Bengaluru, Karnataka, India',
      },
    };
  }

  /**
   * Every invoice issued in the month, oldest first: the same three kinds, and the same month rule, as the
   * GSTR-1 data (placement fees by the day paid, the business's Rs 499 first hire and a guarantee added
   * later by the day the bank confirmed them, no-bypass charges). Only invoices already issued: nothing
   * here makes a new invoice number.
   */
  async invoicesIn(monthValue: unknown, limit = CA_PACK_MAX_INVOICES + 1): Promise<CaInvoice[]> {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const { policy, supplier } = await this.supplier();
    const businessSelect = { code: true, name: true, gstNumber: true, address: true, city: true } as const;
    const [placements, payments, charges] = await Promise.all([
      this.prisma.placement.findMany({
        where: { paidAt: { gte: from, lte: to }, invoiceCode: { not: null } },
        select: {
          code: true, invoiceCode: true, paidAt: true, placementFee: true, gstAmount: true, invoiceFeePaise: true, invoiceGstPaise: true,
          gstPercentAtCreation: true, feePercentAtCreation: true, agreedSalary: true, salaryUpgradeDifferencePaise: true, replacedSalaryPaise: true,
          firstHirePlan: true, firstHireCreditPaise: true, appPositionId: true,
          business: { select: businessSelect }, jobSeeker: { select: { code: true, name: true } }, vacancy: { select: { tradeSkill: true } },
        },
        orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
        take: limit,
      }),
      this.prisma.payment.findMany({
        where: { invoiceCode: { not: null }, status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
        select: {
          code: true, type: true, laterVacancy: true, amount: true, invoiceCode: true, invoiceFeePaise: true, invoiceGstPaise: true, confirmedAt: true, paidAt: true,
          business: { select: businessSelect }, placement: { select: { code: true, gstPercentAtCreation: true, business: { select: businessSelect } } },
        },
        orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
        take: limit,
      }),
      this.prisma.payment.findMany({
        where: { type: 'bypass_charge', status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
        select: { id: true, confirmedAt: true, paidAt: true },
        take: limit,
      }),
    ]);
    const bypass = charges.length
      ? await this.prisma.bypassCharge.findMany({ where: { paymentId: { in: charges.map((c) => c.id) }, status: { not: 'cancelled' } } })
      : [];
    const paymentAt = new Map(charges.map((c) => [c.id, c.confirmedAt ?? c.paidAt!]));
    const bypassBusinesses = bypass.length
      ? await this.prisma.business.findMany({ where: { id: { in: [...new Set(bypass.map((b) => b.businessId))] } }, select: { id: true, ...businessSelect } })
      : [];
    const bizById = new Map(bypassBusinesses.map((b) => [b.id, b]));

    const out: CaInvoice[] = [];
    const base = { supplier, igstPaise: 0, sac: SAC_ON_INVOICE };
    for (const p of placements) {
      const invoiced = invoicedOnPlacement(p);
      const gstPercent = p.gstPercentAtCreation ?? policy.gstPercent;
      const feePercent = p.feePercentAtCreation ?? policy.placementFeePercent;
      const split = invoiceGstSplit(invoiced.gstPaise, gstPercent);
      const trade = p.vacancy.tradeSkill;
      out.push({
        ...base,
        invoiceNumber: p.invoiceCode!, at: p.paidAt!, kind: 'placement_fee', kindLabel: 'Placement fee', reference: p.code,
        business: { code: p.business.code, name: p.business.name, gstin: p.business.gstNumber, address: p.business.address, city: p.business.city },
        placementLine: `Placement ${p.code} - ${p.jobSeeker.name} (${p.jobSeeker.code}) - ${trade} - salary ${pdfRupees(p.agreedSalary)} a month`,
        description: p.salaryUpgradeDifferencePaise
          ? `Replacement salary difference for trade: ${trade} (${feePercent}% of ${pdfRupees(p.salaryUpgradeDifferencePaise)} a month more than ${pdfRupees(p.replacedSalaryPaise ?? 0)})`
          : p.firstHireCreditPaise > 0 && !p.appPositionId
            ? `Placement fee for trade: ${trade} (${feePercent}% of monthly salary, less the ${p.firstHirePlan ? 'first-hire' : 'advance'} ${pdfRupees(p.firstHireCreditPaise)} already invoiced)`
            : `Placement fee for trade: ${trade} (${feePercent}% of monthly salary)`,
        taxablePaise: invoiced.feePaise, gstPercent, cgstPaise: split.cgstAmountPaise, sgstPaise: split.sgstAmountPaise, totalPaise: invoiced.totalPaise,
      });
    }
    for (const f of payments) {
      const biz = f.business ?? f.placement?.business;
      if (!biz) continue;
      const feePaise = f.invoiceFeePaise ?? f.amount - (f.invoiceGstPaise ?? 0);
      const gstPaise = f.invoiceGstPaise ?? 0;
      const rate = f.placement?.gstPercentAtCreation ?? (feePaise > 0 ? Math.round((gstPaise * 100) / feePaise) : 0);
      const split = invoiceGstSplit(gstPaise, rate);
      const guarantee = f.type === 'guarantee_upgrade';
      out.push({
        ...base,
        invoiceNumber: f.invoiceCode!, at: f.confirmedAt ?? f.paidAt!, kind: guarantee ? 'first_hire_guarantee' : f.type === 'first_hire_fee' ? 'first_hire' : 'other_payment',
        kindLabel: guarantee ? 'First hire guarantee' : f.type === 'first_hire_fee' ? (f.laterVacancy ? 'Later vacancy' : 'First hire') : f.type === 'position_fee' ? 'Position fee' : 'Payment invoice', reference: f.code,
        business: { code: biz.code, name: biz.name, gstin: biz.gstNumber, address: biz.address, city: biz.city },
        placementLine: null,
        description: guarantee ? 'Guarantee added to the first hire (fee and GST less the first-hire amount already invoiced)' : f.type === 'first_hire_fee' && f.laterVacancy ? LATER_VACANCY_WORDS : f.type === 'first_hire_fee' ? 'First hire fee (first person only)' : f.type === 'position_fee' ? 'Interview and hiring fee for one position (Laboura app)' : 'Fee as invoiced',
        taxablePaise: feePaise, gstPercent: rate, cgstPaise: split.cgstAmountPaise, sgstPaise: split.sgstAmountPaise, totalPaise: feePaise + gstPaise,
      });
    }
    for (const c of bypass) {
      const biz = bizById.get(c.businessId);
      if (!biz) continue;
      const split = invoiceGstSplit(c.gstPaise, c.gstPercent);
      out.push({
        ...base,
        invoiceNumber: c.invoiceCode, at: paymentAt.get(c.paymentId!)!, kind: 'no_bypass', kindLabel: 'No-bypass charge', reference: c.code,
        business: { code: biz.code, name: biz.name, gstin: biz.gstNumber, address: biz.address, city: biz.city },
        placementLine: null,
        description: `No-bypass charge (agreement): placement fee ${c.feePercent}% of monthly salary + ${c.penaltyPercent}% of the fee`,
        taxablePaise: c.feePaise + c.penaltyPaise, gstPercent: c.gstPercent, cgstPaise: split.cgstAmountPaise, sgstPaise: split.sgstAmountPaise, totalPaise: c.totalPaise,
      });
    }
    out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.invoiceNumber.localeCompare(b.invoiceNumber));
    return out;
  }

  /** The invoices of a month for the ZIP: refuses (413) a month over the cap instead of building a huge file. */
  async invoicesForZip(monthValue: unknown): Promise<CaInvoice[]> {
    const rows = await this.invoicesIn(monthValue);
    if (rows.length > CA_PACK_MAX_INVOICES) throw new PayloadTooLargeException(`More than ${CA_PACK_MAX_INVOICES} invoices in the month: download the register and ask for the ZIP in parts`);
    return rows;
  }

  registerCsv(month: string, invoices: readonly CaInvoice[]): { filename: string; csv: string; rows: number } {
    const header = ['Invoice number', 'Date', 'Type', 'Business code', 'Business', 'GSTIN of business', 'B2B / B2C', 'Reference', 'Taxable value (Rs)', 'GST rate %', 'CGST (Rs)', 'SGST (Rs)', 'IGST (Rs)', 'GST total (Rs)', 'Invoice total (Rs)', 'SAC on invoice (CA to confirm)'];
    const rows: CsvValue[][] = invoices.map((i) => [
      i.invoiceNumber, istDay(i.at), i.kindLabel, i.business.code, i.business.name, i.business.gstin ?? '', i.business.gstin ? 'B2B' : 'B2C', i.reference,
      rupees(i.taxablePaise), i.gstPercent, rupees(i.cgstPaise), rupees(i.sgstPaise), rupees(i.igstPaise), rupees(i.cgstPaise + i.sgstPaise + i.igstPaise), rupees(i.totalPaise), i.sac,
    ]);
    const sum = (pick: (i: CaInvoice) => number) => invoices.reduce((s, i) => s + pick(i), 0);
    const lines = [...rows, ['Total', '', '', '', '', '', '', '', rupees(sum((i) => i.taxablePaise)), '', rupees(sum((i) => i.cgstPaise)), rupees(sum((i) => i.sgstPaise)), rupees(sum((i) => i.igstPaise)), rupees(sum((i) => i.cgstPaise + i.sgstPaise + i.igstPaise)), rupees(sum((i) => i.totalPaise)), '']];
    return { filename: `invoices-register-${month}.csv`, csv: toCsv(header, lines), rows: invoices.length };
  }

  async invoicesRegister(monthValue: unknown): Promise<{ filename: string; csv: string; rows: number }> {
    const month = this.month(monthValue);
    return this.registerCsv(month, await this.invoicesIn(month, 20000));
  }

  // Receipts matched to bank credits ------------------------------------------

  async receiptsCsv(monthValue: unknown): Promise<{ filename: string; csv: string; rows: number }> {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const [payments, credits] = await Promise.all([
      this.prisma.payment.findMany({
        where: { type: { in: MONEY_IN_TYPES }, status: { in: RECEIVED_STATUSES }, OR: [{ confirmedAt: { gte: from, lte: to } }, { confirmedAt: null, paidAt: { gte: from, lte: to } }] },
        select: {
          code: true, type: true, amount: true, method: true, confirmedBy: true, confirmedAt: true, paidAt: true, bankUtr: true, invoiceCode: true,
          jobSeeker: { select: { code: true, name: true } }, business: { select: { code: true, name: true } },
          placement: { select: { code: true, invoiceCode: true, business: { select: { code: true, name: true } } } },
          bankCredit: { select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true } },
          tdsReceivable: { select: { amountPaise: true } },
        },
        orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.bankCredit.findMany({
        where: { status: { in: ['unmatched', 'ignored'] }, receivedAt: { gte: from, lte: to } },
        select: { bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, status: true, ignoredReason: true },
        orderBy: { receivedAt: 'asc' },
      }),
    ]);
    const header = ['Date', 'Receipt / payment code', 'What', 'Party', 'Invoice number', 'Amount received (Rs)', 'Paid by', 'Confirmed by', 'Bank credit UTR', 'Bank credit date', 'Bank credit amount (Rs)', 'Bank payer name', 'Credit less payment (Rs)', 'TDS deducted by payer (Rs)', 'Match'];
    const what = (type: string) => ({ activation: 'Registration fee', reactivation: 'Registration fee (again)', activation_balance: 'Registration fee balance', placement_fee: 'Placement fee', replacement_upgrade: 'Replacement salary difference', first_hire_fee: 'First hire (business)', position_fee: 'Position fee (Laboura app)', guarantee_upgrade: 'First hire guarantee added', bypass_charge: 'No-bypass charge' })[type] ?? type;
    type Row = { at: Date; cells: CsvValue[] };
    const lines: Row[] = payments.map((p) => {
      const at = p.confirmedAt ?? p.paidAt!;
      const biz = p.placement?.business ?? p.business;
      const party = biz ? `${biz.code} ${biz.name}` : `${p.jobSeeker?.code ?? ''} ${p.jobSeeker?.name ?? ''}`.trim();
      const c = p.bankCredit;
      return {
        at,
        cells: [
          istDay(at), p.code, what(p.type), party, p.invoiceCode ?? p.placement?.invoiceCode ?? '', rupees(p.amount), paidByLabel(p.method), p.confirmedBy ?? '',
          c?.bankUtr ?? p.bankUtr ?? '', c ? istDay(c.receivedAt) : '', c ? rupees(c.amountPaise) : '', c?.payerName ?? '', c ? rupees(c.amountPaise - p.amount) : '', rupees(p.tdsReceivable?.amountPaise ?? 0),
          c ? 'Matched to a bank credit' : 'No bank credit on file (card, or recorded outside the app)',
        ],
      };
    });
    for (const c of credits) {
      lines.push({ at: c.receivedAt, cells: [istDay(c.receivedAt), '', c.status === 'ignored' ? "Set aside (not Laboura's money)" : 'Bank credit not matched yet', c.payerName ?? '', '', '', '', '', c.bankUtr, istDay(c.receivedAt), rupees(c.amountPaise), c.payerName ?? '', '', '', c.status === 'ignored' ? `Set aside: ${c.ignoredReason ?? ''}`.trim() : 'Not matched'] });
    }
    lines.sort((a, b) => a.at.getTime() - b.at.getTime());
    return { filename: `receipts-bank-match-${month}.csv`, csv: toCsv(header, lines.map((l) => l.cells)), rows: lines.length };
  }

  // Refunds and the credit note position --------------------------------------

  async refundsCsv(monthValue: unknown): Promise<{ filename: string; csv: string; rows: number }> {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const refunds = await this.prisma.payment.findMany({
      where: { type: { in: REFUND_TYPES }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: from, lte: to } },
      select: {
        code: true, type: true, amount: true, paidAt: true, bankUtr: true, refundKind: true, refundParts: true, refundsPaymentId: true,
        jobSeeker: { select: { code: true, name: true } }, business: { select: { code: true, name: true } },
        placement: { select: { code: true, invoiceCode: true, placementFee: true, gstAmount: true, business: { select: { code: true, name: true } } } },
      },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    });
    const originalIds = refunds.map((r) => r.refundsPaymentId).filter((id): id is string => Boolean(id));
    const originals = originalIds.length ? await this.prisma.payment.findMany({ where: { id: { in: originalIds } }, select: { id: true, code: true, invoiceCode: true } }) : [];
    const original = new Map(originals.map((o) => [o.id, o]));
    const header = ['Refund date', 'Refund code', 'What', 'Party', 'Against invoice', 'Against payment', 'Refund paid (Rs)', 'Fee on the invoice refunded (Rs)', 'GST on that fee (Rs)', 'Credit note', 'Bank UTR'];
    const lines = refunds.map((r) => {
      const biz = r.placement?.business ?? r.business;
      const orig = r.refundsPaymentId ? original.get(r.refundsPaymentId) : undefined;
      const businessRefund = Boolean(r.placement) || Boolean(r.business);
      const basis = r.placement ? refundBasis(r.refundParts, r.placement) : null;
      const kind = r.type === 'duplicate_refund' ? 'Paid twice (extra refunded)' : r.placement ? 'Business refund' : r.business ? 'Business first-hire refund' : 'Registration refund';
      return [
        istDay(r.paidAt!), r.code, kind, biz ? `${biz.code} ${biz.name}` : `${r.jobSeeker?.code ?? ''} ${r.jobSeeker?.name ?? ''}`.trim(),
        r.placement?.invoiceCode ?? orig?.invoiceCode ?? '', orig?.code ?? '', rupees(r.amount), basis ? rupees(basis.feePaise) : '', basis ? rupees(basis.gstPaise) : '',
        // The position as the books keep it (owner decision 11 Nov): a business refund returns the fee only and no credit note is issued until the CA answers.
        businessRefund ? 'Not issued yet (CA to confirm GST on business refunds)' : 'None (no GST on a Rs 499 registration)',
        r.bankUtr ?? '',
      ] as CsvValue[];
    });
    return { filename: `refunds-credit-notes-${month}.csv`, csv: toCsv(header, lines), rows: lines.length };
  }

  // Referral payouts and rewards ------------------------------------------------

  async payoutsCsv(monthValue: unknown): Promise<{ filename: string; csv: string; rows: number }> {
    const month = this.month(monthValue);
    const { from, to } = monthBounds(month);
    const payouts = await this.prisma.payment.findMany({
      where: { type: { in: PAYOUT_TYPES }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: from, lte: to } },
      select: { code: true, type: true, amount: true, paidAt: true, bankUtr: true, referral: { select: { code: true, name: true } }, jobSeeker: { select: { code: true, name: true } }, placement: { select: { code: true } } },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    });
    const header = ['Date paid', 'Payment code', 'What', 'Paid to', 'Placement', 'Amount (Rs)', 'Bank UTR'];
    const lines = payouts.map((p) => [
      istDay(p.paidAt!), p.code, 'Referral payout',
      p.referral ? `${p.referral.code} ${p.referral.name}` : `${p.jobSeeker?.code ?? ''} ${p.jobSeeker?.name ?? ''}`.trim(), p.placement?.code ?? '', rupees(p.amount), p.bankUtr ?? '',
    ] as CsvValue[]);
    const total = payouts.reduce((s, p) => s + p.amount, 0);
    return { filename: `payouts-${month}.csv`, csv: toCsv(header, [...lines, ['Total', '', '', '', '', rupees(total), '']]), rows: lines.length };
  }
}
