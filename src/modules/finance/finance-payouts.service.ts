import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { PricingService } from '../pricing/pricing.service';
import { PaymentService } from '../payment/payment.service';
import { assertUtrShape } from '../../common/money/utr-registry';
import { assertBankDayOpen, parsePaidOn } from './money-dates';
import { MonthLockService } from '../month-lock/month-lock.service';
import { businessRefundNeedsCeo } from '../../common/money/approval-limits';
import { RECEIVED_STATUSES, contains, sumPaise } from '../ceo-portal/ceo-common';
import { financialYear, payoutState, tdsWarning } from './finance-rules';
import { refundWhy } from './finance-refunds.service';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { SELF_REFERRAL_FLAG } from '../payment/self-referral';

export const PAYOUT_LIST_TYPES = ['referral_payout', 'refund', 'duplicate_refund'];
const OPEN_STATUSES = ['pending', 'approved', 'processing', 'failed'];

type PayoutPayment = Prisma.PaymentGetPayload<{
  include: {
    referral: { select: { id: true; code: true; name: true } };
    jobSeeker: { select: { id: true; code: true; name: true } };
    business: { select: { id: true; code: true; name: true } };
    placement: { select: { id: true; code: true; businessId: true; business: { select: { id: true; code: true; name: true } }; jobSeeker: { select: { name: true } } } };
  };
}>;

export interface PayInput {
  utr?: unknown;
  receiverNameShown?: unknown;
  /** 5 Dec 2026: the day the money left the bank (yyyy-mm-dd, IST); default today. */
  paidOn?: unknown;
}

/** "7 Dec, 10:00 am" in India time, for messages (never a raw UTC time). */
function istWhen(at: Date): string {
  return at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}

/** Who receives a payout, as recordPayout resolves it. */
function receiver(p: PayoutPayment): { ownerType: string; ownerId: string } {
  if (p.type === 'referral_payout') return { ownerType: 'referral', ownerId: p.referralId || p.subjectId };
  if (p.jobSeekerId || p.subjectType === 'job_seeker') return { ownerType: 'job_seeker', ownerId: p.jobSeekerId || p.subjectId };
  return { ownerType: 'business', ownerId: p.businessId || p.placement?.businessId || p.subjectId };
}

/**
 * Payouts paid daily (FN-Payouts): referral payouts and the
 * refunds Finance may pay, each with whether it can be paid today. Paying runs
 * the existing approval checks (refund eligibility, limits, referral terms) and
 * records the UTR with the name the UPI app showed (PaymentService).
 */
