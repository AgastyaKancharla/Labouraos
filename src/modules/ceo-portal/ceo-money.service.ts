import { numberCheckOff } from '../../common/number-proof/no-code-proof';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { isFeePaymentType } from '../payment/fee-payment-types';
import { refundBasis } from '../placement/chain-refund';
import { invoicedOnPlacement, owedOnPlacement } from '../placement/placement-invoice';

const bypassLogger = new Logger('BypassChargeTotals');
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { bankNotLinked } from './bank-not-linked';
import { evaluatePlacementRefundEligibility } from '../placement/placement-refund-eligibility';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import {
  DateRange,
  PageRequest,
  PAYOUT_DUE_STATUSES,
  PAYOUT_TYPES,
  RECEIVED_STATUSES,
  contains,
  daysSince,
  istDayKey,
  sumPaise,
} from './ceo-common';
import { phoneSearchWhere } from '../../common/phone/indian-mobile';

export interface MoneyTotals {
  activationPaise: number;
  activationCount: number;
  placementFeePaise: number;
  placementCount: number;
  gstPaise: number;
  grossPaise: number;
  refundsPaidPaise: number;
  refundsPaidCount: number;
  netPaise: number;
  receivedInclGstPaise: number;
  /** Paid no-bypass charges: the fee + penalty without GST (their GST is in gstPaise). */
  bypassChargePaise: number;
  bypassChargeCount: number;
}

/**
 * Every kind of money coming in for a service: ₹499s, placement fees and the
 * no-bypass charges the CEO raises (invoiced like a fee). The books, FN-Tax
 * and the money-in figures all count the same kinds.
 */
export const MONEY_IN_TYPES = ['activation', 'reactivation', 'activation_balance', 'placement_fee', 'replacement_upgrade', 'bypass_charge', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'];
export { isFeePaymentType };

/**
 * 4 Dec 2026 (live test): a first hire fully covered by the business's ₹499 is confirmed through
 * the fee-paid path with a ₹0 request (`confirmedBy = 'first_hire_credit'`). It is not money in —
 * the ₹499 is, once, on its own payment — so money-in lists, their "matched" counts and the books
 * download leave it out. (The totals still see it, at ₹0, so the placement count is unchanged.)
 */
export const FIRST_HIRE_CREDIT = 'first_hire_credit';
export const NOT_COVERED_BY_FIRST_HIRE: Prisma.PaymentWhereInput = {
  OR: [{ confirmedBy: null }, { confirmedBy: { not: FIRST_HIRE_CREDIT } }],
};
export function isCoveredByFirstHire(p: { type: string; amount: number; confirmedBy?: string | null }): boolean {
  return p.type === 'placement_fee' && p.amount === 0 && p.confirmedBy === FIRST_HIRE_CREDIT;
}

type ReceivedPlacement = { placementFee: number; gstAmount: number; firstHirePlan?: string | null; firstHireCreditPaise?: number | null; invoiceGstPaise?: number | null };

type ReceivedPayment = {
  type: string;
  amount: number;
  /** The GST on the invoice issued on this payment (the business ₹499, a guarantee added later). */
  invoiceGstPaise?: number | null;
  placement: ReceivedPlacement | null;
  /** For a bypass_charge payment: the charge's taxable value (fee + penalty) and GST. */
  bypass?: { taxablePaise: number; gstPaise: number } | null;
};

type PaymentWithPlacement = Pick<ReceivedPayment, 'type' | 'amount' | 'invoiceGstPaise'> & { placement: ReceivedPlacement | null };

/** The fields `receivedGstPaise` reads, for a Prisma `select` of received payments. */
export const RECEIVED_PAYMENT_SELECT = {
  id: true,
  type: true,
  amount: true,
  invoiceGstPaise: true,
  placement: { select: { placementFee: true, gstAmount: true, firstHirePlan: true, firstHireCreditPaise: true, invoiceGstPaise: true } },
} as const;

/**
 * 1 Dec 2026: a business's first hire is paid in parts (the ₹499, then any balance at selection or
 * for the guarantee). Each part counts once, at what was received.
 */
export function isFirstHireMoney(p: { type: string; placement?: { firstHirePlan?: string | null } | null }): boolean {
  return p.type === 'first_hire_fee' || p.type === 'guarantee_upgrade' || (p.type === 'placement_fee' && Boolean(p.placement?.firstHirePlan));
}

/** The rest of a later hire's 15%, after its upfront ₹499 (owner, 31 Dec 2026): the ₹499 is a payment of its own, counted once. */
function isRestOfFee(p: PaymentWithPlacement): boolean {
  return p.type === 'placement_fee' && !p.placement?.firstHirePlan && (p.placement?.firstHireCreditPaise ?? 0) > 0;
}

/**
 * The GST inside one received payment (not a no-bypass charge: its GST is on the charge).
 * One rule for the money totals, the P&L and the books download (audit 4 Dec 2026). Owner,
 * 4 Dec 2026: every first-hire part is invoiced in the month paid, GST per the GST setting.
 * - the job seeker ₹499: none;
 * - the business ₹499: the GST on its own invoice (0 until GST-registered);
 * - a guarantee added later: the GST on its own invoice;
 * - a 15% first-hire balance at selection: the GST on its placement's invoice (net of the ₹499's);
 * - the ₹0 selection of a ₹499 first hire: none (also after it later took the guarantee);
 * - the rest of a later hire's fee after its upfront ₹499: the GST on its placement's invoice;
 * - any other fee: what was received above the placement's fee.
 * Payments from before these invoices existed fall back to the placement's GST.
 */
export function receivedGstPaise(p: PaymentWithPlacement): number {
  // A position bought in the Laboura app: the GST on its own invoice.
  if (p.type === 'position_fee') return p.invoiceGstPaise ?? 0;
  if (isFirstHireMoney(p)) {
    if (p.type === 'first_hire_fee') return p.invoiceGstPaise ?? 0;
    if (p.type === 'guarantee_upgrade') return p.invoiceGstPaise ?? Math.min(p.amount, p.placement?.gstAmount ?? 0);
    if (p.placement?.firstHirePlan === 'starter' || p.amount === 0) return 0;
    return p.placement?.invoiceGstPaise ?? Math.min(p.amount, p.placement?.gstAmount ?? 0);
  }
  if (isRestOfFee(p)) return p.amount === 0 ? 0 : p.placement?.invoiceGstPaise ?? Math.min(p.amount, p.placement?.gstAmount ?? 0);
  if (isFeePaymentType(p.type)) return p.placement ? p.amount - p.placement.placementFee : 0;
  return 0;
}

/**
 * Money in for a period, in integer paise. Placement fees count without GST
 * (the fee and its GST come from the placement); ₹499 activation fees carry
 * no GST (decided); paid no-bypass charges count their fee + penalty, with
 * their GST beside the placement fees' GST, as on FN-Tax; refunds paid are
 * refunds that left the bank in the period.
 */
export function summariseReceived(received: readonly ReceivedPayment[], refundsPaid: readonly { amount: number }[]): MoneyTotals {
  const activation = received.filter((p) => p.type === 'activation' || p.type === 'reactivation' || p.type === 'activation_balance');
  const firstHire = received.filter(isFirstHireMoney);
  const placement = received.filter((p) => isFeePaymentType(p.type) && !isFirstHireMoney(p));
  const bypass = received.filter((p) => p.type === 'bypass_charge');
  const activationPaise = sumPaise(activation.map((p) => p.amount));
  const placementFeePaise =
    sumPaise(placement.map((p) => isRestOfFee(p) ? p.amount - receivedGstPaise(p) : p.placement?.placementFee ?? p.amount - (p.placement?.gstAmount ?? 0))) +
    sumPaise(firstHire.map((p) => p.amount - receivedGstPaise(p)));
  // Only a payment whose charge stands (not cancelled, row found) counts; never the gross amount.
  const counted = bypass.filter((p) => p.bypass);
  const bypassChargePaise = sumPaise(counted.map((p) => p.bypass!.taxablePaise));
  const gstPaise =
    sumPaise(placement.map(receivedGstPaise)) +
    sumPaise(firstHire.map(receivedGstPaise)) +
    sumPaise(counted.map((p) => p.bypass!.gstPaise));
  const refundsPaidPaise = sumPaise(refundsPaid.map((p) => p.amount));
  const grossPaise = activationPaise + placementFeePaise + bypassChargePaise;
  return {
    activationPaise,
    activationCount: activation.length,
    placementFeePaise,
    placementCount: placement.length + firstHire.filter((p) => p.type === 'placement_fee').length,
    gstPaise,
    grossPaise,
    refundsPaidPaise,
    refundsPaidCount: refundsPaid.length,
    netPaise: grossPaise - refundsPaidPaise,
    receivedInclGstPaise: grossPaise + gstPaise,
    bypassChargePaise,
    bypassChargeCount: counted.length,
  };
}

/**
 * Adds each paid no-bypass charge's taxable value and GST to its payment
 * (the charge points at its payment; the payment has no link back). A
 * cancelled charge, or a payment whose charge row is missing, gets `null`
 * and is counted as nothing (a missing row is logged) — never its gross amount.
 */
export async function withBypassCharges<T extends { id: string; type: string }>(
  prisma: Pick<PrismaService, 'bypassCharge'>,
  payments: readonly T[],
): Promise<(T & { bypass: { taxablePaise: number; gstPaise: number } | null })[]> {
  const ids = payments.filter((p) => p.type === 'bypass_charge').map((p) => p.id);
  const charges = ids.length
    ? await prisma.bypassCharge.findMany({ where: { paymentId: { in: ids } }, select: { paymentId: true, status: true, feePaise: true, penaltyPaise: true, gstPaise: true } })
    : [];
  const found = new Set(charges.map((c) => c.paymentId));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) bypassLogger.warn(`Paid bypass_charge payments with no charge row, counted as 0: ${missing.join(', ')}`);
  const byPayment = new Map(
    charges.filter((c) => c.status !== 'cancelled').map((c) => [c.paymentId!, { taxablePaise: c.feePaise + c.penaltyPaise, gstPaise: c.gstPaise }]),
  );
  return payments.map((p) => ({ ...p, bypass: byPayment.get(p.id) ?? null }));
}

