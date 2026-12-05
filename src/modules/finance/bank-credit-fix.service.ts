import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { assertUtrShape, assertUtrUnused, isUniqueViolation, normaliseUtr, utrUsed } from '../../common/money/utr-registry';
import { MonthLockService } from '../month-lock/month-lock.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { PaymentService, manualCreditDateOnly, manualCreditReceivedAt } from '../payment/payment.service';
import { istDay } from './finance-rules';
import { relinkToVoidedPayment, waitingForRealLine } from './voided-credit-relink';

/** The most a statement credit can be (the same cap as "Add from statement"). */
const MAX_CREDIT_PAISE = 1_000_000_000;
const EARLIEST = new Date('2000-01-01T00:00:00+05:30');

export interface CorrectCreditInput {
  amountPaise?: unknown;
  receivedAt?: unknown;
  bankUtr?: unknown;
  payerName?: unknown;
  remark?: unknown;
  reason?: unknown;
}

function reasonOf(value: unknown, what: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new BadRequestException(`Write why ${what}`);
  return text.slice(0, 300);
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException('Text fields must be text');
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

/**
 * M-1 / S2 (5 Dec 2026): a statement credit typed wrongly (₹4,990 for ₹499, the wrong day, a UTR
 * typo) can be put right instead of being "returned" or "set aside" (both untrue).
 *
 * - Correct: an UNMATCHED credit — amount, date, UTR, payer name, narration — by Finance or the
 *   CEO, with a reason, audited (before and after; names and narration are not copied into the
 *   audit log, only that they changed). Its open payment flags close (they were about the old
 *   figures); it is then matched on Match like any credit.
 * - Void: the line is not on the statement at all (typed twice, the wrong account's statement).
 *   An unmatched credit: Finance or the CEO, with a reason. A matched credit: the CEO only (there is
 *   no "undo the match"), with a reason; the payment keeps its confirmation and gets a flag so the
 *   CEO and Finance check which bank line really paid it. A voided credit is out of Money in, Bank
 *   and the books, and its UTR is freed so the right line can be added with it.
 */
@Injectable()
export class BankCreditFixService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly locks?: MonthLockService,
    @Optional() private readonly flags?: ReviewFlagService,
    @Optional() private readonly payments?: PaymentService,
  ) {}

  async correct(creditId: string, input: CorrectCreditInput, actorId: string, now = new Date()) {
    await this.actor(actorId);
    const reason = reasonOf(input.reason, 'the credit is corrected');
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') {
      throw new ConflictException(
        credit.status === 'matched'
          ? 'This credit is matched to a payment, so it cannot be corrected. If it is not on the statement at all, the CEO can void it with a reason.'
          : `This credit is ${credit.status === 'ignored' ? 'set aside' : credit.status}; only an unmatched credit is corrected`,
      );
    }
    if (credit.source !== 'finance_manual') throw new BadRequestException("Only a credit typed in from the statement is corrected; the bank's own feed is never changed");

    let amountPaise = credit.amountPaise;
    if (input.amountPaise !== undefined && input.amountPaise !== null && input.amountPaise !== '') {
      const n = typeof input.amountPaise === 'string' ? Number(input.amountPaise) : input.amountPaise;
      if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0 || n > MAX_CREDIT_PAISE) {
        throw new BadRequestException('The amount must be more than ₹0 and at most ₹1,00,00,000, in whole paise');
      }
      amountPaise = n;
    }
    let receivedAt = credit.receivedAt;
    let receivedDateOnly = credit.receivedDateOnly;
    if (typeof input.receivedAt === 'string' && input.receivedAt.trim()) {
      receivedAt = manualCreditReceivedAt(input.receivedAt, now);
      if (receivedAt.getTime() < EARLIEST.getTime()) throw new BadRequestException('The date is before the year 2000; check the year on the statement');
      receivedDateOnly = manualCreditDateOnly(input.receivedAt);
    } else if (input.receivedAt !== undefined && input.receivedAt !== null && input.receivedAt !== '') {
      throw new BadRequestException('The date must be yyyy-mm-dd, or a date and time');
    }
    let bankUtr = credit.bankUtr;
    if (typeof input.bankUtr === 'string' && input.bankUtr.trim()) {
      bankUtr = assertUtrShape(normaliseUtr(input.bankUtr));
    }
    const payerNameIn = optionalText(input.payerName, 120);
    const remarkIn = optionalText(input.remark, 300);
    const payerName = payerNameIn === undefined ? credit.payerName : payerNameIn;
    const remark = remarkIn === undefined ? credit.remark : remarkIn;

    const changed: string[] = [];
    if (amountPaise !== credit.amountPaise) changed.push('amountPaise');
    if (receivedAt.getTime() !== credit.receivedAt.getTime()) changed.push('receivedAt');
    if (bankUtr !== credit.bankUtr) changed.push('bankUtr');
    if (payerName !== credit.payerName) changed.push('payerName');
    if (remark !== credit.remark) changed.push('remark');
    if (!changed.length) throw new BadRequestException('Nothing was changed');

    // A closed month never changes, on either the old or the new date.
    if (this.locks) {
      await this.locks.assertOpenOn(credit.receivedAt, 'its bank credits');
      if (changed.includes('receivedAt')) await this.locks.assertOpenOn(receivedAt, 'its bank credits');
    }
    if (bankUtr !== credit.bankUtr) await assertUtrUnused(this.prisma, bankUtr, { bankCreditId: credit.id });

    const claimed = await this.prisma.bankCredit
      .updateMany({
        where: { id: credit.id, status: 'unmatched', updatedAt: credit.updatedAt },
        data: { amountPaise, receivedAt, receivedDateOnly, bankUtr, payerName, remark },
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw utrUsed(bankUtr);
        throw error;
      });
    if (claimed.count !== 1) throw new ConflictException('This credit changed meanwhile (matched, returned or set aside); reload');

    await this.closeFlags(credit.id, `Credit corrected (typed wrongly): ${reason}`, actorId, now);
    // P2-02 (5 Dec 2026): match it again by the reference in its note, as a new line would be; the
    // right flag is raised again when it still does not match.
    const rematch = this.payments ? await this.payments.rematchCorrectedCredit(credit.id, actorId, now).catch(() => null) : null;
    await this.audit.log({
      actorId,
      action: 'bank_credit.corrected',
      entityType: 'BankCredit',
      entityCode: bankUtr,
      before: { amountPaise: credit.amountPaise, receivedAt: credit.receivedAt.toISOString(), bankUtr: credit.bankUtr },
      after: {
        amountPaise,
        receivedAt: receivedAt.toISOString(),
        bankUtr,
        // Names and narration can carry personal data: only that they changed.
        payerNameChanged: changed.includes('payerName'),
        remarkChanged: changed.includes('remark'),
        rematch: rematch ? { status: rematch.status ?? null, reason: rematch.reason ?? null, paymentId: rematch.paymentId ?? null } : null,
      },
      changedFields: changed,
      reason,
    });
    const fresh = await this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
    return {
      ...fresh,
      match: rematch ? { status: rematch.status ?? 'unmatched', reason: rematch.reason ?? null, paymentId: rematch.paymentId ?? null } : null,
      closedDays: await this.closedDays([credit.receivedAt, receivedAt]),
    };
  }

  async voidCredit(creditId: string, input: { reason?: unknown }, actorId: string, now = new Date()) {
    const actor = await this.actor(actorId);
    const reason = reasonOf(input.reason, 'the credit is voided');
    const credit = await this.prisma.bankCredit.findUnique({
      where: { id: creditId },
      include: { matchedPayment: { select: { id: true, code: true, type: true, status: true } } },
    });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status === 'matched') {
      if (actor.role !== 'ceo') {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'needs_ceo',
          message: 'This credit is matched to a payment. Only the CEO can void a matched credit (there is no undo of a match); send it to the CEO with the reason.',
        });
      }
      if (credit.matchedPayment?.type === 'duplicate_refund') {
        throw new ConflictException('This credit is a duplicate ₹499 with a refund raised for it. Sort out that refund on Payouts first; voiding the credit would leave a refund for money that never came.');
      }
    } else if (credit.status !== 'unmatched') {
      throw new ConflictException(`This credit is ${credit.status === 'ignored' ? 'set aside' : credit.status}; only an unmatched credit (or, for the CEO, a matched one) is voided`);
    }
    if (credit.source !== 'finance_manual') throw new BadRequestException("Only a credit typed in from the statement is voided; the bank's own feed is never changed");
    if (this.locks) await this.locks.assertOpenOn(credit.receivedAt, 'its bank credits');

    const paymentId = credit.status === 'matched' ? credit.matchedPaymentId : null;
    const claimed = await this.prisma.bankCredit.updateMany({
      where: { id: credit.id, status: credit.status, updatedAt: credit.updatedAt },
      data: {
        status: 'void',
        // The typed UTR is freed so the right line can be added with it; it is kept here.
        bankUtr: `VOID-${credit.id}`,
        voidedUtr: credit.bankUtr,
        voidedAt: now,
        voidedByStaffId: actorId,
        voidReason: reason,
        matchedPaymentId: null,
        voidedMatchedPaymentId: paymentId,
      },
    });
    if (claimed.count !== 1) throw new ConflictException('This credit changed meanwhile; reload');

    await this.closeFlags(credit.id, `Credit voided (typed wrongly): ${reason}`, actorId, now);
    if (paymentId && this.flags) {
      // The payment stays confirmed; which bank line paid it is now for the CEO and Finance to check.
      await this.flags.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: paymentId,
        details: { reason: 'matched_credit_voided', voidedUtr: credit.bankUtr, amountPaise: credit.amountPaise, voidedByStaffId: actorId, note: reason },
      });
    }
    await this.audit.log({
      actorId,
      action: 'bank_credit.voided',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: credit.status, bankUtr: credit.bankUtr, amountPaise: credit.amountPaise, receivedAt: credit.receivedAt.toISOString(), paymentCode: credit.matchedPayment?.code ?? null },
      after: { status: 'void', utrFreed: true, paymentKeepsConfirmation: Boolean(paymentId) },
      changedFields: ['status', 'bankUtr', 'voidedUtr', 'voidedAt', 'voidedByStaffId', 'voidReason', ...(paymentId ? ['matchedPaymentId', 'voidedMatchedPaymentId'] : [])],
      reason,
    });
    const fresh = await this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
    return { ...fresh, closedDays: await this.closedDays([credit.receivedAt]) };
  }

  /**
   * Codex on #276 (P1): payments whose matched credit was voided and that still have no live credit,
   * of the same amount as this unmatched credit — offered on Match so its real line can go back to it.
   */
  async voidedPayments(creditId: string, actorId: string) {
    await this.actor(actorId);
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') return { rows: [] };
    const voided = await this.prisma.bankCredit.findMany({
      where: { status: 'void', voidedMatchedPaymentId: { not: null }, amountPaise: credit.amountPaise },
      select: { voidedMatchedPaymentId: true, voidedAt: true, voidedUtr: true },
      take: 200,
    });
    const ids = [...new Set(voided.map((v) => v.voidedMatchedPaymentId!))];
    if (!ids.length) return { rows: [] };
    const [payments, live] = await Promise.all([
      this.prisma.payment.findMany({
        where: { id: { in: ids }, status: 'succeeded' },
        select: { id: true, code: true, type: true, amount: true, expectedAmountPaise: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { code: true, name: true } } },
      }),
      this.prisma.bankCredit.findMany({ where: { matchedPaymentId: { in: ids } }, select: { matchedPaymentId: true } }),
    ]);
    const linked = new Set(live.map((l) => l.matchedPaymentId));
    return {
      rows: payments
        .filter((p) => !linked.has(p.id) && (p.expectedAmountPaise ?? p.amount) === credit.amountPaise)
        .map((p) => {
          const v = voided.find((x) => x.voidedMatchedPaymentId === p.id)!;
          return { paymentId: p.id, paymentCode: p.code, type: p.type, who: p.jobSeeker ?? p.business ?? null, amountPaise: p.expectedAmountPaise ?? p.amount, voidedAt: v.voidedAt?.toISOString() ?? null, voidedUtr: v.voidedUtr };
        }),
    };
  }

  /** Link an unmatched credit (the real line) to a payment whose matched credit was voided (Finance or CEO, audited). */
  async relinkVoided(creditId: string, input: { paymentId?: unknown }, actorId: string, now = new Date()) {
    await this.actor(actorId);
    const paymentId = typeof input.paymentId === 'string' ? input.paymentId.trim() : '';
    if (!paymentId) throw new BadRequestException('Choose the payment');
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') throw new ConflictException(`This credit is ${credit.status}; only an unmatched credit is linked`);
    if (this.locks) await this.locks.assertOpenOn(credit.receivedAt, 'its bank credits');
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true, code: true, status: true, amount: true, expectedAmountPaise: true } });
    if (!payment) throw new NotFoundException(`Payment '${paymentId}' not found`);
    if (!(await waitingForRealLine(this.prisma, payment))) {
      throw new BadRequestException('This payment is not waiting for its bank line (only a payment whose matched credit was voided is linked this way)');
    }
    if ((payment.expectedAmountPaise ?? payment.amount) !== credit.amountPaise) throw new BadRequestException('The credit and the payment must be the same amount');
    await assertUtrUnused(this.prisma, credit.bankUtr, { paymentId: payment.id, bankCreditId: credit.id });
    const linked = await relinkToVoidedPayment(this.prisma, { creditId: credit.id, paymentId: payment.id, bankUtr: credit.bankUtr, actorId, now });
    if (!linked) throw new ConflictException('This credit changed meanwhile; reload');
    await this.closeFlags(credit.id, `Linked to ${payment.code} (its earlier credit was voided)`, actorId, now);
    await this.audit.log({
      actorId,
      action: 'bank_credit.relinked_after_void',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: 'unmatched' },
      after: { status: 'matched', paymentCode: payment.code, amountPaise: credit.amountPaise, by: 'hand' },
      changedFields: ['status', 'matchedPaymentId'],
      reason: 'Real bank line of a payment whose credit was voided',
    });
    return this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  }

  /** The CEO's "void its bank credit" from C-Payments: the statement credit a payment was matched to. */
  async voidCreditOfPayment(paymentId: string, input: { reason?: unknown }, actorId: string, now = new Date()) {
    await this.actor(actorId);
    const credit = await this.prisma.bankCredit.findFirst({ where: { matchedPaymentId: paymentId, status: 'matched' }, select: { id: true } });
    if (!credit) throw new NotFoundException('No statement credit is matched to this payment');
    return this.voidCredit(credit.id, input, actorId, now);
  }

  /** Open payment flags about the credit (or a payment naming it) close: they were about the wrong figures. */
  private async closeFlags(creditId: string, resolution: string, actorId: string, now: Date) {
    const where: Prisma.ReviewFlagWhereInput = {
      kind: 'payment_mismatch',
      status: 'open',
      OR: [
        { subjectType: 'bank_credit', subjectId: creditId },
        { subjectType: 'payment', details: { path: ['bankCreditId'], equals: creditId } },
      ],
    };
    const open = (await this.prisma.reviewFlag.findMany({ where, select: { id: true } })) ?? [];
    if (!open.length) return;
    await this.prisma.reviewFlag.updateMany({
      where: { id: { in: open.map((f) => f.id) } },
      data: { status: 'dismissed', resolution: resolution.slice(0, 500), resolvedAt: now, resolvedByStaffId: actorId },
    });
    for (const flag of open) await this.flags?.refreshBell(flag.id);
  }

  /** Bank days already closed that this change touches (their closing no longer agrees: Bank marks them changed). */
  private async closedDays(dates: Date[]): Promise<string[]> {
    const days = [...new Set(dates.map((d) => istDay(d)))];
    const model = (this.prisma as unknown as { bankDayClose?: { findMany: (a: { where: { day: { in: string[] } }; select: { day: true } }) => Promise<{ day: string }[]> } }).bankDayClose;
    if (!model?.findMany) return [];
    return (await model.findMany({ where: { day: { in: days } }, select: { day: true } })).map((d) => d.day).sort();
  }

  private async actor(actorId: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!staff || !['ceo', 'finance'].includes(staff.role)) throw new ForbiddenException('Only Finance or the CEO handles the books');
    return staff;
  }
}
