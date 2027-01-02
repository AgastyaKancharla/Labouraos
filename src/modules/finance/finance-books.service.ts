import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { DateRange, RECEIVED_STATUSES, contains, daysSince, sumPaise } from '../ceo-portal/ceo-common';
import { assertBankDayOpen, matchWindowEnd } from './money-dates';
import { firstMovementDay } from './books-start';
import { assertUtrShape } from '../../common/money/utr-registry';
import { invoicePath } from '../placement/invoice-link';
import { bypassInvoicePath } from '../bypass-charge/bypass-invoice-link';
import { invoicedOnPlacement, owedOnPlacement, placementInvoiceAmounts } from '../placement/placement-invoice';
import { receiptToken } from '../payment/receipt-link';
import { paymentInvoicePath } from '../payment/payment-invoice-link';
import { describeMissingDays, missingDaysOverall } from '../payment/bank-statement-checks';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { MonthLockService } from '../month-lock/month-lock.service';
import { assertUtrUnused, isUniqueViolation, utrUsed } from '../../common/money/utr-registry';
import { FIRST_HIRE_OUTSIDE_CONFIRMED_BY } from '../first-hire/first-hire.rules';
import { PaymentService } from '../payment/payment.service';
import { PricingService } from '../pricing/pricing.service';
import { PAID_OUTSIDE_LINK_DAYS, probablyCounted } from '../ceo-portal/bank-not-linked';
import { CLOSE_CALL_POINTS, LinkKind, suggestForCredit } from './credit-suggest';
import { MONEY_IN_NEEDS_YOU, MoneyInStatus, bankDay, istDay, istDayBounds, matchHints, matchedByReference, moneyInStatus, parsePaise } from './finance-rules';

const OUT_TYPES = ['refund', 'duplicate_refund', 'referral_payout'];
const MAX_BANK_DAYS = 62;

interface FlagInfo {
  reason: string | null;
  paymentId: string | null;
  expectedPaise: number | null;
  shortByPaise: number | null;
}

/** Open payment-mismatch flags, keyed by the bank credit they are about. */
function flagsByCredit(flags: { subjectType: string; subjectId: string; details: Prisma.JsonValue }[]): Map<string, FlagInfo> {
  const map = new Map<string, FlagInfo>();
  for (const f of flags) {
    const d = (f.details ?? {}) as Record<string, unknown>;
    const creditId = f.subjectType === 'bank_credit' ? f.subjectId : typeof d.bankCreditId === 'string' ? d.bankCreditId : null;
    if (!creditId) continue;
    map.set(creditId, {
      reason: typeof d.reason === 'string' ? d.reason : null,
      paymentId: f.subjectType === 'payment' ? f.subjectId : null,
      expectedPaise: typeof d.expectedAmountPaise === 'number' ? d.expectedAmountPaise : null,
      shortByPaise: typeof d.shortByPaise === 'number' ? d.shortByPaise : null,
    });
  }
  return map;
}

function receiptPath(paymentId: string): string {
  return `/payments/${encodeURIComponent(paymentId)}/receipt?token=${receiptToken(paymentId)}`;
}

/**
 * Money in, Match a payment, Bank and Invoices (FN-MoneyIn, FN-Match, FN-Bank,
 * FN-Invoices). Matching itself is PaymentService.confirmPaymentWithBankCredit
 * (POST /payments/:id/confirm), which also records a TDS-short placement fee.
 */