@Injectable()
export class FinancePayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly payments: PaymentService,
    @Optional() private readonly locks?: MonthLockService,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
  ) {}

  async list(filters: { status?: string; who?: string; search?: string }, now = new Date()) {
    const policy = await this.pricing.current();
    const and: Prisma.PaymentWhereInput[] = [{ type: { in: PAYOUT_LIST_TYPES } }, { status: { in: OPEN_STATUSES } }];
    if (filters.who === 'referral') and.push({ type: 'referral_payout' });
    // NB-12 (5 Dec 2026): a job seeker's refund is a job seeker's payout even when only its subject says so
    // (as receiver() decides who is paid).
    if (filters.who === 'job_seeker') and.push({ type: { in: ['refund', 'duplicate_refund'] }, OR: [{ jobSeekerId: { not: null } }, { subjectType: 'job_seeker' }] });
    if (filters.who === 'business') and.push({ type: 'refund', jobSeekerId: null, NOT: { subjectType: 'job_seeker' } });
    if (filters.who === 'refunds') and.push({ type: { in: ['refund', 'duplicate_refund'] } });
    if (filters.search) {
      and.push({
        OR: [
          { code: contains(filters.search) },
          { referral: { OR: [{ name: contains(filters.search) }, { code: contains(filters.search) }] } },
          { jobSeeker: { OR: [{ name: contains(filters.search) }, { code: contains(filters.search) }] } },
          { business: { OR: [{ name: contains(filters.search) }, { code: contains(filters.search) }] } },
          { placement: { code: contains(filters.search) } },
        ],
      });
    }
    const payments: PayoutPayment[] = await this.prisma.payment.findMany({
      where: { AND: and },
      orderBy: { createdAt: 'asc' },
      take: 2000,
      include: {
        referral: { select: { id: true, code: true, name: true } },
        jobSeeker: { select: { id: true, code: true, name: true } },
        business: { select: { id: true, code: true, name: true } },
        placement: { select: { id: true, code: true, businessId: true, business: { select: { id: true, code: true, name: true } }, jobSeeker: { select: { name: true } } } },
      },
    });
    const owners = payments.map(receiver);
    const accounts = owners.length
      ? await this.prisma.payoutAccount.findMany({
          where: { OR: owners.map((o) => ({ ownerType: o.ownerType, ownerId: o.ownerId })), status: { not: 'superseded' } },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const accountFor = (o: { ownerType: string; ownerId: string }, p: PayoutPayment) =>
      (p.payoutAccountId ? accounts.find((a) => a.id === p.payoutAccountId) : undefined) ??
      accounts.find((a) => a.ownerType === o.ownerType && a.ownerId === o.ownerId) ??
      null;
    const fy = financialYear(now);
    const partnerIds = [...new Set(payments.filter((p) => p.type === 'referral_payout').map((p) => p.referralId || p.subjectId))];
    const paidThisYear = partnerIds.length
      ? await this.prisma.payment.groupBy({
          by: ['referralId'],
          where: { type: 'referral_payout', status: { in: RECEIVED_STATUSES }, referralId: { in: partnerIds }, paidAt: { gte: fy.from, lte: fy.to } },
          _sum: { amount: true },
        })
      : [];
    const paidBy = new Map(paidThisYear.map((g) => [g.referralId, g._sum.amount ?? 0]));
    // Partner test (21 Dec 2026): a referral payout held as a possible self-referral (open flag, or one
    // closed as fraud) shows as flagged with the reason, on the payout itself.
    const referralPayoutIds = payments.filter((p) => p.type === 'referral_payout').map((p) => p.id);
    const selfFlags = referralPayoutIds.length
      ? await this.prisma.reviewFlag.findMany({
          where: { kind: SELF_REFERRAL_FLAG, subjectType: 'payment', subjectId: { in: referralPayoutIds } },
          orderBy: { raisedAt: 'desc' },
          select: { id: true, code: true, subjectId: true, status: true, details: true },
        })
      : [];
    const selfReferralOf = (paymentId: string) => {
      const flags = selfFlags.filter((f) => f.subjectId === paymentId);
      const holding = flags.find((f) => f.status === 'open' || (f.details as { outcome?: unknown } | null)?.outcome === 'fraud' || (f.status === 'resolved' && (f.details as { outcome?: unknown } | null)?.outcome !== 'genuine'));
      if (!holding) return null;
      const details = (holding.details ?? {}) as { reasons?: unknown; reason?: unknown };
      return {
        flagId: holding.id,
        flagCode: holding.code,
        open: holding.status === 'open',
        reasons: Array.isArray(details.reasons) ? details.reasons.filter((r): r is string => typeof r === 'string') : [],
        reason: typeof details.reason === 'string' ? details.reason : null,
      };
    };
    const rows = payments.map((p) => {
      const owner = receiver(p);
      const account = accountFor(owner, p);
      const isBusinessRefund = p.type === 'refund' && owner.ownerType === 'business';
      // P2-05: a refund Finance asked the CEO to cancel waits for the CEO, whatever its status.
      const ceoReason =
        p.ceoApprovalReason === 'cancel_requested'
          ? 'cancel_requested'
          : p.type === 'refund' && p.status === 'pending'
          ? (p.ceoApprovalReason ??
            (isBusinessRefund ? businessRefundNeedsCeo({ actorRole: 'finance', amountPaise: p.amount, limitPaise: policy.financeBusinessRefundLimitPaise, outsideRules: p.outsideRules }) : p.outsideRules ? 'goodwill' : null))
          : null;
      const stateOfAccount = payoutState({ status: p.status, withCeo: Boolean(ceoReason), account: account ? { status: account.status, activeFrom: account.activeFrom } : null, now });
      const selfReferral = p.type === 'referral_payout' ? selfReferralOf(p.id) : null;
      const state = selfReferral && ['ready', 'waiting_48h', 'no_details'].includes(stateOfAccount.state) ? { state: 'flagged' as const, payableAt: null } : stateOfAccount;
      const tds = p.type === 'referral_payout' ? tdsWarning(paidBy.get(p.referralId || p.subjectId) ?? 0, p.amount, policy.referralTdsYearlyLimitPaise) : null;
      const to =
        p.type === 'referral_payout'
          ? { kind: 'referral', code: p.referral?.code ?? null, name: p.referral?.name ?? null }
          : owner.ownerType === 'job_seeker'
            ? { kind: 'job_seeker', code: p.jobSeeker?.code ?? null, name: p.jobSeeker?.name ?? null }
            : { kind: 'business', code: (p.business ?? p.placement?.business)?.code ?? null, name: (p.business ?? p.placement?.business)?.name ?? null };
      return {
        id: p.id,
        code: p.code,
        type: p.type,
        to,
        owner,
        placement: p.placement ? { id: p.placement.id, code: p.placement.code, workerName: p.placement.jobSeeker?.name ?? null } : null,
        amountPaise: p.amount,
        status: p.status,
        state: state.state,
        payableAt: state.payableAt?.toISOString() ?? null,
        ceoReason,
        account: account ? { method: account.method, masked: account.maskedValue, status: account.status, verifiedName: account.verifiedName, nameMatches: account.nameMatches } : null,
        // Why a refund is owed, as FN-Refunds says it (a ₹499 refund before the ID check or a first hire
        // nobody was selected for must not read as the 30-day guarantee or a replacement search).
        why: p.type === 'refund' || p.type === 'duplicate_refund' ? refundWhy(p, owner.ownerType === 'business', policy) : null,
        /** A possible self-referral holding this payout (partner terms 3.4); resolve the flag first. */
        selfReferral,
        failureReason: p.payoutFailureReason,
        failedAt: p.payoutFailedAt?.toISOString() ?? null,
        tds,
        createdAt: p.createdAt.toISOString(),
      };
    });
    const filtered = rows.filter((r) => {
      if (!filters.status) return true;
      if (filters.status === 'tds') return Boolean(r.tds);
      if (filters.status === 'waiting') return ['waiting_48h', 'no_details', 'flagged', 'with_ceo', 'processing'].includes(r.state);
      return r.state === filters.status;
    });
    const due = rows.filter((r) => r.state !== 'failed' && r.state !== 'with_ceo');
    const ready = rows.filter((r) => r.state === 'ready');
    return {
      rows: filtered,
      summary: {
        referralDuePaise: sumPaise(due.filter((r) => r.type === 'referral_payout').map((r) => r.amountPaise)),
        referralDueCount: due.filter((r) => r.type === 'referral_payout').length,
        refundsDuePaise: sumPaise(due.filter((r) => r.type === 'refund' || r.type === 'duplicate_refund').map((r) => r.amountPaise)),
        refundsDueCount: due.filter((r) => r.type === 'refund' || r.type === 'duplicate_refund').length,
        failedCount: rows.filter((r) => r.state === 'failed').length,
        tdsCount: rows.filter((r) => r.tds).length,
        readyCount: ready.length,
        readyPaise: sumPaise(ready.map((r) => r.amountPaise)),
        tdsLimitPaise: policy.referralTdsYearlyLimitPaise,
        businessRefundLimitPaise: policy.financeBusinessRefundLimitPaise,
        financialYear: fy.label,
      },
    };
  }

  private async load(id: string): Promise<Payment> {
    const p = await this.prisma.payment.findUnique({ where: { id } });
    if (!p || !PAYOUT_LIST_TYPES.includes(p.type)) throw new NotFoundException(`Payout '${id}' not found`);
    return p;
  }

  /**
   * "Pay and record": approve if it is still owed (the approval checks run
   * there), then record the UTR. A pending payout that the approval refuses is
   * left exactly as it was.
   */
  async pay(id: string, input: PayInput, actorId: string, now = new Date()) {
    const typed = typeof input.utr === 'string' ? input.utr.trim() : '';
    const name = typeof input.receiverNameShown === 'string' ? input.receiverNameShown.trim() : '';
    if (!typed) throw new BadRequestException('Type the UTR from the bank or UPI app');
    if (!name) throw new BadRequestException('Type the receiver name the UPI app showed');
    // 5 Dec 2026: checked before anything changes, so a payout refused here is never left approved half-way.
    const utr = assertUtrShape(typed);
    const paidAt = parsePaidOn(input.paidOn, now);
    // Codex on #276 (P2): a closed month refuses before the payout is approved, never after.
    if (this.locks) await this.locks.assertOpenOn(paidAt, 'its payouts');
    await assertBankDayOpen(this.prisma, paidAt, 'a payout');
    const payment = await this.load(id);
    if (payment.ceoApprovalReason === 'cancel_requested') throw new BadRequestException('You asked the CEO to cancel this refund: it waits for the CEO’s decision');
    if (payment.status === 'failed') throw new BadRequestException('This payout failed at the bank. Retry it first, after checking the details.');
    // Check the receiver's details first, so a payout that cannot go today is left
    // exactly as it was (not approved half-way).
    const owner = receiver(payment as PayoutPayment);
    const account =
      (payment.payoutAccountId ? await this.prisma.payoutAccount.findUnique({ where: { id: payment.payoutAccountId } }) : null) ??
      (await this.prisma.payoutAccount.findFirst({ where: { ownerType: owner.ownerType, ownerId: owner.ownerId, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' } }));
    const state = payoutState({ status: payment.status, withCeo: false, account: account ? { status: account.status, activeFrom: account.activeFrom } : null, now });
    if (state.state === 'waiting_48h') {
      throw new BadRequestException(`The payout details changed recently: this can be paid after the 48-hour wait, from ${istWhen(state.payableAt!)}`);
    }
    if (state.state === 'no_details') throw new BadRequestException('The receiver has no payout details yet. Send the details link first.');
    if (state.state === 'flagged') throw new BadRequestException('The payout details are flagged. Sort out the flag first.');
    if (payment.status === 'pending') {
      await this.payments.approvePayment(payment.id, actorId, now);
    } else if (payment.status !== 'approved') {
      throw new BadRequestException(`This payout is ${payment.status}, so it cannot be paid`);
    }
    return this.payments.recordPayout(payment.id, actorId, { bankUtr: utr, receiverNameShown: name, paidAt }, now);
  }

  /** "Pay all ready": each payout has its own UTR; one failure never stops the rest. */
  async payAll(items: unknown, actorId: string, now = new Date()) {
    if (!Array.isArray(items) || items.length === 0) throw new BadRequestException('Send the payouts to pay, each with its UTR');
    if (items.length > 200) throw new BadRequestException('Pay at most 200 payouts at once');
    const results: { id: string; ok: boolean; code?: string; message?: string }[] = [];
    for (const raw of items) {
      const item = (raw ?? {}) as { id?: unknown; utr?: unknown; receiverNameShown?: unknown; paidOn?: unknown };
      const id = typeof item.id === 'string' ? item.id : '';
      try {
        const paid = await this.pay(id, item, actorId, now);
        results.push({ id, ok: true, code: paid.code });
      } catch (e) {
        const message = e instanceof HttpException ? this.messageOf(e) : 'Could not record this payout';
        results.push({ id, ok: false, message });
      }
    }
    return { paid: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  private messageOf(e: HttpException): string {
    const body = e.getResponse();
    if (typeof body === 'string') return body;
    const m = (body as { message?: unknown }).message;
    return Array.isArray(m) ? m.join('; ') : typeof m === 'string' ? m : e.message;
  }

  /** The bank refused a payout Finance sent (account closed, name mismatch…). */
  async markFailed(id: string, reason: unknown, actorId: string, now = new Date()) {
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (!why) throw new BadRequestException('Write what the bank said');
    const payment = await this.load(id);
    if (!['approved', 'processing'].includes(payment.status)) {
      throw new BadRequestException(`Only a payout being paid can fail at the bank (this one is ${payment.status})`);
    }
    await this.assertMoneyRole(actorId);
    const claimed = await this.prisma.payment.updateMany({
      where: { id: payment.id, status: payment.status },
      data: { status: 'failed', payoutFailureReason: why, payoutFailedAt: now },
    });
    if (claimed.count !== 1) throw new BadRequestException(`Payout ${payment.code} changed meanwhile; reload`);
    await recordStatusChange(this.prisma, { subjectType: 'payment', subjectId: payment.id, fromStatus: payment.status, toStatus: 'failed', changedByStaffId: actorId, reason: 'payout_failed_at_bank', changedAt: now });
    await this.audit.log({
      actorId,
      action: 'payout.failed_at_bank',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status },
      after: { status: 'failed', amount: payment.amount },
      changedFields: ['status', 'payoutFailureReason', 'payoutFailedAt'],
      reason: why,
    });
    // Partner test (21 Dec 2026): the partner is told in the app (inbox + push) and Earnings keeps the
    // amount as "Payment failed". Once per failure (dedupe key carries payoutFailedAt); never throws.
    if (payment.type === 'referral_payout') await this.customerNotifications?.payoutFailed(payment.id);
    return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  }

  /**
   * Retry a failed payout: it goes back to approved, ready to pay again. The
   * payout details (and any 48-hour wait after they change) are checked again
   * when it is paid.
   */
  async retry(id: string, actorId: string, now = new Date()) {
    const payment = await this.load(id);
    if (payment.status !== 'failed') throw new BadRequestException(`Only a failed payout can be retried (this one is ${payment.status})`);
    if (payment.bankUtr) throw new BadRequestException('This payout already has a UTR recorded; check the bank before paying again');
    await this.assertMoneyRole(actorId);
    const claimed = await this.prisma.payment.updateMany({ where: { id: payment.id, status: 'failed' }, data: { status: 'approved' } });
    if (claimed.count !== 1) throw new BadRequestException(`Payout ${payment.code} changed meanwhile; reload`);
    await recordStatusChange(this.prisma, { subjectType: 'payment', subjectId: payment.id, fromStatus: 'failed', toStatus: 'approved', changedByStaffId: actorId, reason: 'payout_retry', changedAt: now });
    await this.audit.log({
      actorId,
      action: 'payout.retry',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: 'failed', payoutFailureReason: payment.payoutFailureReason },
      after: { status: 'approved', amount: payment.amount },
      changedFields: ['status'],
      reason: 'Failed payout put back to pay again',
    });
    return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  }

  private async assertMoneyRole(actorId: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { role: true } });
    if (!staff || !['ceo', 'finance'].includes(staff.role)) throw new ForbiddenException('Only Finance or the CEO pays money out');
  }
}