/** GSTR-1 is due on the 11th and GSTR-3B on the 20th of the month after the period. */
export function gstDueDates(periodEnd: Date): { gstr1: string; gstr3b: string } {
  const [y, m] = istDayKey(periodEnd).split('-').map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const mm = String(nm).padStart(2, '0');
  return { gstr1: `${ny}-${mm}-11`, gstr3b: `${ny}-${mm}-20` };
}

@Injectable()
export class CeoMoneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  private receivedAtFilter(range: DateRange): Prisma.PaymentWhereInput {
    return {
      OR: [
        { confirmedAt: { gte: range.from, lte: range.to } },
        { confirmedAt: null, paidAt: { gte: range.from, lte: range.to } },
      ],
    };
  }

  async totals(range: DateRange): Promise<MoneyTotals> {
    const [received, refunds] = await Promise.all([
      this.prisma.payment.findMany({
        where: { status: { in: RECEIVED_STATUSES }, type: { in: MONEY_IN_TYPES }, ...this.receivedAtFilter(range) },
        select: RECEIVED_PAYMENT_SELECT,
      }),
      this.prisma.payment.findMany({
        where: { type: 'refund', status: { in: RECEIVED_STATUSES }, OR: [{ paidAt: { gte: range.from, lte: range.to } }, { paidAt: null, updatedAt: { gte: range.from, lte: range.to } }] },
        select: { amount: true },
      }),
    ]);
    return summariseReceived(await withBypassCharges(this.prisma, received), refunds);
  }

  async payouts() {
    const rows = await this.prisma.payment.findMany({ where: { type: { in: PAYOUT_TYPES }, status: { in: [...PAYOUT_DUE_STATUSES, 'failed'] } }, select: { type: true, status: true, amount: true } });
    const due = rows.filter((r) => r.status !== 'failed');
    return {
      duePaise: sumPaise(due.map((r) => r.amount)),
      dueCount: due.length,
      referralDuePaise: sumPaise(due.filter((r) => r.type === 'referral_payout').map((r) => r.amount)),
      referralDueCount: due.filter((r) => r.type === 'referral_payout').length,
      failedCount: rows.filter((r) => r.status === 'failed').length,
    };
  }

  /** Money in (C-Payments): every confirmed payment and unmatched bank credit in the period. */
  async moneyIn(range: DateRange, page: PageRequest, search?: string, type?: string) {
    const where: Prisma.PaymentWhereInput = {
      AND: [
        { type: { in: type ? [type] : MONEY_IN_TYPES } },
        { status: { in: RECEIVED_STATUSES } },
        this.receivedAtFilter(range),
        NOT_COVERED_BY_FIRST_HIRE,
        ...(search
          ? [{ OR: [{ code: contains(search) }, { bankUtr: contains(search) }, { upiReference: contains(search) }, { jobSeeker: { name: contains(search) } }, { business: { name: contains(search) } }] }]
          : []),
      ],
    };
    const [total, payments, totals, unmatched, notLinked, mismatches, duplicates, unpaid, setAside] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        orderBy: [{ confirmedAt: 'desc' }, { paidAt: 'desc' }],
        skip: page.skip,
        take: page.pageSize,
        include: {
          jobSeeker: { select: { id: true, code: true, name: true } },
          business: { select: { id: true, code: true, name: true } },
          placement: { select: { id: true, code: true } },
        },
      }),
      this.totals(range),
      this.prisma.bankCredit.findMany({ where: { status: 'unmatched' }, orderBy: { receivedAt: 'desc' }, take: 50 }),
      // The tile counts every unmatched credit; the list under it shows the latest 50 (screen test 4 Dec). One count and one rupee
      // figure, the same ones Home and Finance's Money today show (27 Dec 2026).
      bankNotLinked(this.prisma),
      this.prisma.reviewFlag.count({ where: { kind: 'payment_mismatch', status: 'open' } }),
      this.prisma.payment.count({ where: { type: 'duplicate_refund', status: { in: ['pending', 'approved'] } } }),
      this.prisma.placement.findMany({
        where: { status: 'awaiting_payment' },
        select: { id: true, code: true, paymentDueAt: true, placementFee: true, gstAmount: true, firstHireCreditPaise: true, business: { select: { name: true } } },
      }),
      // Set aside as not Laboura's money (the CEO can undo one, with a reason).
      this.prisma.bankCredit.findMany({
        where: { status: 'ignored' },
        orderBy: [{ ignoredAt: 'desc' }, { receivedAt: 'desc' }],
        take: 50,
        select: { id: true, bankUtr: true, amountPaise: true, receivedAt: true, payerName: true, ignoredReason: true, ignoredAt: true, ignoredByStaff: { select: { name: true } } },
      }),
    ]);
    const now = new Date();
    return {
      rows: payments.map((p) => ({
        id: p.id,
        code: p.code,
        at: (p.confirmedAt ?? p.paidAt ?? p.createdAt).toISOString(),
        amountPaise: p.amount,
        type: p.type,
        method: p.method,
        reference: p.bankUtr ?? p.upiReference ?? p.gatewayReference,
        confirmedBy: p.confirmedBy,
        jobSeeker: p.jobSeeker,
        business: p.business,
        placement: p.placement,
      })),
      total,
      page: page.page,
      pageSize: page.pageSize,
      summary: {
        receivedInclGstPaise: totals.receivedInclGstPaise,
        matched: total,
        unmatchedCredits: notLinked.count,
        unmatchedPaise: notLinked.paise,
        // 28 Dec 2026: of the unlinked money, what is probably in Received already (paid outside), and the bank total.
        probablyCountedPaise: notLinked.probablyCountedPaise,
        probablyCountedCount: notLinked.probablyCountedCount,
        linkedPaise: notLinked.linkedPaise,
        bankTotalPaise: notLinked.totalPaise,
        amountMismatches: mismatches,
        duplicatesToRefund: duplicates,
      },
      byType: totals,
      unmatched: unmatched.map((c) => ({ id: c.id, utr: c.bankUtr, amountPaise: c.amountPaise, at: c.receivedAt.toISOString(), payerName: c.payerName })),
      setAside: setAside.map((c) => ({
        id: c.id,
        utr: c.bankUtr,
        amountPaise: c.amountPaise,
        at: c.receivedAt.toISOString(),
        payerName: c.payerName,
        reason: c.ignoredReason,
        setAsideAt: c.ignoredAt?.toISOString() ?? null,
        setAsideBy: c.ignoredByStaff?.name ?? null,
      })),
      unpaidFees: {
        withinDue: unpaid.filter((p) => !p.paymentDueAt || p.paymentDueAt >= now).map((p) => ({ id: p.id, code: p.code, business: p.business.name, amountPaise: owedOnPlacement(p) })),
        overdue: unpaid.filter((p) => p.paymentDueAt && p.paymentDueAt < now).map((p) => ({ id: p.id, code: p.code, business: p.business.name, amountPaise: owedOnPlacement(p) })),
      },
    };
  }

  /** Money out (C-Payments-Out): owed → approved → paid. */
  async moneyOut(range: DateRange, page: PageRequest, type?: string, status?: string) {
    const and: Prisma.PaymentWhereInput[] = [{ type: { in: type ? [type] : ['refund', 'duplicate_refund', ...PAYOUT_TYPES] } }];
    if (status === 'due') and.push({ status: { in: ['pending', 'approved', 'processing'] } });
    else if (status === 'failed') and.push({ status: 'failed' });
    else if (status === 'paid') and.push({ status: { in: RECEIVED_STATUSES }, OR: [{ paidAt: { gte: range.from, lte: range.to } }, { paidAt: null, updatedAt: { gte: range.from, lte: range.to } }] });
    else and.push({ OR: [{ status: { in: ['pending', 'approved', 'processing', 'failed'] } }, { createdAt: { gte: range.from, lte: range.to } }] });
    const where: Prisma.PaymentWhereInput = { AND: and };
    const [total, payments, refundsPaid, withCeo, payouts] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: page.skip,
        take: page.pageSize,
        include: {
          jobSeeker: { select: { id: true, code: true, name: true } },
          business: { select: { id: true, code: true, name: true } },
          referral: { select: { id: true, code: true, name: true } },
          placement: { select: { id: true, code: true } },
        },
      }),
      this.prisma.payment.findMany({
        where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: RECEIVED_STATUSES }, OR: [{ paidAt: { gte: range.from, lte: range.to } }, { paidAt: null, updatedAt: { gte: range.from, lte: range.to } }] },
        select: { amount: true },
      }),
      this.prisma.payment.findMany({ where: { type: 'refund', status: 'pending', ceoApprovalReason: { not: null } }, select: { amount: true } }),
      this.payouts(),
    ]);
    const approverIds = [...new Set(payments.map((p) => p.approvedByStaffId).filter((x): x is string => Boolean(x)))];
    const approvers = approverIds.length ? await this.prisma.staff.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true, role: true } }) : [];
    const approverById = new Map(approvers.map((a) => [a.id, a]));
    // C2-02 (5 Dec 2026): the same words as Finance — an approved payout or refund with no payout details
    // (or flagged, or in the 48-hour wait) is not "ready to pay".
    const ownerOf = (p: (typeof payments)[number]) =>
      p.type === 'referral_payout'
        ? { ownerType: 'referral', ownerId: p.referralId || p.subjectId }
        : p.jobSeekerId || p.subjectType === 'job_seeker'
          ? { ownerType: 'job_seeker', ownerId: p.jobSeekerId || p.subjectId }
          : { ownerType: 'business', ownerId: p.businessId || p.subjectId };
    const open = payments.filter((p) => p.status === 'approved' && !p.refundPayerLinkId);
    const accounts = open.length
      ? await this.prisma.payoutAccount.findMany({ where: { OR: open.map(ownerOf), status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { id: true, ownerType: true, ownerId: true, status: true, activeFrom: true } })
      : [];
    const payState = (p: (typeof payments)[number]): string | null => {
      if (p.status !== 'approved') return null;
      if (p.refundPayerLinkId) return 'other_payer';
      const o = ownerOf(p);
      const a = (p.payoutAccountId ? accounts.find((x) => x.id === p.payoutAccountId) : undefined) ?? accounts.find((x) => x.ownerType === o.ownerType && x.ownerId === o.ownerId);
      if (!a) return 'no_details';
      if (a.status === 'flagged') return 'flagged';
      if (a.activeFrom.getTime() > Date.now()) return 'waiting_48h';
      return 'ready';
    };
    return {
      rows: payments.map((p) => ({
        id: p.id,
        code: p.code,
        type: p.type,
        amountPaise: p.amount,
        status: p.status,
        withCeo: (p.type === 'refund' && p.status === 'pending' && Boolean(p.ceoApprovalReason)) || p.ceoApprovalReason === 'cancel_requested',
        ceoApprovalReason: p.ceoApprovalReason,
        payState: payState(p),
        approvedBy: p.approvedByStaffId ? (approverById.get(p.approvedByStaffId) ?? null) : null,
        approvedAt: p.approvedAt?.toISOString() ?? null,
        paidAt: p.paidAt?.toISOString() ?? null,
        utr: p.bankUtr,
        createdAt: p.createdAt.toISOString(),
        to: p.referral ?? p.jobSeeker ?? p.business,
        toKind: p.referral ? 'referral' : p.jobSeeker ? 'job_seeker' : p.business ? 'business' : null,
        placement: p.placement,
      })),
      total,
      page: page.page,
      pageSize: page.pageSize,
      summary: {
        refundsPaidPaise: sumPaise(refundsPaid.map((r) => r.amount)),
        refundsWithCeoPaise: sumPaise(withCeo.map((r) => r.amount)),
        refundsWithCeoCount: withCeo.length,
        referralDuePaise: payouts.referralDuePaise,
        referralDueCount: payouts.referralDueCount,
        failedCount: payouts.failedCount,
      },
    };
  }

  /** GST & invoices (C-Payments-GST): one row per placement fee invoice in the period. */
  async gst(range: DateRange, page: PageRequest, search?: string) {
    const where: Prisma.PlacementWhereInput = {
      AND: [
        { paidAt: { gte: range.from, lte: range.to } },
        { invoiceCode: { not: null } },
        ...(search ? [{ OR: [{ invoiceCode: contains(search) }, { business: { name: contains(search) } }, { business: { gstNumber: contains(search) } }] }] : []),
      ],
    };
    const [placements, all, refunded, bypassPaid, paymentInvoices] = await Promise.all([
      // CEO check 5 Dec 2026 (NB-17): the ledger lists the payment invoices too (below), so both are
      // read for the period and paged together (a few hundred invoices a month at most).
      this.prisma.placement.findMany({
        where,
        orderBy: { paidAt: 'desc' },
        take: 5000,
        include: { business: { select: { id: true, code: true, name: true, gstNumber: true, billingEmail: true } }, payments: { where: { type: 'refund' }, select: { status: true } } },
      }),
      this.prisma.placement.findMany({ where: { paidAt: { gte: range.from, lte: range.to }, invoiceCode: { not: null } }, select: { gstAmount: true, invoiceGstPaise: true } }),
      // Business refunds paid in the period. Owner decision 11 Nov (specs/phase-22.md): a business
      // refund returns the fee only and its GST stays owed until the CA answers, so no credit note
      // reduces the GST to pay — the same as FN-Tax, Money today and the GSTR-1 data (audit 4 Dec).
      this.prisma.payment.findMany({
        where: { type: 'refund', placementId: { not: null }, status: { in: RECEIVED_STATUSES }, OR: [{ paidAt: { gte: range.from, lte: range.to } }, { paidAt: null, updatedAt: { gte: range.from, lte: range.to } }] },
        select: { amount: true, refundParts: true, placement: { select: { placementFee: true, gstAmount: true } } },
      }),
      // N4: paid no-bypass charges are GST invoices too (FN-Tax, Money today), so their GST is owed.
      this.prisma.payment.findMany({
        where: { type: 'bypass_charge', status: { in: RECEIVED_STATUSES }, ...this.receivedAtFilter(range) },
        select: { id: true },
      }),
      // Owner, 4 Dec 2026: the business ₹499 and a guarantee added later are invoices of their own.
      this.prisma.payment.findMany({
        where: { invoiceCode: { not: null }, status: { in: RECEIVED_STATUSES }, ...this.receivedAtFilter(range) },
        select: {
          id: true, code: true, type: true, amount: true, invoiceCode: true, invoiceFeePaise: true, invoiceGstPaise: true, confirmedAt: true, paidAt: true, placementId: true,
          business: { select: { id: true, code: true, name: true, gstNumber: true } },
          placement: { select: { business: { select: { id: true, code: true, name: true, gstNumber: true } } } },
        },
      }),
    ]);
    // What each invoice printed when issued (adding the guarantee never rewrites an invoice).
    const placementGst = sumPaise(all.map((p) => p.invoiceGstPaise ?? p.gstAmount));
    // C2-31 (CEO check 5 Dec 2026): the tiles say what the rows say — the ₹499 first-hire invoices
    // and the guarantee invoices are counted apart, and "GST on these invoices" is every listed row.
    const firstHireOnly = paymentInvoices.filter((p) => p.type === 'first_hire_fee');
    const guaranteeOnly = paymentInvoices.filter((p) => p.type !== 'first_hire_fee');
    const firstHireGst = sumPaise(firstHireOnly.map((p) => p.invoiceGstPaise ?? 0));
    const guaranteeGst = sumPaise(guaranteeOnly.map((p) => p.invoiceGstPaise ?? 0));
    const collected = placementGst + firstHireGst + guaranteeGst;
    const charges = bypassPaid.length
      ? await this.prisma.bypassCharge.findMany({ where: { paymentId: { in: bypassPaid.map((p) => p.id) }, status: { not: 'cancelled' } }, select: { gstPaise: true } })
      : [];
    const bypassGst = sumPaise(charges.map((c) => c.gstPaise));
    // The fee part of each business refund (shown beside the GST, never taken off it).
    const refundedFee = sumPaise(
      refunded.map((r) => {
        const basis = refundBasis(r.refundParts, r.placement);
        return basis.feePaise > 0 ? Math.min(r.amount, basis.feePaise) : 0;
      }),
    );
    const placementRows = placements.map((p) => ({
      id: p.id,
      kind: 'placement' as const,
      code: p.code,
      placementId: p.id as string | null,
      invoiceCode: p.invoiceCode,
      business: { id: p.business.id, code: p.business.code, name: p.business.name },
      gstin: p.business.gstNumber,
      ...invoicedOnPlacement(p),
      paidAt: p.paidAt?.toISOString() ?? null,
      // A refunded fee: no credit note exists yet (none is issued until the CA answers, owner 11 Nov),
      // so the row says refunded with the GST still owed — never "credit note".
      status: p.payments.some((x) => RECEIVED_STATUSES.includes(x.status)) ? ('refunded' as const) : ('paid' as const),
    }));
    // The business ₹499 first hire and a guarantee added later: invoices on their own payments (owner, 4 Dec).
    const s = search?.toLowerCase();
    const firstHireBusinessIds = paymentInvoices.filter((p) => p.type === 'first_hire_fee' && p.business).map((p) => p.business!.id);
    const firstHireRefunded = new Set(
      firstHireBusinessIds.length
        ? ((await this.prisma.payment.findMany({ where: { type: 'refund', refundKind: 'first_hire_unfilled', businessId: { in: firstHireBusinessIds }, status: { in: RECEIVED_STATUSES } }, select: { businessId: true } })) ?? []).map((r) => r.businessId)
        : [],
    );
    const paymentRows = paymentInvoices
      .map((p) => {
        const business = p.business ?? p.placement?.business ?? null;
        const feePaise = p.invoiceFeePaise ?? p.amount - (p.invoiceGstPaise ?? 0);
        const gstPaise = p.invoiceGstPaise ?? 0;
        return {
          id: p.id,
          kind: 'payment' as const,
          code: p.code,
          placementId: p.placementId,
          invoiceCode: p.invoiceCode,
          business: business ? { id: business.id, code: business.code, name: business.name } : { id: '', code: '', name: '' },
          gstin: business?.gstNumber ?? null,
          feePaise,
          gstPaise,
          totalPaise: feePaise + gstPaise,
          paidAt: (p.confirmedAt ?? p.paidAt)?.toISOString() ?? null,
          status: p.type === 'first_hire_fee' && p.business && firstHireRefunded.has(p.business.id) ? ('refunded' as const) : ('paid' as const),
          what: p.type === 'guarantee_upgrade' ? 'Guarantee added' : p.type === 'position_fee' ? 'Position fee (app)' : '₹499 first hire',
        };
      })
      .filter((r) => !s || [r.invoiceCode, r.business.name, r.gstin].some((x) => x?.toLowerCase().includes(s)));
    // Merge the two lists, newest first, keeping the placements in the order the database gave them.
    const byDateDesc = (a: { paidAt: string | null }, b: { paidAt: string | null }) => (b.paidAt ?? '').localeCompare(a.paidAt ?? '');
    const sortedPaymentRows = [...paymentRows].sort(byDateDesc);
    const rows: Array<(typeof placementRows)[number] | (typeof paymentRows)[number]> = [];
    let pi = 0;
    for (const row of placementRows) {
      while (pi < sortedPaymentRows.length && byDateDesc(sortedPaymentRows[pi], row) < 0) rows.push(sortedPaymentRows[pi++]);
      rows.push(row);
    }
    rows.push(...sortedPaymentRows.slice(pi));
    return {
      rows: rows.slice(page.skip, page.skip + page.pageSize),
      total: rows.length,
      page: page.page,
      pageSize: page.pageSize,
      summary: {
        /** GST on every invoice listed (placements, ₹499 first hires, guarantees added) — the sum of the rows' GST. */
        collectedPaise: collected,
        /** GST on the placement invoices alone. */
        placementGstPaise: placementGst,
        /** GST on paid no-bypass charges in the period (FN-Tax lists them as invoices). */
        bypassGstPaise: bypassGst,
        bypassInvoices: charges.length,
        /** GST on first-hire invoices issued on their payments (the business ₹499, a guarantee added later). */
        firstHireGstPaise: firstHireGst,
        firstHireInvoices: firstHireOnly.length,
        /** GST on guarantee-added (and other payment) invoices. */
        guaranteeGstPaise: guaranteeGst,
        guaranteeInvoices: guaranteeOnly.length,
        /** GST to pay for the period: every invoice's GST; business refunds do not reduce it (11 Nov). */
        toPayPaise: collected + bypassGst,
        /** Business refunds paid in the period: fee only, no credit note yet (waits for the CA). */
        creditNotes: refunded.length,
        refundedFeePaise: refundedFee,
        invoices: all.length + paymentInvoices.length,
        due: gstDueDates(range.to),
      },
    };
  }

  /**
   * Refund approvals (C-Refunds): only refunds above Finance's limit, outside
   * the rules, or sent by Finance (GET /payments/refunds/with-ceo), each with
   * the evidence and the software's check.
   */
  async refundsWithCeo(now: Date = new Date()) {
    const policy = await this.pricing.current();
    const refundInclude = {
      placement: {
        include: {
          business: { select: { id: true, code: true, name: true } },
          replacementCandidates: { select: { status: true, rejectionReason: true } },
          replacementClaims: { orderBy: { reportedAt: 'desc' as const }, take: 1 },
        },
      },
      jobSeeker: { select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true, hitCount: true } },
      business: { select: { id: true, code: true, name: true, firstHirePaidAt: true } },
    };
    // P2-05 (5 Dec 2026): plus refunds Finance asked the CEO to cancel (their status is unchanged).
    const cancelRequests = await this.prisma.payment.findMany({
      where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: ['approved', 'failed'] }, ceoApprovalReason: 'cancel_requested' },
      orderBy: { sentToCeoAt: 'asc' },
      include: refundInclude,
    });
    const pendingWithCeo = await this.prisma.payment.findMany({
      where: { type: 'refund', status: 'pending', ceoApprovalReason: { not: null } },
      orderBy: { sentToCeoAt: 'asc' },
      include: {
        placement: {
          include: {
            business: { select: { id: true, code: true, name: true } },
            replacementCandidates: { select: { status: true, rejectionReason: true } },
            replacementClaims: { orderBy: { reportedAt: 'desc' }, take: 1 },
          },
        },
        jobSeeker: { select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true, hitCount: true } },
        business: { select: { id: true, code: true, name: true, firstHirePaidAt: true } },
      },
    });
    const refunds = [...pendingWithCeo, ...cancelRequests];
    // A business refund with no placement (the ₹499 first hire, no one selected in time) is a business refund.
    const firstHireBusinessIds = refunds.filter((r) => !r.placement && !r.jobSeekerId && r.business).map((r) => r.business!.id);
    const selectionsByBusiness = new Map(
      firstHireBusinessIds.length
        ? (await this.prisma.placement.groupBy({ by: ['businessId'], where: { businessId: { in: firstHireBusinessIds }, status: { not: 'cancelled' } }, _count: { _all: true } })).map((g) => [g.businessId, g._count._all])
        : [],
    );
    const seekerIds = refunds.map((r) => r.jobSeekerId).filter((x): x is string => Boolean(x));
    const [hits, interviews, sentBy] = await Promise.all([
      seekerIds.length
        ? this.prisma.jobSeekerHit.findMany({ where: { jobSeekerId: { in: seekerIds }, reversedAt: null, supersededAt: null }, select: { jobSeekerId: true, reason: true, recordedAt: true } })
        : Promise.resolve([]),
      seekerIds.length ? this.prisma.interview.findMany({ where: { jobSeekerId: { in: seekerIds } }, select: { jobSeekerId: true, status: true, offerSentAt: true } }) : Promise.resolve([]),
      this.prisma.staff.findMany({ where: { id: { in: refunds.map((r) => r.sentToCeoByStaffId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, role: true } }),
    ]);
    const sentById = new Map(sentBy.map((s) => [s.id, s]));
    const items = refunds.map((r) => {
      const base = {
        id: r.id,
        code: r.code,
        amountPaise: r.amount,
        reason: r.ceoApprovalReason,
        outsideRules: r.outsideRules,
        note: r.approvalNote,
        sentAt: (r.sentToCeoAt ?? r.createdAt).toISOString(),
        waitingDays: daysSince(r.sentToCeoAt ?? r.createdAt, now),
        sentBy: r.sentToCeoByStaffId ? (sentById.get(r.sentToCeoByStaffId) ?? null) : null,
      };
      if (r.placement) {
        const p = r.placement;
        const claim = p.replacementClaims[0];
        const reportedAt = claim?.reportedAt ?? p.dropoutReportedAt;
        const check = evaluatePlacementRefundEligibility(
          {
            code: p.code,
            status: p.status,
            hasAcceptedReplacement: p.replacementCandidates.some((c) => c.status === 'accepted'),
            dropoutReportedAt: reportedAt,
            placementFee: p.placementFee,
            hasExistingRefund: false,
            searchDays: policy.replacementSearchDays,
            guaranteeEndedReason: p.guaranteeEndedReason,
          },
          now,
        );
        return {
          ...base,
          kind: 'business' as const,
          recordId: p.id,
          subject: { code: p.code, name: p.business.name, businessId: p.business.id },
          evidence: {
            reportedWithinDeadline: claim?.reportedWithinDeadline ?? null,
            feePaidInFull: claim?.feePaidInFull ?? Boolean(p.paidAt),
            replacementsOffered: p.replacementCandidates.length,
            replacementsRejected: p.replacementCandidates.filter((c) => c.status === 'rejected').length,
            searchDaysReached: reportedAt ? daysSince(reportedAt, now) >= policy.replacementSearchDays : false,
            searchDays: policy.replacementSearchDays,
            guaranteeEndedReason: p.guaranteeEndedReason,
          },
          check: { eligible: check.eligible, reason: check.ineligibleReason ?? null },
        };
      }
      if (!r.jobSeekerId && r.business) {
        const b = r.business;
        const selections = selectionsByBusiness.get(b.id) ?? 0;
        const dayReached = b.firstHirePaidAt ? daysSince(b.firstHirePaidAt, now) >= policy.firstHireRefundDays : false;
        return {
          ...base,
          kind: 'business' as const,
          recordId: null,
          subject: { code: b.code, name: b.name, businessId: b.id },
          evidence: {
            reportedWithinDeadline: null,
            feePaidInFull: Boolean(b.firstHirePaidAt),
            replacementsOffered: 0,
            replacementsRejected: 0,
            searchDaysReached: dayReached,
            searchDays: policy.firstHireRefundDays,
            guaranteeEndedReason: null,
          },
          check: { eligible: selections === 0 && dayReached, reason: selections > 0 ? 'someone_selected' : dayReached ? null : 'first_hire_window_open' },
        };
      }
      const s = r.jobSeeker;
      const seekerHits = s ? hits.filter((h) => h.jobSeekerId === s.id) : [];
      const forfeiting = seekerHits.filter((h) => (REFUND_FORFEITING_HIT_REASONS as readonly string[]).includes(h.reason));
      const offers = s ? interviews.filter((i) => i.jobSeekerId === s.id && (!s.paymentReceivedAt || i.offerSentAt >= s.paymentReceivedAt) && i.status !== 'cancelled') : [];
      return {
        ...base,
        kind: 'job_seeker' as const,
        recordId: s?.id ?? null,
        subject: s ? { code: s.code, name: s.name } : null,
        evidence: {
          offersMade: offers.length,
          offersDeclined: offers.filter((o) => o.status === 'declined').length,
          hits: seekerHits.length,
          maxHits: policy.maxHits,
          forfeitingHitAt: forfeiting[0]?.recordedAt.toISOString() ?? null,
          forfeitingHitReason: forfeiting[0]?.reason ?? null,
          // Rev 211: the 30 days run from guaranteeStartsAt (paid and ID passed).
          guaranteeOver: s?.guaranteeStartsAt ? daysSince(s.guaranteeStartsAt, now) >= policy.jobSeekerGuaranteeDays : false,
        },
        check: { eligible: forfeiting.length === 0 && !['placed', 'deactivated', 'closed'].includes(s?.status ?? ''), reason: forfeiting[0]?.reason ?? (s && ['placed', 'deactivated', 'closed'].includes(s.status) ? s.status : null) },
      };
    });
    const financeWithin = await this.prisma.payment.findMany({ where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: ['pending', 'approved', 'processing'] }, ceoApprovalReason: null }, select: { amount: true } });
    const business = items.filter((i) => i.kind === 'business');
    const seekers = items.filter((i) => i.kind === 'job_seeker');
    return {
      items,
      summary: {
        waitingCount: items.length,
        waitingPaise: sumPaise(items.map((i) => i.amountPaise)),
        businessCount: business.length,
        businessPaise: sumPaise(business.map((i) => i.amountPaise)),
        jobSeekerCount: seekers.length,
        jobSeekerPaise: sumPaise(seekers.map((i) => i.amountPaise)),
        financeWithinLimitsPaise: sumPaise(financeWithin.map((r) => r.amount)),
        financeLimitPaise: policy.financeBusinessRefundLimitPaise,
        oldestWaitingDays: items.length ? Math.max(...items.map((i) => i.waitingDays)) : null,
      },
    };
  }

  // ---------------------------------------------------------------- referral partners

  async referrals(
    range: Partial<DateRange>,
    page: PageRequest,
    filters: { search?: string; type?: string; payout?: string; checks?: string; scope?: Prisma.ReferralWhereInput; phoneContains?: boolean },
  ) {
    const and: Prisma.ReferralWhereInput[] = [{ anonymisedAt: null }];
    if (filters.scope) and.push(filters.scope);
    if (filters.search) {
      const phoneMatch = phoneSearchWhere(filters.search, { contains: filters.phoneContains === true });
      and.push({ OR: [{ name: contains(filters.search) }, { code: contains(filters.search) }, ...(phoneMatch ? [phoneMatch] : [])] });
    }
    if (filters.type) and.push({ type: filters.type });
    if (filters.payout === 'due') and.push({ payments: { some: { type: 'referral_payout', status: { in: PAYOUT_DUE_STATUSES } } } });
    if (filters.payout === 'failed') and.push({ payments: { some: { type: 'referral_payout', status: 'failed' } } });
    if (filters.payout === 'paid') and.push({ payments: { some: { type: 'referral_payout', status: { in: RECEIVED_STATUSES } } } });
    if (filters.checks === 'id_pending') and.push({ identityVerifications: { none: { status: 'verified' } } });
    const where: Prisma.ReferralWhereInput = { AND: and };
    const partners = await this.prisma.referral.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        jobSeekers: { select: { id: true, createdAt: true, phoneVerified: true, paymentReceivedAt: true, placements: { where: { joinedDate: { not: null } }, select: { joinedDate: true } } } },
        payments: { where: { type: 'referral_payout' }, select: { amount: true, status: true } },
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, nameMatches: true } },
      },
    });
    const accounts = partners.length
      ? await this.prisma.payoutAccount.findMany({ where: { ownerType: 'referral', ownerId: { in: partners.map((p) => p.id) }, status: { not: 'superseded' } }, select: { ownerId: true, status: true, nameMatches: true, maskedValue: true } })
      : [];
    const accountBy = new Map(accounts.map((a) => [a.ownerId, a]));
    let rows = partners.map((p) => {
      const referred = p.jobSeekers.filter((j) => (range.from ? j.createdAt >= range.from : true) && (range.to ? j.createdAt <= range.to : true));
      const account = accountBy.get(p.id);
      const due = p.payments.filter((x) => PAYOUT_DUE_STATUSES.includes(x.status));
      const failed = p.payments.filter((x) => x.status === 'failed');
      const paid = p.payments.filter((x) => RECEIVED_STATUSES.includes(x.status));
      const nameMismatch = account?.nameMatches === false || p.identityVerifications[0]?.nameMatches === false;
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        phone: p.phone,
        type: p.type,
        role: p.individualRole ?? p.partnerBusinessType,
        area: p.locality,
        referred: referred.length,
        // 5 Dec (browser test B9): "Registered" is a registration made (mobile verified), as the
        // partner's page says "Registered, not paid"; paying the ₹499 is its own column.
        // NUMBER_CHECK=off (owner, 18 Dec 2026): no number is ever verified, so every saved one counts.
        registered: referred.filter((j) => numberCheckOff() || j.phoneVerified).length,
        paid: referred.filter((j) => j.paymentReceivedAt).length,
        joined: referred.filter((j) => j.placements.length > 0).length,
        earnedPaise: sumPaise([...paid, ...due].map((x) => x.amount)),
        payout: failed.length ? { state: 'failed', count: failed.length } : due.length ? { state: 'due', count: due.length } : paid.length ? { state: 'paid', count: paid.length } : { state: 'none', count: 0 },
        checks: nameMismatch ? 'name_mismatch' : p.identityVerifications[0]?.status !== 'verified' ? 'id_pending' : account?.status === 'verified' ? 'upi_verified' : account ? 'upi_pending' : 'no_upi',
        createdAt: p.createdAt.toISOString(),
      };
    });
    // The card counts the same partners as the "Name mismatch" pill (payout name or ID name ≠ the
    // registered name), not only open payout-name flags: RF-00002 showed the pill with the card at 0
    // (CEO export check 5 Dec).
    const nameMismatchCount = rows.filter((r) => r.checks === 'name_mismatch').length;
    if (filters.checks === 'name_mismatch') rows = rows.filter((r) => r.checks === 'name_mismatch');
    const allPayouts = partners.flatMap((p) => p.payments);
    const due = allPayouts.filter((x) => PAYOUT_DUE_STATUSES.includes(x.status));
    const [fraud, totalPartners] = await Promise.all([
      this.prisma.reviewFlag.groupBy({ by: ['kind'], where: { kind: { in: ['payout_matches_staff', 'payout_shared_account', 'payout_name_mismatch'] }, status: 'open' }, _count: { _all: true } }),
      this.prisma.referral.groupBy({ by: ['type'], where: filters.scope ? { anonymisedAt: null, AND: [filters.scope] } : { anonymisedAt: null }, _count: { _all: true } }),
    ]);
    const fraudCount = (kind: string) => fraud.find((f) => f.kind === kind)?._count._all ?? 0;
    const sortedBest = [...rows].sort((a, b) => b.joined - a.joined || b.registered - a.registered).filter((r) => r.joined > 0).slice(0, 5);
    return {
      rows: rows.slice(page.skip, page.skip + page.pageSize),
      total: rows.length,
      page: page.page,
      pageSize: page.pageSize,
      summary: {
        partners: totalPartners.reduce((s, t) => s + t._count._all, 0),
        individual: totalPartners.find((t) => t.type === 'individual')?._count._all ?? 0,
        business: totalPartners.find((t) => t.type === 'business')?._count._all ?? 0,
        referredInRange: rows.reduce((s, r) => s + r.referred, 0),
        joinedInRange: rows.reduce((s, r) => s + r.joined, 0),
        payoutsDuePaise: sumPaise(due.map((x) => x.amount)),
        payoutsDueCount: due.length,
        payoutsFailed: allPayouts.filter((x) => x.status === 'failed').length,
        /** C2-12: the referral payout from Settings (the footer said a fixed ₹150). */
        referralPayoutPaise: (typeof this.pricing?.current === 'function' ? await this.pricing.current().catch(() => null) : null)?.referralPayoutPaise ?? null,
      },
      best: sortedBest.map((r) => ({ id: r.id, name: r.name, joined: r.joined })),
      fraud: {
        matchesStaff: fraudCount('payout_matches_staff'),
        sharedAccount: fraudCount('payout_shared_account'),
        nameMismatch: nameMismatchCount,
      },
    };
  }

  async partner(id: string, now: Date = new Date()) {
    const p = await this.prisma.referral.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        jobSeekers: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true, guaranteeStartsAt: true, placements: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, code: true, joinedDate: true, status: true } } },
        },
        payments: { where: { type: 'referral_payout' }, orderBy: { createdAt: 'desc' }, include: { placement: { select: { id: true, code: true, jobSeeker: { select: { name: true } } } } } },
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!p) throw new NotFoundException(`Referral partner '${id}' not found`);
    const policy = await this.pricing.current();
    const [account, consent, registeredBy] = await Promise.all([
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'referral', ownerId: p.id, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: p.id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.auditLog.findFirst({ where: { entityType: 'referral', entityCode: p.code }, orderBy: { createdAt: 'asc' }, include: { actor: { select: { name: true } } } }),
    ]);
    const due = p.payments.filter((x) => PAYOUT_DUE_STATUSES.includes(x.status));
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      phone: p.phone,
      type: p.type,
      role: p.individualRole ?? p.partnerBusinessType,
      businessName: p.partnerBusinessName,
      area: p.locality,
      createdAt: p.createdAt.toISOString(),
      paused: p.pausedAt ? { at: p.pausedAt.toISOString(), reason: p.pauseReason } : null,
      registeredBy: registeredBy?.actor?.name ?? null,
      terms: consent ? { granted: consent.granted && !consent.withdrawnAt, at: consent.grantedAt?.toISOString() ?? null } : null,
      identity: p.identityVerifications[0] ? { status: p.identityVerifications[0].status, method: p.identityVerifications[0].method, nameMatches: p.identityVerifications[0].nameMatches } : null,
      payoutAccount: account ? { method: account.method, masked: account.maskedValue, status: account.status, nameMatches: account.nameMatches, activeFrom: account.activeFrom.toISOString(), cooling: account.activeFrom > now } : null,
      counts: {
        referred: p.jobSeekers.length,
        registered: p.jobSeekers.filter((j) => j.paymentReceivedAt).length,
        joined: p.jobSeekers.filter((j) => j.placements[0]?.joinedDate).length,
        earnedPaise: sumPaise(p.payments.filter((x) => !['failed', 'rejected', 'reversed'].includes(x.status)).map((x) => x.amount)),
        duePaise: sumPaise(due.map((x) => x.amount)),
        payoutPaise: policy.referralPayoutPaise,
      },
      payouts: p.payments.map((x) => ({
        id: x.id,
        code: x.code,
        at: x.createdAt.toISOString(),
        placement: x.placement ? { id: x.placement.id, code: x.placement.code, name: x.placement.jobSeeker.name } : null,
        amountPaise: x.amount,
        status: x.status,
        paidAt: x.paidAt?.toISOString() ?? null,
      })),
      referred: p.jobSeekers.map((j) => ({
        id: j.id,
        code: j.code,
        name: j.name,
        status: j.status,
        guaranteeDay: j.guaranteeStartsAt && j.status === 'active' ? daysSince(j.guaranteeStartsAt, now) + 1 : null,
        placement: j.placements[0] ? { id: j.placements[0].id, code: j.placements[0].code, joinedDate: j.placements[0].joinedDate?.toISOString() ?? null } : null,
      })),
    };
  }
}