@Injectable()
export class FinanceBooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly locks?: MonthLockService,
    @Optional() private readonly flags?: ReviewFlagService,
    @Optional() private readonly pricing?: PricingService,
    @Optional() private readonly payments?: PaymentService,
  ) {}

  // ------------------------------------------------------------ money in

  async moneyIn(range: DateRange, filters: { status?: string; type?: string; search?: string; /** 'statement': only the bank lines of the period (the tile "Lines in the statement"). */ lines?: string }, now = new Date()) {
    const creditWhere: Prisma.BankCreditWhereInput = {
      AND: [
        { OR: [{ receivedAt: { gte: range.from, lte: range.to } }, { status: 'unmatched' }] },
        // 5 Dec 2026: a credit voided as typed wrongly is not money in (the audit log keeps it).
        { NOT: { status: 'void' } },
        ...(filters.search
          ? [
              {
                OR: [
                  { bankUtr: contains(filters.search) },
                  { payerName: contains(filters.search) },
                  { payerVpaMasked: contains(filters.search) },
                  { remark: contains(filters.search) },
                  { matchedPayment: { OR: [{ code: contains(filters.search) }, { jobSeeker: { name: contains(filters.search) } }, { jobSeeker: { code: contains(filters.search) } }, { business: { name: contains(filters.search) } }, { business: { code: contains(filters.search) } }, { placement: { invoiceCode: contains(filters.search) } }, { placement: { code: contains(filters.search) } }, { invoiceCode: contains(filters.search) }] } },
                ],
              },
            ]
          : []),
      ],
    };
    const [credits, cards, flags, tdsMonth] = await Promise.all([
      this.prisma.bankCredit.findMany({
        where: creditWhere,
        orderBy: { receivedAt: 'desc' },
        take: 2000,
        include: {
          matchedPayment: {
            include: {
              jobSeeker: { select: { id: true, code: true, name: true } },
              business: { select: { id: true, code: true, name: true } },
              placement: { select: { id: true, code: true, invoiceCode: true, business: { select: { id: true, code: true, name: true } } } },
            },
          },
          tdsReceivable: true,
        },
      }),
      this.prisma.payment.findMany({
        where: {
          confirmedBy: 'gateway',
          status: { in: RECEIVED_STATUSES },
          type: { in: ['activation', 'reactivation', 'activation_balance', 'placement_fee', 'replacement_upgrade', 'bypass_charge', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'] },
          confirmedAt: { gte: range.from, lte: range.to },
          ...(filters.search ? { OR: [{ code: contains(filters.search) }, { gatewayReference: contains(filters.search) }, { invoiceCode: contains(filters.search) }, { jobSeeker: { name: contains(filters.search) } }, { business: { name: contains(filters.search) } }, { placement: { invoiceCode: contains(filters.search) } }] } : {}),
        },
        include: {
          jobSeeker: { select: { id: true, code: true, name: true } },
          business: { select: { id: true, code: true, name: true } },
          placement: { select: { id: true, code: true, invoiceCode: true, business: { select: { id: true, code: true, name: true } } } },
        },
        take: 2000,
      }),
      this.prisma.reviewFlag.findMany({ where: { kind: 'payment_mismatch', status: 'open' }, select: { subjectType: true, subjectId: true, details: true } }),
      this.prisma.tdsReceivable.findMany({ where: { recordedAt: { gte: istDayBounds(`${istDay(now).slice(0, 8)}01`).from } }, select: { amountPaise: true } }),
    ]);
    const flagMap = flagsByCredit(flags);
    const expectedIds = [...new Set([...flagMap.values()].map((f) => f.paymentId).filter((x): x is string => Boolean(x)))];
    const expected = expectedIds.length
      ? await this.prisma.payment.findMany({
          where: { id: { in: expectedIds } },
          include: {
            jobSeeker: { select: { id: true, code: true, name: true } },
            business: { select: { id: true, code: true, name: true } },
            placement: { select: { id: true, code: true, invoiceCode: true, business: { select: { id: true, code: true, name: true } } } },
          },
        })
      : [];
    const expectedById = new Map(expected.map((p) => [p.id, p]));
    // A no-bypass charge's invoice number lives on the charge (same INV series as placement fees).
    const bypassPaymentIds = [...credits.map((c) => c.matchedPayment), ...cards, ...expected]
      .filter((p): p is NonNullable<typeof p> => Boolean(p) && p!.type === 'bypass_charge')
      .map((p) => p.id);
    const bypassInvoice = new Map(
      bypassPaymentIds.length
        ? (await this.prisma.bypassCharge.findMany({ where: { paymentId: { in: bypassPaymentIds } }, select: { paymentId: true, invoiceCode: true } })).map((b) => [b.paymentId!, b.invoiceCode])
        : [],
    );
    type P = (typeof expected)[number];
    const forOf = (p: P | null | undefined) =>
      p
        ? {
            paymentId: p.id,
            paymentCode: p.code,
            type: p.type,
            invoiceCode: p.placement?.invoiceCode ?? bypassInvoice.get(p.id) ?? null,
            placementCode: p.placement?.code ?? null,
            who: p.jobSeeker ? { code: p.jobSeeker.code, name: p.jobSeeker.name } : (p.business ?? p.placement?.business) ? { code: (p.business ?? p.placement?.business)!.code, name: (p.business ?? p.placement?.business)!.name } : null,
          }
        : null;
    const counted = await probablyCounted(this.prisma);
    const creditRows = credits.map((c) => {
      const flag = flagMap.get(c.id) ?? null;
      const pay = c.matchedPayment ?? (flag?.paymentId ? expectedById.get(flag.paymentId) : undefined) ?? null;
      const status = moneyInStatus({
        creditStatus: c.status,
        source: c.source,
        matchedType: c.matchedPayment?.type ?? null,
        confirmedBy: c.matchedPayment?.confirmedBy ?? null,
        hasTds: Boolean(c.tdsReceivable),
        flagReason: flag?.reason ?? null,
      });
      const expectedPaise = c.matchedPayment ? (c.matchedPayment.expectedAmountPaise ?? c.matchedPayment.amount) : (flag?.expectedPaise ?? (pay ? (pay.expectedAmountPaise ?? pay.amount) : null));
      return {
        id: c.id,
        kind: 'bank_credit' as const,
        at: c.receivedAt.toISOString(),
        utr: c.bankUtr,
        probablyCounted: counted.get(c.id) ?? null,
        payerName: c.payerName,
        payerVpaMasked: c.payerVpaMasked,
        paidViaApp: c.paidViaApp,
        remark: c.remark,
        source: c.source,
        for: forOf(pay),
        expectedPaise: c.matchedPayment?.type === 'duplicate_refund' ? null : expectedPaise,
        receivedPaise: c.amountPaise,
        status,
        // 3 Dec: added from the statement and matched by the reference in its note (still Finance's confirmation).
        // P2-08 (5 Dec 2026): only a credit matched the moment it was added (by its note) says "by
        // reference"; one matched later by hand reads "Matched by Finance".
        matchedByReference:
          status === 'matched_finance' &&
          (!c.updatedAt || !c.createdAt || c.updatedAt.getTime() - c.createdAt.getTime() < 60_000) &&
          matchedByReference({
            source: c.source,
            confirmedBy: c.matchedPayment?.confirmedBy ?? null,
            remark: c.remark,
            reference: c.matchedPayment?.upiReference ?? null,
            receivedPaise: c.amountPaise,
            expectedPaise,
          }),
        // Codex on #272: linked by Finance to a ₹499 already recorded as paid outside the app.
        linkedPaidOutside: c.status === 'matched' && c.matchedPayment?.confirmedBy === FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
        flagReason: flag?.reason ?? null,
        shortByPaise: expectedPaise !== null && expectedPaise > c.amountPaise ? expectedPaise - c.amountPaise : null,
        tds: c.tdsReceivable ? { id: c.tdsReceivable.id, amountPaise: c.tdsReceivable.amountPaise, status: c.tdsReceivable.status } : null,
        returnedUtr: c.returnedUtr,
        ignoredReason: c.ignoredReason,
        duplicateRefund: c.matchedPayment?.type === 'duplicate_refund' ? { paymentId: c.matchedPayment.id, status: c.matchedPayment.status } : null,
      };
    });
    const cardRows = cards.map((p) => ({
      id: p.id,
      kind: 'card' as const,
      at: (p.confirmedAt ?? p.createdAt).toISOString(),
      utr: p.gatewayReference,
      probablyCounted: null,
      payerName: null,
      payerVpaMasked: null,
      paidViaApp: null,
      remark: null,
      source: 'gateway',
      for: forOf(p),
      expectedPaise: p.expectedAmountPaise ?? p.amount,
      receivedPaise: p.amount,
      status: 'matched_auto' as MoneyInStatus,
      matchedByReference: false,
      linkedPaidOutside: false,
      flagReason: null,
      shortByPaise: null,
      tds: null,
      returnedUtr: null,
      ignoredReason: null,
      duplicateRefund: null,
    }));
    const all = [...creditRows, ...cardRows].sort((a, b) => b.at.localeCompare(a.at));
    const inRange = all.filter((r) => r.at >= range.from.toISOString() && r.at <= range.to.toISOString());
    const fromIso = range.from.toISOString();
    const toIso = range.to.toISOString();
    const isStatementLine = (r: { kind: string; at: string }) => r.kind === 'bank_credit' && r.at >= fromIso && r.at <= toIso;
    // 28 Dec 2026 (B08): the money-out lines of the same period that statement uploads kept (a count only; they are not money in).
    const moneyOut = this.prisma.bankDebit ? await this.prisma.bankDebit.aggregate({ where: { paidAt: { gte: range.from, lte: range.to } }, _count: { _all: true }, _sum: { amountPaise: true } }) : null;
    const rows = all.filter((r) => {
      if (filters.lines === 'statement' && !isStatementLine(r)) return false;
      if (filters.type === 'placement_fee' && r.for?.type !== 'placement_fee') return false;
      if (filters.type === 'bypass_charge' && r.for?.type !== 'bypass_charge') return false;
      // S7 (5 Dec 2026): the business's ₹499 first hire and a guarantee added later.
      if (filters.type === 'first_hire_fee' && r.for?.type !== 'first_hire_fee') return false;
      if (filters.type === 'guarantee_upgrade' && r.for?.type !== 'guarantee_upgrade') return false;
      if (filters.type === 'position_fee' && r.for?.type !== 'position_fee') return false;
      if (filters.type === 'activation' && !['activation', 'reactivation', 'activation_balance'].includes(r.for?.type ?? '')) return false;
      if (!filters.status) return true;
      if (filters.status === 'needs') return MONEY_IN_NEEDS_YOU.includes(r.status);
      if (filters.status === 'matched') return ['matched_auto', 'matched_finance', 'tds_recorded'].includes(r.status);
      return r.status === filters.status;
    });
    return {
      rows,
      summary: {
        // Money set aside is not Laboura's: never counted as received, shown on its own.
        receivedPaise: sumPaise(inRange.filter((r) => !['returned', 'ignored'].includes(r.status)).map((r) => r.receivedPaise)),
        // P2-09 (5 Dec 2026): the count follows the ₹ (returned and set-aside money is not received).
        receivedCount: inRange.filter((r) => !['returned', 'ignored'].includes(r.status)).length,
        returnedPaise: sumPaise(inRange.filter((r) => r.status === 'returned').map((r) => r.receivedPaise)),
        returnedCount: inRange.filter((r) => r.status === 'returned').length,
        setAsidePaise: sumPaise(inRange.filter((r) => r.status === 'ignored').map((r) => r.receivedPaise)),
        setAsideCount: inRange.filter((r) => r.status === 'ignored').length,
        matchedAutoCount: inRange.filter((r) => r.status === 'matched_auto').length,
        needYouCount: all.filter((r) => MONEY_IN_NEEDS_YOU.includes(r.status)).length,
        // 28 Dec 2026 (B08): every bank line of the period, whatever happened to it (matched, waiting, set aside, returned), and
        // the same rows come back with `lines=statement`: the tile and its list are one count. Money out is kept beside it.
        statementLinesCount: inRange.filter((r) => isStatementLine(r)).length,
        statementMoneyOutCount: moneyOut?._count._all ?? 0,
        statementMoneyOutPaise: moneyOut?._sum.amountPaise ?? 0,
        tdsThisMonthPaise: sumPaise(tdsMonth.map((t) => t.amountPaise)),
      },
    };
  }

  /**
   * 28 Dec 2026 (B08): the bank statements uploaded so far, newest first: the days each covers, its own opening and closing balance,
   * whether opening + in - out = closing held, what the matching did, and the days no statement covers yet (shown on Bank).
   */
  async statementUploads() {
    const uploads = await this.prisma.bankStatementUpload.findMany({ orderBy: { createdAt: 'desc' }, take: 30 });
    const everyRange = await this.prisma.bankStatementUpload.findMany({ select: { fromDay: true, toDay: true } });
    const staff = uploads.length ? await this.prisma.staff.findMany({ where: { id: { in: [...new Set(uploads.map((u) => u.uploadedByStaffId))] } }, select: { id: true, name: true } }) : [];
    const names = new Map(staff.map((m) => [m.id, m.name]));
    const missing = missingDaysOverall(everyRange);
    return {
      uploads: uploads.map((u) => ({
        id: u.id,
        at: u.createdAt.toISOString(),
        by: names.get(u.uploadedByStaffId) ?? null,
        fileKind: u.fileKind,
        fromDay: u.fromDay,
        toDay: u.toDay,
        openingPaise: u.openingPaise,
        closingPaise: u.closingPaise,
        creditsPaise: u.creditsPaise,
        debitsPaise: u.debitsPaise,
        balanceStatus: u.balanceStatus,
        balanceDifferencePaise: u.balanceDifferencePaise,
        lineCount: u.lineCount,
        newCredits: u.newCredits,
        newDebits: u.newDebits,
        alreadyInBooks: u.alreadyInBooks,
        linkedByThemselves: u.linkedByThemselves,
        stillWaiting: u.stillWaiting,
        unreadable: u.unreadable,
      })),
      missingDays: missing,
      missingDaysWords: missing.length ? describeMissingDays(missing) : null,
    };
  }

  /** Possible matches for an unclaimed credit (FN-Match): waiting payments of the same amount, best first. */
  async matches(creditId: string) {
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    const since = new Date(credit.receivedAt.getTime() - 30 * 24 * 3600 * 1000);
    const waiting = credit.status === 'unmatched'
      ? await this.prisma.payment.findMany({
          where: {
            status: 'pending',
            type: { in: ['activation', 'reactivation', 'activation_balance', 'placement_fee', 'replacement_upgrade', 'bypass_charge', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'] },
            // S1 (5 Dec 2026): a credit with a date only is matched to a request made any time that day.
            createdAt: { gte: since, lte: matchWindowEnd(credit) },
            OR: [{ amount: { gte: credit.amountPaise } }, { expectedAmountPaise: { gte: credit.amountPaise } }, { payerUtrHint: credit.bankUtr }],
          },
          take: 500,
          orderBy: { createdAt: 'desc' },
          include: {
            jobSeeker: { select: { id: true, code: true, name: true } },
            business: { select: { id: true, code: true, name: true } },
            placement: { select: { id: true, code: true, invoiceCode: true, business: { select: { id: true, code: true, name: true } } } },
          },
        })
      : [];
    // The payer typed this very UTR but the amount is not the one asked: never matched (the amounts must agree), so
    // Finance sees who it is, sends the money back and the person is called.
    const typedThisUtr: { paymentId: string; paymentCode: string; type: string; who: { code: string; name: string } | null; expectedPaise: number; receivedPaise: number }[] = [];
    const candidates = waiting
      .map((p) => {
        const business = p.business ?? p.placement?.business ?? null;
        const hints = matchHints({
          creditPaise: credit.amountPaise,
          creditAt: credit.receivedAt,
          payerName: credit.payerName,
          remark: credit.remark,
          creditUtr: credit.bankUtr,
          payment: {
            expectedPaise: p.expectedAmountPaise ?? p.amount,
            type: p.type,
            reference: p.upiReference,
            createdAt: p.createdAt,
            payerHint: p.payerUtrHint,
            code: p.code,
            names: [p.jobSeeker?.name, business?.name].filter((x): x is string => Boolean(x)),
          },
        });
        if (!hints) {
          if (p.payerUtrHint && p.payerUtrHint === credit.bankUtr) {
            typedThisUtr.push({
              paymentId: p.id, paymentCode: p.code, type: p.type,
              who: p.jobSeeker ? { code: p.jobSeeker.code, name: p.jobSeeker.name } : business ? { code: business.code, name: business.name } : null,
              expectedPaise: p.expectedAmountPaise ?? p.amount, receivedPaise: credit.amountPaise,
            });
          }
          return null;
        }
        return {
          paymentId: p.id,
          paymentCode: p.code,
          type: p.type,
          who: p.jobSeeker ? { code: p.jobSeeker.code, name: p.jobSeeker.name } : business ? { code: business.code, name: business.name } : null,
          invoiceCode: p.placement?.invoiceCode ?? null,
          placementCode: p.placement?.code ?? null,
          linkSentAt: p.createdAt.toISOString(),
          expectedPaise: p.expectedAmountPaise ?? p.amount,
          reference: p.upiReference,
          ...hints,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    // A ₹499 first hire recorded "paid outside the app" (Codex on #272): it is already a succeeded
    // payment with no UPI reference, so it is never "waiting" above. When the owner paid by UPI or
    // bank transfer, its statement line arrives later and is linked to it here (same amount, not
    // yet linked to any credit). Linking never creates a second payment.
    const paidOutside = credit.status === 'unmatched'
      ? await this.prisma.payment.findMany({
          where: {
            status: { in: RECEIVED_STATUSES },
            confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
            amount: credit.amountPaise,
            bankCredit: { is: null },
            confirmedAt: { gte: new Date(credit.receivedAt.getTime() - PAID_OUTSIDE_LINK_DAYS * 86_400_000), lte: new Date(credit.receivedAt.getTime() + PAID_OUTSIDE_LINK_DAYS * 86_400_000) },
          },
          take: 50,
          orderBy: { confirmedAt: 'desc' },
          include: { business: { select: { id: true, code: true, name: true } } },
        })
      : [];
    // 28 Dec 2026: the three most likely people, with why. Suggestions only; CEO or Finance presses "Link to".
    const suggestions = credit.status === 'unmatched' && this.pricing ? (await suggestForCredit(this.prisma, credit, await this.pricing.current())).slice(0, 3) : [];
    return {
      suggestions,
      credit: {
        id: credit.id,
        // P2-13: a voided credit shows the UTR as typed, not its internal VOID- placeholder.
        utr: credit.voidedUtr ?? credit.bankUtr,
        voidReason: credit.voidReason,
        amountPaise: credit.amountPaise,
        at: credit.receivedAt.toISOString(),
        payerName: credit.payerName,
        payerVpaMasked: credit.payerVpaMasked,
        remark: credit.remark,
        status: credit.status,
        returnedUtr: credit.returnedUtr,
      },
      candidates,
      typedThisUtr,
      paidOutside: paidOutside.map((p) => ({
        paymentId: p.id,
        paymentCode: p.code,
        type: p.type,
        who: p.business ? { code: p.business.code, name: p.business.name } : null,
        invoiceCode: p.invoiceCode,
        method: p.method,
        note: p.approvalNote,
        recordedAt: (p.confirmedAt ?? p.createdAt).toISOString(),
        amountPaise: p.amount,
      })),
    };
  }

  /**
   * Link a bank credit to a ₹499 already recorded as paid outside the app (Codex on #272). The
   * payment was counted in revenue when it was recorded; the credit only becomes "matched" so the
   * bank day can be closed. No payment is created or changed, the amount must be the same, a
   * payment is linked to one credit at most (BankCredit.matchedPaymentId is unique), and it is
   * audited with who did it.
   */
  async linkPaidOutside(creditId: string, input: { paymentId?: unknown; note?: unknown }, actorId: string, now = new Date()) {
    await this.assertMoneyRole(actorId);
    const paymentId = typeof input.paymentId === 'string' ? input.paymentId.trim() : '';
    if (!paymentId) throw new BadRequestException('Choose the payment recorded outside the app');
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') throw new BadRequestException(`This credit is ${credit.status}; only an unmatched credit is linked`);
    if (this.locks) await this.locks.assertOpenOn(credit.receivedAt, 'its bank credits');
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { bankCredit: { select: { id: true } }, business: { select: { code: true } } } });
    if (!payment) throw new NotFoundException(`Payment '${paymentId}' not found`);
    if (payment.confirmedBy !== FIRST_HIRE_OUTSIDE_CONFIRMED_BY || !RECEIVED_STATUSES.includes(payment.status)) {
      throw new BadRequestException('Only a payment recorded as paid outside the app is linked this way; match a waiting payment instead');
    }
    if (payment.amount !== credit.amountPaise) throw new BadRequestException(`The credit is ${credit.amountPaise} paise but the payment is ${payment.amount} paise; they must be the same`);
    if (payment.bankCredit) throw new ConflictException('This payment is already linked to a bank credit');
    const claimed = await this.prisma.bankCredit
      .updateMany({ where: { id: credit.id, status: 'unmatched', matchedPaymentId: null }, data: { status: 'matched', matchedPaymentId: payment.id } })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw new ConflictException('This payment is already linked to a bank credit');
        throw error;
      });
    if (claimed.count !== 1) throw new BadRequestException('This credit changed meanwhile; reload');
    const flagWhere = { kind: 'payment_mismatch', status: 'open', subjectType: 'bank_credit', subjectId: credit.id };
    const openFlags = (await this.prisma.reviewFlag.findMany({ where: flagWhere, select: { id: true } })) ?? [];
    if (openFlags.length) {
      await this.prisma.reviewFlag.updateMany({
        where: flagWhere,
        data: { status: 'resolved', resolution: `Linked to ${payment.code}, recorded as paid outside the app`, resolvedAt: now, resolvedByStaffId: actorId },
      });
      for (const flag of openFlags) await this.flags?.refreshBell(flag.id);
    }
    await this.audit.log({
      actorId,
      action: 'bank_credit.linked_paid_outside',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: credit.status, matchedPaymentId: null },
      after: { status: 'matched', paymentCode: payment.code, businessCode: payment.business?.code ?? null, amountPaise: credit.amountPaise },
      changedFields: ['status', 'matchedPaymentId'],
      reason: note,
    });
    return this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  }

  /**
   * "Link to <name>" on Match a payment (owner, 28 Dec 2026): CEO or Finance says whose money a credit is. A waiting
   * request is confirmed with it; when the amount is one of the person's other link amounts, that request is made first
   * (PaymentService.linkCreditAsOtherAmount). A reason is needed when the amount differs from what was asked, when the
   * person is not the clear first suggestion, or the first two are within 10 points. Never automatic.
   */
  async linkPerson(creditId: string, input: { jobSeekerId?: unknown; businessId?: unknown; kind?: unknown; reason?: unknown }, actorId: string, now = new Date()) {
    await this.assertMoneyRole(actorId);
    const jobSeekerId = typeof input.jobSeekerId === 'string' ? input.jobSeekerId.trim() : '';
    const businessId = typeof input.businessId === 'string' ? input.businessId.trim() : '';
    if (Boolean(jobSeekerId) === Boolean(businessId)) throw new BadRequestException('Choose one job seeker or one business');
    const kinds: LinkKind[] = jobSeekerId ? ['first', 'full', 'balance'] : ['first_hire', 'next_vacancy', 'open_request'];
    const kind = input.kind as LinkKind;
    if (!kinds.includes(kind)) throw new BadRequestException(`kind is one of: ${kinds.join(', ')}`);
    const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 300) : null;
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') throw new ConflictException(`This credit is ${credit.status}; only an unmatched credit is linked`);
    if (!this.pricing || !this.payments) throw new BadRequestException('Linking is not available');
    const ranked = await suggestForCredit(this.prisma, credit, await this.pricing.current());
    const mine = ranked.find((s) => s.subjectId === (jobSeekerId || businessId) && s.kind === kind);
    // Someone the rules did not suggest is linked only with a reason.
    if ((mine?.needsReason ?? true) && !reason) {
      throw new BadRequestException({
        message: `Write why this is their money: the amount differs from what was asked, or another person is within ${CLOSE_CALL_POINTS} points.`,
        reason: 'reason_needed',
      });
    }
    if (kind === 'open_request') {
      if (!mine?.paymentId) throw new ConflictException('That request is not waiting any more; reload');
      await this.payments.confirmPaymentWithBankCredit(mine.paymentId, credit.id, actorId, undefined, now);
      await this.audit.log({
        actorId, action: 'bank_credit.linked_suggestion', entityType: 'BankCredit', entityCode: credit.bankUtr,
        after: { paymentId: mine.paymentId, personCode: mine.code, amountPaise: credit.amountPaise, score: mine.score },
        reason,
      });
      return { success: true, paymentId: mine.paymentId };
    }
    return this.payments.linkCreditAsOtherAmount(credit.id, jobSeekerId ? { jobSeekerId } : { businessId }, kind, actorId, reason, now);
  }

  /** "Return the money": unclaimed money goes back to the same UPI ID, with the UTR recorded. */
  async returnCredit(creditId: string, input: { utr?: unknown; reason?: unknown }, actorId: string, now = new Date()) {
    const typed = typeof input.utr === 'string' ? input.utr.trim() : '';
    if (!typed) throw new BadRequestException('Type the UTR of the money sent back');
    const utr = assertUtrShape(typed);
    const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : 'Nothing matches: returned to the payer';
    await this.assertMoneyRole(actorId);
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') throw new BadRequestException(`This credit is ${credit.status}; only an unmatched credit is returned`);
    // A closed month never changes: its credits are not returned from here.
    if (this.locks) await this.locks.assertOpenOn(credit.receivedAt, 'its bank credits');
    // The money goes out today: a closed bank day would no longer agree with the bank (5 Dec 2026).
    await assertBankDayOpen(this.prisma, now, 'money returned');
    await assertUtrUnused(this.prisma, utr);
    const claimed = await this.prisma.bankCredit
      .updateMany({
        where: { id: credit.id, status: 'unmatched' },
        data: { status: 'returned', returnedUtr: utr, returnedAt: now, returnedByStaffId: actorId, ignoredReason: reason },
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw utrUsed(utr);
        throw error;
      });
    if (claimed.count !== 1) throw new BadRequestException('This credit changed meanwhile; reload');
    const flagWhere = { kind: 'payment_mismatch', status: 'open', subjectType: 'bank_credit', subjectId: credit.id };
    const openFlags = (await this.prisma.reviewFlag.findMany({ where: flagWhere, select: { id: true } })) ?? [];
    await this.prisma.reviewFlag.updateMany({
      where: flagWhere,
      data: { status: 'resolved', resolution: `Returned to the payer, UTR ${utr}`, resolvedAt: now, resolvedByStaffId: actorId },
    });
    // Off the bells too.
    for (const flag of openFlags) await this.flags?.refreshBell(flag.id);
    await this.audit.log({
      actorId,
      action: 'bank_credit.returned',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: credit.status },
      after: { status: 'returned', returnedUtr: utr, amountPaise: credit.amountPaise },
      changedFields: ['status', 'returnedUtr', 'returnedAt', 'returnedByStaffId'],
      reason,
    });
    return this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  }

  // ------------------------------------------------------------ bank

  /** Every movement through the bank in our books between two instants. */
  private async movements(from: Date, to: Date) {
    const [credits, outs, expenses, returns, salaries] = await Promise.all([
      this.prisma.bankCredit.findMany({
        where: { receivedAt: { gte: from, lte: to }, NOT: { status: 'void' } },
        include: { matchedPayment: { select: { id: true, code: true, type: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { name: true } }, placement: { select: { code: true, invoiceCode: true, business: { select: { name: true } } } } } }, tdsReceivable: { select: { id: true } } },
      }),
      this.prisma.payment.findMany({
        where: { type: { in: OUT_TYPES }, status: { in: RECEIVED_STATUSES }, paidAt: { gte: from, lte: to } },
        select: { id: true, code: true, type: true, amount: true, paidAt: true, bankUtr: true, referral: { select: { code: true, name: true } }, jobSeeker: { select: { code: true, name: true } }, business: { select: { name: true } }, placement: { select: { code: true } } },
      }),
      this.prisma.expense.findMany({ where: { status: 'paid', paidAt: { gte: from, lte: to }, NOT: { paidFrom: 'cash' } } }),
      this.prisma.bankCredit.findMany({ where: { status: 'returned', returnedAt: { gte: from, lte: to } } }),
      // Salaries paid from the company account (Phase 22 Part B).
      this.prisma.payrollLine.findMany({ where: { status: 'paid', paidAt: { gte: from, lte: to }, netPaise: { gt: 0 }, NOT: { paidFrom: 'cash' } }, select: { id: true, staffCode: true, name: true, netPaise: true, paidAt: true, utr: true, run: { select: { month: true } } } }),
    ]);
    type Line = { id: string; at: string; direction: 'credit' | 'debit'; amountPaise: number; what: string; status: string; reference: string | null; source: string; probablyCounted?: { paymentId: string; paymentCode: string; businessCode: string | null } };
    const counted = await probablyCounted(this.prisma);
    const lines: Line[] = [
      ...credits.map((c) => {
        const p = c.matchedPayment;
        const who = p ? (p.jobSeeker ? `${p.jobSeeker.code} · ${p.jobSeeker.name}` : (p.business?.name ?? p.placement?.business?.name ?? p.code)) : (c.payerName ?? 'Unknown payer');
        return {
          id: `bc-${c.id}`,
          ...(counted.has(c.id) ? { probablyCounted: counted.get(c.id) } : {}),
          at: c.receivedAt.toISOString(),
          direction: 'credit' as const,
          amountPaise: c.amountPaise,
          what: p?.placement?.invoiceCode ? `${who} · ${p.placement.invoiceCode}` : who,
          // P2-03 (5 Dec 2026): a duplicate ₹499 is "paid twice", not "matched".
          status: c.status === 'matched' ? (p?.type === 'duplicate_refund' ? 'duplicate' : c.tdsReceivable ? 'matched_tds' : 'matched') : c.status === 'unmatched' ? 'unknown' : c.status,
          reference: c.bankUtr,
          source: 'bank_credit',
        };
      }),
      ...outs.map((p) => ({
        id: `pay-${p.id}`,
        at: p.paidAt!.toISOString(),
        direction: 'debit' as const,
        amountPaise: p.amount,
        what: `${p.type === 'referral_payout' ? 'Referral payout' : 'Refund'} · ${p.referral?.code ?? p.jobSeeker?.code ?? p.placement?.code ?? p.business?.name ?? p.code}`,
        status: 'matched',
        reference: p.bankUtr,
        source: 'payment',
      })),
      ...expenses.map((e) => ({
        id: `exp-${e.id}`,
        at: e.paidAt!.toISOString(),
        direction: 'debit' as const,
        amountPaise: e.amountPaise,
        what: `${e.supplier} · ${e.description}`,
        status: 'matched',
        reference: e.paymentReference,
        source: 'expense',
      })),
      ...returns.map((c) => ({
        id: `ret-${c.id}`,
        at: c.returnedAt!.toISOString(),
        direction: 'debit' as const,
        amountPaise: c.amountPaise,
        what: `Returned to ${c.payerVpaMasked ?? c.payerName ?? 'the payer'}`,
        status: 'matched',
        reference: c.returnedUtr,
        source: 'return',
      })),
      ...salaries.map((l) => ({
        id: `sal-${l.id}`,
        at: l.paidAt!.toISOString(),
        direction: 'debit' as const,
        amountPaise: l.netPaise,
        what: `Salary ${l.run.month} · ${l.staffCode} ${l.name}`,
        status: 'matched',
        reference: l.utr,
        source: 'salary',
      })),
    ];
    return lines.sort((a, b) => b.at.localeCompare(a.at));
  }

  private sumDay(lines: { at: string; direction: string; amountPaise: number }[], day: string) {
    const ofDay = lines.filter((l) => istDay(new Date(l.at)) === day);
    return {
      inPaise: sumPaise(ofDay.filter((l) => l.direction === 'credit').map((l) => l.amountPaise)),
      outPaise: sumPaise(ofDay.filter((l) => l.direction === 'debit').map((l) => l.amountPaise)),
    };
  }

  /**
   * Daily reconciliation (FN-Bank): for each IST day, opening, money in, money
   * out and our closing balance, against the bank's closing balance typed in
   * from the statement when the day is closed.
   */
  async bank(range: DateRange, now = new Date()) {
    const askedFromDay = istDay(range.from);
    const toDay = istDay(range.to > now ? now : range.to);
    // NB-05 (5 Dec 2026): at most 62 days are worked out; a longer period keeps the NEWEST 62 days
    // (where the money is) and says where it was cut.
    const earliestShown = istDay(new Date(istDayBounds(toDay).from.getTime() - (MAX_BANK_DAYS - 1) * 86_400_000));
    const fromDay = askedFromDay < earliestShown ? earliestShown : askedFromDay;
    const lastCloseBefore = await this.prisma.bankDayClose.findFirst({ where: { day: { lt: fromDay } }, orderBy: { day: 'desc' } });
    // 5 Dec 2026: the opening balance typed from the statement, where the books start (not ₹0).
    const ob = await this.openingBalance();
    const fromClose = Boolean(lastCloseBefore && (!ob || lastCloseBefore.day >= ob.day));
    const start = fromClose ? new Date(istDayBounds(lastCloseBefore!.day).to.getTime() + 1) : ob ? istDayBounds(ob.day).from : new Date(0);
    const end = istDayBounds(toDay).to;
    const lines = await this.movements(start, end);
    const closes = await this.prisma.bankDayClose.findMany({ where: { day: { gte: fromDay, lte: toDay } } });
    const closeBy = new Map(closes.map((c) => [c.day, c]));
    const closerIds = [...new Set(closes.map((c) => c.closedByStaffId))];
    const closers = closerIds.length ? await this.prisma.staff.findMany({ where: { id: { in: closerIds } }, select: { id: true, name: true } }) : [];
    const closerName = new Map(closers.map((s) => [s.id, s.name]));
    const rangeStart = istDayBounds(fromDay).from;
    const before = lines.filter((l) => new Date(l.at) < rangeStart);
    let opening = (fromClose ? lastCloseBefore!.bankClosingPaise : (ob?.amountPaise ?? 0)) + sumPaise(before.filter((l) => l.direction === 'credit').map((l) => l.amountPaise)) - sumPaise(before.filter((l) => l.direction === 'debit').map((l) => l.amountPaise));
    const dayRows: Array<
      ReturnType<typeof bankDay> & {
        day: string;
        /** 5 Dec 2026: a day before the opening balance — the books start after it; it is never closed. */
        beforeOpening: boolean;
        unmatched: number;
        closed: null | { bankClosingPaise: number; differencePaise: number; note: string | null; closedBy: string | null; closedAt: string; stale: boolean; booksClosingAtClosePaise: number; differenceNowPaise: number };
      }
    > = [];
    let cursor = fromDay;
    let guard = 0;
    // P2-01: the one first-day rule — the opening balance's day, else the first money in our books.
    const booksStart = ob?.day ?? (await this.firstMovementDay());
    while (cursor <= toDay && guard < MAX_BANK_DAYS) {
      // The books start on the opening balance's day with the balance typed from the statement.
      if (ob && cursor === ob.day) opening = ob.amountPaise;
      const beforeOpening = Boolean(booksStart && cursor < booksStart);
      const { inPaise, outPaise } = beforeOpening ? { inPaise: 0, outPaise: 0 } : this.sumDay(lines, cursor);
      const close = closeBy.get(cursor);
      const d = bankDay(beforeOpening ? 0 : opening, inPaise, outPaise, close?.bankClosingPaise ?? null);
      dayRows.push({
        ...d,
        day: cursor,
        beforeOpening,
        unmatched: lines.filter((l) => istDay(new Date(l.at)) === cursor && l.status === 'unknown').length,
        // A line added to a day after it was closed (e.g. a credit typed in from the
        // statement later) changes our books' closing: the close is marked stale,
        // with the difference as it is now.
        closed: close
          ? {
              bankClosingPaise: close.bankClosingPaise,
              differencePaise: close.differencePaise,
              note: close.note,
              closedBy: closerName.get(close.closedByStaffId) ?? null,
              closedAt: close.closedAt.toISOString(),
              stale: d.booksClosingPaise !== close.booksClosingPaise,
              booksClosingAtClosePaise: close.booksClosingPaise,
              differenceNowPaise: close.bankClosingPaise - d.booksClosingPaise,
            }
          : null,
      });
      // A closed day carries the bank's own closing balance forward.
      opening = close ? close.bankClosingPaise : d.booksClosingPaise;
      cursor = istDay(new Date(istDayBounds(cursor).to.getTime() + 1));
      guard += 1;
    }
    const lastClosed = await this.prisma.bankDayClose.findFirst({ orderBy: { day: 'desc' } });
    const booksNow = await this.booksBalance(now);
    const inRangeLines = lines.filter((l) => new Date(l.at) >= rangeStart && new Date(l.at) <= end);
    return {
      lines: inRangeLines,
      days: dayRows.reverse(),
      summary: {
        booksBalancePaise: booksNow,
        lastClosedDay: lastClosed?.day ?? null,
        lastBankClosingPaise: lastClosed?.bankClosingPaise ?? null,
        staleClosedDays: dayRows.filter((r) => r.closed?.stale).map((r) => r.day),
        linesToSort: await this.prisma.bankCredit.count({ where: { status: 'unmatched' } }),
        openingBalance: ob ? { day: ob.day, amountPaise: ob.amountPaise, note: ob.note, setAt: ob.setAt.toISOString() } : null,
        // NB-02: the one day that can be closed next (oldest open day overall), and NB-05: the cut.
        nextDayToClose: await this.nextDayToClose(ob?.day ?? null),
        // P2-01 / P2-12: where the books start (the opening balance form's default day).
        booksStartDay: booksStart,
        shownFromDay: fromDay,
        cutBeforeDay: fromDay !== askedFromDay ? fromDay : null,
      },
    };
  }

  /** 5 Dec 2026: the one-time opening balance (BankOpeningBalance), or null when not set. */
  async openingBalance(): Promise<{ day: string; amountPaise: number; note: string | null; setAt: Date; setByStaffId: string } | null> {
    const model = (this.prisma as unknown as { bankOpeningBalance?: { findUnique: (a: { where: { singleton: string } }) => Promise<{ day: string; amountPaise: number; note: string | null; setAt: Date; setByStaffId: string } | null> } }).bankOpeningBalance;
    if (!model?.findUnique) return null;
    return model.findUnique({ where: { singleton: 'bank' } });
  }

  /** Balance in our books now: the last closed day's bank balance (or the opening balance) plus everything since. */
  async booksBalance(now = new Date()): Promise<number> {
    const last = await this.prisma.bankDayClose.findFirst({ orderBy: { day: 'desc' } });
    const ob = await this.openingBalance();
    const fromClose = Boolean(last && (!ob || last.day >= ob.day));
    const start = fromClose ? new Date(istDayBounds(last!.day).to.getTime() + 1) : ob ? istDayBounds(ob.day).from : new Date(0);
    const base = fromClose ? last!.bankClosingPaise : (ob?.amountPaise ?? 0);
    const lines = await this.movements(start, now);
    return base + sumPaise(lines.filter((l) => l.direction === 'credit').map((l) => l.amountPaise)) - sumPaise(lines.filter((l) => l.direction === 'debit').map((l) => l.amountPaise));
  }

  /** Today's movements (Money today: "Money moving today"). */
  async today(now = new Date()) {
    const { from } = istDayBounds(istDay(now));
    return this.movements(from, now);
  }

  /** Close one IST day: every line matched, and the bank's closing balance agrees (or a written reason). */
  async closeDay(input: { day?: unknown; bankClosingPaise?: unknown; note?: unknown; confirmEarlierOpen?: unknown }, actorId: string, now = new Date()) {
    await this.assertMoneyRole(actorId);
    if (typeof input.day !== 'string') throw new BadRequestException('day must be yyyy-mm-dd');
    let bounds: { from: Date; to: Date };
    try {
      bounds = istDayBounds(input.day);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const day = input.day;
    if (day > istDay(now)) throw new BadRequestException('A day in the future cannot be closed');
    if (this.locks) await this.locks.assertOpen(day.slice(0, 7), 'its bank days');
    let bankClosingPaise: number;
    try {
      bankClosingPaise = parsePaise(input.bankClosingPaise, 'bankClosingPaise', { allowZero: true });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    if (await this.prisma.bankDayClose.findUnique({ where: { day } })) throw new ConflictException(`${day} is already closed`);
    const ob = await this.openingBalance();
    if (ob && day < ob.day) throw new BadRequestException(`The books start on ${ob.day} with the opening balance, so ${day} is not closed`);
    // P2-01 (5 Dec 2026): no opening balance — days before the first money in our books need no closing.
    if (!ob) {
      const first = await this.firstMovementDay();
      if (first && day < first) throw new BadRequestException(`The books start on ${first} (the first money in our books), so ${day} needs no closing`);
    }
    const later = await this.prisma.bankDayClose.findFirst({ where: { day: { gt: day } }, orderBy: { day: 'desc' }, select: { day: true } });
    if (later) throw new BadRequestException(`${later.day} is already closed, so ${day} cannot be closed now. Reopen the later closed days on Bank first (newest first), then close the days in order.`);
    // NB-02 (5 Dec 2026): bank days are closed strictly in order — only the oldest open day. Closing a
    // later day first would lock the earlier ones and the month could never be fully closed.
    const next = await this.nextDayToClose(ob?.day ?? null);
    if (next && next < day) {
      const open = await this.earlierOpenDays(day, ob?.day ?? null);
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'earlier_days_open',
        nextDay: next,
        days: open.days,
        message: `Close ${next} first: bank days are closed in order, oldest first${open.days.length > 1 ? ` (${open.days.length}${open.capped ? '+' : ''} earlier days are still open)` : ''}.`,
      });
    }
    const unmatched = await this.prisma.bankCredit.count({ where: { status: 'unmatched', receivedAt: { gte: bounds.from, lte: bounds.to } } });
    if (unmatched > 0) throw new BadRequestException(`${unmatched} credit${unmatched === 1 ? '' : 's'} on ${day} still need${unmatched === 1 ? 's' : ''} matching or returning before the day is closed`);
    const view = await this.bank({ from: bounds.from, to: bounds.to }, now);
    const row = view.days.find((d) => d.day === day);
    if (!row) throw new BadRequestException('Could not work out that day');
    const differencePaise = bankClosingPaise - row.booksClosingPaise;
    if (differencePaise !== 0 && !note) {
      throw new BadRequestException(`The bank says ${rupeesText(bankClosingPaise)} but our books say ${rupeesText(row.booksClosingPaise)}. Record the missing line (for example bank charges as an expense) or write why they differ.`);
    }
    const closed = await this.prisma.bankDayClose.create({
      data: {
        day,
        openingPaise: row.openingPaise,
        inPaise: row.inPaise,
        outPaise: row.outPaise,
        booksClosingPaise: row.booksClosingPaise,
        bankClosingPaise,
        differencePaise,
        note,
        closedByStaffId: actorId,
        closedAt: now,
      },
    });
    await this.audit.log({
      actorId,
      action: 'bank_day.closed',
      entityType: 'BankDayClose',
      entityCode: day,
      after: { openingPaise: row.openingPaise, inPaise: row.inPaise, outPaise: row.outPaise, booksClosingPaise: row.booksClosingPaise, bankClosingPaise, differencePaise },
      changedFields: ['bankClosingPaise'],
      reason: note,
    });
    return closed;
  }

  /**
   * NB-02 (5 Dec 2026): the oldest bank day still to close — the day after the last closed day (if it
   * is on or after the opening balance), else the opening balance's day, else the first day with any
   * money in the books. Null when nothing is in the books yet.
   */
  async nextDayToClose(openingDay: string | null): Promise<string | null> {
    const lastClose = await this.prisma.bankDayClose.findFirst({ orderBy: { day: 'desc' }, select: { day: true } });
    if (lastClose && (!openingDay || lastClose.day >= openingDay)) return nextDay(lastClose.day);
    if (openingDay) return openingDay;
    return this.firstMovementDay();
  }

  /**
   * The IST day of the first movement in our books, of any kind the Bank view counts: a credit, a
   * payment out, a bill paid from the bank, a salary paid from the bank (Codex on #283), money returned.
   */
  async firstMovementDay(): Promise<string | null> {
    return firstMovementDay(this.prisma);
  }


  /**
   * Open (not closed) days before `day`, oldest first: from the day after the last closed day before
   * it — else the opening balance's day, else the first day with any money in the books — up to the
   * day before. At most 62 days are looked at (`capped` says there are older ones).
   */
  async earlierOpenDays(day: string, openingDay: string | null): Promise<{ days: string[]; capped: boolean }> {
    const lastClose = await this.prisma.bankDayClose.findFirst({ where: { day: { lt: day } }, orderBy: { day: 'desc' }, select: { day: true } });
    let startDay: string | null = null;
    if (lastClose && (!openingDay || lastClose.day >= openingDay)) startDay = nextDay(lastClose.day);
    else if (openingDay) startDay = openingDay;
    else startDay = await this.firstMovementDay();
    if (!startDay || startDay >= day) return { days: [], capped: false };
    const days: string[] = [];
    let cursor = startDay;
    let capped = false;
    // Only the 62 days just before `day` are listed.
    const earliest = istDay(new Date(istDayBounds(day).from.getTime() - MAX_BANK_DAYS * 86_400_000));
    if (cursor < earliest) {
      cursor = earliest;
      capped = true;
    }
    while (cursor < day) {
      days.push(cursor);
      cursor = nextDay(cursor);
    }
    return { days, capped };
  }

  // ------------------------------------------------------------ invoices

  async invoices(range: DateRange, filters: { status?: string; type?: string; search?: string }, now = new Date()) {
    const s = filters.search;
    const [paid, waiting, receipts, flags, paymentInvoices] = await Promise.all([
      filters.type === 'activation'
        ? Promise.resolve([])
        : this.prisma.placement.findMany({
            where: {
              invoiceCode: { not: null },
              paidAt: { gte: range.from, lte: range.to },
              ...(s ? { OR: [{ invoiceCode: contains(s) }, { code: contains(s) }, { business: { name: contains(s) } }] } : {}),
            },
            orderBy: { paidAt: 'desc' },
            take: 2000,
            include: { business: { select: { id: true, code: true, name: true } }, vacancy: { select: { id: true } }, tdsReceivables: true, payments: { where: { type: { in: ['placement_fee', 'replacement_upgrade'] } }, select: { id: true, amount: true, status: true } } },
          }),
      filters.type === 'activation'
        ? Promise.resolve([])
        : this.prisma.placement.findMany({
            where: { status: 'awaiting_payment', ...(s ? { OR: [{ code: contains(s) }, { business: { name: contains(s) } }] } : {}) },
            orderBy: { selectedAt: 'asc' },
            take: 2000,
            include: { business: { select: { id: true, code: true, name: true, firstHireFeePaise: true } }, payments: { where: { type: { in: ['placement_fee', 'replacement_upgrade'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, amount: true, status: true } } },
          }),
      filters.type === 'placement_fee'
        ? Promise.resolve([])
        : this.prisma.payment.findMany({
            where: {
              type: { in: ['activation', 'reactivation', 'activation_balance'] },
              status: { in: RECEIVED_STATUSES },
              OR: [{ confirmedAt: { gte: range.from, lte: range.to } }, { confirmedAt: null, paidAt: { gte: range.from, lte: range.to } }],
              ...(s ? { AND: [{ OR: [{ code: contains(s) }, { jobSeeker: { name: contains(s) } }, { jobSeeker: { code: contains(s) } }] }] } : {}),
            },
            orderBy: { confirmedAt: 'desc' },
            take: 2000,
            include: { jobSeeker: { select: { id: true, code: true, name: true } } },
          }),
      this.prisma.reviewFlag.findMany({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'payment' }, select: { subjectId: true, details: true } }),
      // Owner, 4 Dec 2026: the business ₹499 first hire and a guarantee added later are invoices of
      // their own, on the payment, dated in the month paid (GST per the GST setting).
      filters.type === 'activation'
        ? Promise.resolve([])
        : this.prisma.payment.findMany({
            where: {
              invoiceCode: { not: null },
              status: { in: RECEIVED_STATUSES },
              OR: [{ confirmedAt: { gte: range.from, lte: range.to } }, { confirmedAt: null, paidAt: { gte: range.from, lte: range.to } }],
              // NB-08 (5 Dec 2026): a PL- code finds the first-hire / guarantee invoice of its placement.
              ...(s ? { AND: [{ OR: [{ code: contains(s) }, { invoiceCode: contains(s) }, { business: { name: contains(s) } }, { placement: { code: contains(s) } }] }] } : {}),
            },
            orderBy: { confirmedAt: 'desc' },
            take: 2000,
            select: { id: true, code: true, type: true, amount: true, method: true, invoiceCode: true, invoiceFeePaise: true, invoiceGstPaise: true, confirmedAt: true, paidAt: true, createdAt: true, business: { select: { code: true, name: true } }, placement: { select: { id: true, code: true } } },
          }),
    ]);
    const flagByPayment = new Map(flags.map((f) => [f.subjectId, (f.details ?? {}) as Record<string, unknown>]));
    // No-bypass charges (raised by the CEO) are GST invoices too: raised in the period, or still waiting.
    const charges =
      filters.type === 'activation' || filters.type === 'placement_fee'
        ? []
        : await this.prisma.bypassCharge.findMany({
            where: {
              status: 'raised',
              ...(s ? { OR: [{ code: contains(s) }, { invoiceCode: contains(s) }] } : {}),
            },
            orderBy: { raisedAt: 'desc' },
            take: 500,
          });
    const chargePayments = charges.length
      ? await this.prisma.payment.findMany({ where: { id: { in: charges.map((c) => c.paymentId).filter((x): x is string => Boolean(x)) } }, select: { id: true, status: true, confirmedAt: true } })
      : [];
    const chargeBusinesses = charges.length
      ? await this.prisma.business.findMany({ where: { id: { in: charges.map((c) => c.businessId) } }, select: { id: true, code: true, name: true } })
      : [];
    const chargePay = new Map(chargePayments.map((p) => [p.id, p]));
    const chargeBiz = new Map(chargeBusinesses.map((b) => [b.id, b]));
    const chargeRows = charges
      .map((c) => {
        const pay = c.paymentId ? chargePay.get(c.paymentId) : undefined;
        const paid = Boolean(pay && RECEIVED_STATUSES.includes(pay.status));
        const date = paid ? (pay!.confirmedAt ?? c.raisedAt) : c.raisedAt;
        const biz = chargeBiz.get(c.businessId);
        return {
          id: c.id,
          kind: 'invoice' as const,
          number: c.invoiceCode,
          to: biz ? { code: biz.code, name: biz.name } : null,
          forWhat: { type: 'bypass_charge', placementCode: c.code, placementId: null },
          feePaise: c.feePaise + c.penaltyPaise,
          gstPaise: c.gstPaise,
          totalPaise: c.totalPaise,
          date: date.toISOString(),
          status: paid ? 'paid' : daysSince(c.raisedAt, now) > 1 ? 'overdue' : 'waiting',
          waitingDays: paid ? null : daysSince(c.raisedAt, now),
          tds: null,
          shortByPaise: null,
          paymentId: c.paymentId,
          downloadPath: c.status === 'cancelled' ? null : bypassInvoicePath(c.id),
          _inRange: date >= range.from && date <= range.to,
          _paid: paid,
        };
      })
      .filter((r) => !r._paid || r._inRange)
      .map(({ _inRange, _paid, ...r }) => (void _inRange, void _paid, r));
    const rows = [
      ...chargeRows,
      ...paid.map((p) => {
        const tds = p.tdsReceivables[0] ?? null;
        return {
          id: p.id,
          kind: 'invoice' as const,
          number: p.invoiceCode,
          to: { code: p.business.code, name: p.business.name },
          forWhat: { type: 'placement_fee', placementCode: p.code, placementId: p.id },
          // What the invoice printed when issued (adding the guarantee never rewrites it).
          ...invoicedOnPlacement(p),
          date: p.paidAt!.toISOString(),
          status: tds ? (tds.status === 'certificate_received' ? 'tds_received' : 'tds_due') : 'paid',
          waitingDays: null as number | null,
          tds: tds ? { id: tds.id, amountPaise: tds.amountPaise, status: tds.status, note: tds.sectionNote } : null,
          shortByPaise: null as number | null,
          paymentId: p.payments[0]?.id ?? null,
          downloadPath: invoicePath(p.id),
        };
      }),
      ...waiting.map((p) => {
        const pay = p.payments[0] ?? null;
        const flag = pay ? flagByPayment.get(pay.id) : undefined;
        const since = p.selectedAt ?? p.createdAt;
        // What is still owed: a first hire's ₹499 already paid comes off (it has its own invoice).
        const owedTotal = owedOnPlacement(p);
        const owed = placementInvoiceAmounts(p, p.business.firstHireFeePaise) ?? { feePaise: owedTotal, gstPaise: 0 };
        return {
          id: p.id,
          kind: 'invoice' as const,
          number: null,
          to: { code: p.business.code, name: p.business.name },
          forWhat: { type: 'placement_fee', placementCode: p.code, placementId: p.id },
          feePaise: owed.feePaise,
          gstPaise: owed.gstPaise,
          totalPaise: owed.feePaise + owed.gstPaise,
          date: since.toISOString(),
          status: flag ? 'less' : p.paymentDueAt && p.paymentDueAt < now ? 'overdue' : 'waiting',
          waitingDays: daysSince(since, now),
          tds: null,
          shortByPaise: flag && typeof flag.shortByPaise === 'number' ? flag.shortByPaise : flag && typeof flag.expectedAmountPaise === 'number' && typeof flag.receivedAmountPaise === 'number' ? flag.expectedAmountPaise - flag.receivedAmountPaise : null,
          paymentId: pay?.id ?? null,
          downloadPath: null,
        };
      }),
      ...paymentInvoices.map((p) => {
        const gstPaise = p.invoiceGstPaise ?? 0;
        const feePaise = p.invoiceFeePaise ?? p.amount - gstPaise;
        return {
          id: p.id,
          kind: 'invoice' as const,
          number: p.invoiceCode,
          to: p.business ? { code: p.business.code, name: p.business.name } : null,
          forWhat: { type: p.type, placementCode: p.placement?.code ?? null, placementId: p.placement?.id ?? null },
          feePaise,
          gstPaise,
          totalPaise: feePaise + gstPaise,
          date: (p.confirmedAt ?? p.paidAt ?? p.createdAt).toISOString(),
          status: 'paid',
          waitingDays: null as number | null,
          tds: null,
          shortByPaise: null as number | null,
          paymentId: p.id,
          downloadPath: p.invoiceCode ? paymentInvoicePath(p.id) : receiptPath(p.id),
        };
      }),
      ...receipts.map((p) => ({
        id: p.id,
        kind: 'receipt' as const,
        number: p.code,
        to: p.jobSeeker ? { code: p.jobSeeker.code, name: p.jobSeeker.name } : null,
        forWhat: { type: p.type === 'activation_balance' ? 'activation_balance' : 'activation', placementCode: null, placementId: null },
        feePaise: p.amount,
        gstPaise: 0,
        totalPaise: p.amount,
        date: (p.confirmedAt ?? p.paidAt ?? p.createdAt).toISOString(),
        status: 'receipt',
        waitingDays: null,
        tds: null,
        shortByPaise: null,
        paymentId: p.id,
        downloadPath: receiptPath(p.id),
      })),
    ];
    const filtered = rows.filter((r) => {
      if (!filters.status) return true;
      if (filters.status === 'unpaid') return ['waiting', 'overdue', 'less'].includes(r.status);
      if (filters.status === 'paid') return ['paid', 'tds_received', 'receipt'].includes(r.status);
      return r.status === filters.status;
    });
    const placementInvoices = rows.filter((r) => r.kind === 'invoice' && r.number);
    const unpaid = rows.filter((r) => ['waiting', 'overdue', 'less'].includes(r.status));
    return {
      rows: filtered,
      summary: {
        invoiceCount: placementInvoices.length,
        invoicedPaise: sumPaise(placementInvoices.map((r) => r.totalPaise)),
        overdueCount: unpaid.filter((r) => r.status === 'overdue').length,
        unpaidCount: unpaid.length,
        unpaidPaise: sumPaise(unpaid.map((r) => r.totalPaise)),
        receiptCount: rows.filter((r) => r.kind === 'receipt').length,
      },
    };
  }

  /** "Mark certificate received" for TDS a business deducted. */
  async certificateReceived(id: string, actorId: string) {
    await this.assertMoneyRole(actorId);
    const tds = await this.prisma.tdsReceivable.findUnique({ where: { id }, include: { payment: { select: { code: true } } } });
    if (!tds) throw new NotFoundException(`TDS record '${id}' not found`);
    if (tds.status === 'certificate_received') throw new BadRequestException('The certificate is already marked received');
    const updated = await this.prisma.tdsReceivable.update({ where: { id }, data: { status: 'certificate_received' } });
    await this.audit.log({
      actorId,
      action: 'tds.certificate_received',
      entityType: 'TdsReceivable',
      entityCode: tds.payment.code,
      before: { status: tds.status },
      after: { status: 'certificate_received', amountPaise: tds.amountPaise },
      changedFields: ['status'],
    });
    return updated;
  }

  private async assertMoneyRole(actorId: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { role: true } });
    if (!staff || !['ceo', 'finance'].includes(staff.role)) throw new ForbiddenException('Only Finance or the CEO handles the books');
  }
}

/** The IST day after a day key. */
function nextDay(day: string): string {
  return istDay(new Date(istDayBounds(day).to.getTime() + 1));
}

/** "₹12,345.50" for messages (never paise). */
function rupeesText(paise: number): string {
  const sign = paise < 0 ? '−' : '';
  const abs = Math.abs(paise);
  return `${sign}₹${Math.floor(abs / 100).toLocaleString('en-IN')}${abs % 100 ? `.${String(abs % 100).padStart(2, '0')}` : ''}`;
}
