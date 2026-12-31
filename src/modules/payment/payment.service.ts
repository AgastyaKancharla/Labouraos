import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { cardPaymentsEnabled, CardPaymentsOffException } from './card-payments';
import { queryText } from '../../common/http/plain-query';
import { claimRefundPause } from '../placement/claim-clock';
import { isFeePaymentType } from './fee-payment-types';
import { Payment, PayoutAccount, Prisma, TdsReceivable } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { creditHasDateOnly } from '../finance/money-dates';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { PricingService } from '../pricing/pricing.service';
import { PaymentFilterDto } from './dto/payment-filter.dto';
import { RecordPayoutDto } from './dto/record-payout.dto';
import { matchReceiverName } from '../payout-account/name-matcher';
import { evaluateJobSeekerRefundEligibility } from '../job-seeker/job-seeker-refund-eligibility';
import { loadJobSeekerRefundGuards } from '../job-seeker/job-seeker-refund-guards';
import { evaluatePlacementRefundEligibility } from '../placement/placement-refund-eligibility';
import { decisionTime } from '../../common/time/decision-time';
import {
  businessRefundNeedsCeo,
  ceoApprovalMessage,
  CeoApprovalReason,
} from '../../common/money/approval-limits';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { decryptPayoutValue } from '../payout-account/payout-account-key';
import {
  PAYMENT_PROVIDER,
  PaymentProvider,
  WebhookVerificationResult,
} from './payment-provider.interface';
import {
  BANK_FEED_PROVIDER,
  BankFeedProvider,
} from './bank-feed-provider.interface';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { closeOtherActivationRequests, CLOSED_OTHER_PAID_REASON } from './close-other-requests';
import { assertIdReadyForPayment, PAYMENT_STOPPED_MESSAGE, stopActivationIfIdGateFails } from '../job-seeker/id-payment-gate';
import { assertNoOpenBanReview, openBanReview } from '../conduct/permanent-ban.check';
import { announceUpgradeCancelled, cancelUpgradeInTx, UPGRADE_TO_CANCEL_SELECT, UpgradeToCancel } from '../placement/cancel-upgrade';
import { templateApproved } from '../message/template-approval';
import { MessagingService } from '../message/messaging.service';
import { publicPageLink } from '../../common/public-pages';
import { receiptLink } from './receipt-link';
import { BALANCE_PAYMENT_TYPE, paidInTotalFor } from '../../common/money/two-part-fee';
import { invoiceLink } from '../placement/invoice-link';
import { placementInvoiceAmounts } from '../placement/placement-invoice';
import { mockPaymentToolsAllowed, paymentProviderMode } from './payment-mode';
import { MonthLockService } from '../month-lock/month-lock.service';
import { istDay, istDayBounds, noteHasCode } from '../finance/finance-rules';
import { assertUtrUnused, isUniqueViolation, normaliseUtr, utrUsed } from '../../common/money/utr-registry';
import { assertBankDayOpen, parsePaidOn } from '../finance/money-dates';
import { relinkToVoidedPayment, waitingForRealLine } from '../finance/voided-credit-relink';
import { alreadyExists, isDuplicatePayout, lockSubject } from '../../common/money/one-per-subject';
import { isRuleBasedRefund, recordRefundRejection, refundLockKey } from '../refund/refund-rejection';
import { markJobSeekerRefunded } from '../job-seeker/job-seeker-refunded';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { loadStandingWithdrawals } from '../consent/consent-withdrawal-state';
import { PAID_WAITING_ID_REASON, statusAfterPayment } from '../job-seeker/guarantee-start';
import { randomBytes, randomUUID } from 'node:crypto';
import { payPageTokenFor, payPageTokenHash } from './pay-page-token';
import { allowedSeekerKinds, firstHireDuePaise, linkAmounts, nextVacancyDuePaise } from '../finance/credit-suggest';
import { FIRST_HIRE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { UPI_UTR_12 } from '../payment-proof/payment-proof.rules';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { JobSeekerFlowEvents } from '../job-seeker/job-seeker-flow-events';

/** What the bank feed webhook reports back for one credit. */
export interface BankFeedWebhookResult {
  received: boolean;
  status?: string;
  reason?: string;
  alreadyProcessed?: boolean;
  paymentId?: string;
  refundPaymentId?: string;
  bankCreditId?: string;
}

/** A module-level logger: specs that build the service by hand have no `this.logger`. */
const proofLogger = new Logger('PaymentProofLink');

/** What a job seeker pays (the first part, the balance, a later start) and what a business pays: the requests a UTR may link. */
export const UTR_LINK_SEEKER_TYPES = ['activation', 'reactivation', 'activation_balance'];
export const UTR_LINK_BUSINESS_TYPES = ['placement_fee', 'replacement_upgrade', 'bypass_charge', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'];

/** The person a payment is for: a job seeker, or a business (its own, or through its placement). */
function personOfPayment(p: { jobSeekerId: string | null; businessId: string | null; placement?: { businessId: string } | null }): { type: 'job_seeker' | 'business'; id: string } | null {
  if (p.jobSeekerId) return { type: 'job_seeker', id: p.jobSeekerId };
  const businessId = p.businessId ?? p.placement?.businessId ?? null;
  return businessId ? { type: 'business', id: businessId } : null;
}

/** JS-00012 / BZ-00003 for the flag's text: so Finance sees whose number it is without opening anything. */
async function personCodes(prisma: PrismaService, people: { type: 'job_seeker' | 'business'; id: string }[]): Promise<string[]> {
  const rows = await Promise.all(
    people.map((p) =>
      p.type === 'job_seeker'
        ? prisma.jobSeeker.findUnique({ where: { id: p.id }, select: { code: true } })
        : prisma.business.findUnique({ where: { id: p.id }, select: { code: true } }),
    ),
  );
  return rows.filter((r): r is { code: string } => Boolean(r)).map((r) => r.code);
}

/** Flags Finance may close from the Finance screens (POST /payments/review-flags/:id/resolve). */
const PAYOUT_FLAG_KINDS = ['payout_shared_account', 'payout_matches_staff', 'payout_name_mismatch'];
const PAYMENT_FLAG_KINDS = ['payment_mismatch', ...PAYOUT_FLAG_KINDS];
/**
 * A credit typed in from the statement: at most ₹1 crore, never in the future,
 * and not before 2000 (a mistyped year). A credit dated in a closed month is
 * booked in the open month with a note, so old dates are otherwise allowed.
 */
const MAX_MANUAL_CREDIT_PAISE = 1_00_00_000_00;
const MANUAL_CREDIT_EARLIEST = new Date('2000-01-01T00:00:00+05:30');

/**
 * When a credit typed in from the statement landed. A date and time is taken as
 * it is and refused if later than now. A date alone (the statement shows no time)
 * is an Indian calendar day: any day up to today in India is accepted, at any
 * hour (4 Dec typed at 00:10 IST is 4 Dec, never "in the future" and never 3 Dec).
 *
 * 4 Dec 2026 (live test): it was stamped 12:00 noon, and that made-up time became the
 * payment's confirmed time and its status events — a ₹2,201 added at 23:58 showed
 * "12:00 … guarantee added" above "23:55 Selected". Now a date alone is booked on that
 * day without inventing a time before anything else that happened on it: today → the
 * moment it is typed in; an earlier day → the very end of that day, 23:59:59.999 IST
 * (the books keep the statement's date either way). The status events and the time the
 * payment counts as confirmed use the moment the credit was added (manualCreditEventAt).
 */
export function manualCreditReceivedAt(value: Date | string, now: Date): Date {
  const text = typeof value === 'string' ? value.trim() : null;
  if (text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
    let bounds: { from: Date; to: Date };
    try {
      bounds = istDayBounds(text);
    } catch {
      throw new BadRequestException('receivedAt must be a valid date');
    }
    if (istDay(bounds.from) !== text) throw new BadRequestException('receivedAt must be a valid date');
    if (text > istDay(now)) throw new BadRequestException('receivedAt cannot be in the future');
    return text === istDay(now) ? now : bounds.to;
  }
  const receivedAt = new Date(value);
  if (isNaN(receivedAt.getTime())) {
    throw new BadRequestException('receivedAt must be a valid date');
  }
  if (receivedAt.getTime() > now.getTime()) {
    throw new BadRequestException('receivedAt cannot be in the future');
  }
  return receivedAt;
}

/** Whether a credit typed in from the statement came with a date only (no time). */
export function manualCreditDateOnly(value: Date | string): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

/**
 * 4 Dec 2026 (live test): when the money counts as confirmed for status events (the placement's
 * timeline, the job seeker's clock, "guarantee added"). A statement credit typed with a date only
 * (creditHasDateOnly: BankCredit.receivedDateOnly, or the made-up noon / end-of-day stamp of older
 * credits) carries an invented time: its events use the moment the credit was added instead. Every
 * other credit (the bank's feed, a typed time) uses its own time. The books keep the credit's date
 * (bookedAt).
 */
export function manualCreditEventAt(credit: { source: string; receivedAt: Date; receivedDateOnly?: boolean | null; createdAt?: Date | null }): Date {
  return creditHasDateOnly(credit) && credit.createdAt && credit.createdAt.getTime() > credit.receivedAt.getTime()
    ? credit.createdAt
    : credit.receivedAt;
}

/**
 * A payout flag closed as fraud: outcome 'fraud' recorded on it, or (closed
 * before outcomes existed, or by the CEO from Flags as "Real problem — dealt
 * with") status 'resolved' without an outcome. Treated as fraud to be safe.
 */
function isFraudFinding(flag: { status: string; details: unknown }): boolean {
  const outcome = flag.details && typeof flag.details === 'object' ? (flag.details as Record<string, unknown>).outcome : undefined;
  if (outcome === 'fraud') return true;
  return flag.status === 'resolved' && outcome !== 'genuine';
}

import { PaymentSucceededHooks } from './payment-succeeded-hooks';
import { joiningDatePassed, joiningDateText } from '../placement/joining-text';
import { openJoiningDateAgreeTask } from '../placement/joining-date-task';

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly publicLinks: PublicLinkStoreService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly idService: IdService,
    @Inject(PAYMENT_PROVIDER)
    private readonly provider: PaymentProvider,
    @Inject(BANK_FEED_PROVIDER)
    private readonly bankFeedProvider: BankFeedProvider,
    private readonly pricingService: PricingService,
    private readonly messagingService: MessagingService,
    private readonly reviewFlagService: ReviewFlagService,
    @Optional() publicLinkStore?: PublicLinkStoreService,
    @Optional() private readonly monthLocks?: MonthLockService,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
    /** 1 Dec: after-payment work owned by other modules (the first-hire ₹499 and its guarantee upgrade). */
    @Optional() private readonly succeededHooks?: PaymentSucceededHooks,
    /** Owner, 21 Dec 2026: consent-only people (no ID check) become active at payment. */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
  ) {
    this.publicLinks = publicLinkStore ?? new PublicLinkStoreService(prisma);
  }

  /** Where money dated `date` is booked (Phase 22 Part B): its own month, or the open month when that one is closed. */
  private async bookingFor(date: Date, now = new Date()): Promise<{ at: Date; note: string | null }> {
    return this.monthLocks ? this.monthLocks.bookingFor(date, now) : { at: date, note: null };
  }

  private async getReferralPayoutPaise(): Promise<number> {
    const policy = await this.pricingService.current();
    return policy.referralPayoutPaise;
  }

  getProvider(): PaymentProvider {
    return this.provider;
  }

  async createCharge(
    amountPaise: number,
    subjectType: string,
    subjectId: string,
  ): Promise<{ paymentLink: string; gatewayReference: string }> {
    return this.provider.createCharge(amountPaise, subjectType, subjectId);
  }

  async payByCard(token: string) {
    // UPI first; a card only while a card gateway is set up (CARD_PAYMENTS_ENABLED, card-payments.ts).
    if (!cardPaymentsEnabled()) throw new CardPaymentsOffException();
    const payment = await this.prisma.payment.findUnique({
      where: { upiReference: token },
    });
    if (!payment) {
      throw new NotFoundException(`Payment with reference '${token}' not found`);
    }
    if (payment.status !== 'pending') {
      throw new BadRequestException(`Payment is already '${payment.status}'`);
    }
    // Owner rule (under 18 stops before payment): the card start asks the ID gate again; a ₹499 it no
    // longer allows is closed so it can't be paid later.
    const minimumAge = (await this.pricingService.current()).adultMinimumAge;
    if ((await stopActivationIfIdGateFails(this.prisma, payment, minimumAge, new Date())).stopped) {
      throw new ConflictException(PAYMENT_STOPPED_MESSAGE);
    }
    // Rev 181 (H2, Fable final check M-A): a ₹499 waits while a possible ban match is reviewed.
    if (payment.type === 'activation' && payment.jobSeekerId) await assertNoOpenBanReview(this.prisma, 'job_seeker', payment.jobSeekerId);

    if (payment.method === 'gateway_card' && payment.gatewayReference) {
      return {
        paymentId: payment.id,
        gatewayReference: payment.gatewayReference,
        paymentLink: `https://pay.laboura.local/pay/${payment.gatewayReference}`,
      };
    }

    const charge = await this.createCharge(
      payment.expectedAmountPaise ?? payment.amount,
      payment.subjectType,
      payment.subjectId,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          method: 'gateway_card',
          gatewayReference: charge.gatewayReference,
        },
      });
      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: payment.id,
        fromStatus: payment.status,
        toStatus: payment.status,
        reason: 'switched_to_gateway_card',
      });
    });

    return {
      paymentId: payment.id,
      gatewayReference: charge.gatewayReference,
      paymentLink: charge.paymentLink,
    };
  }

  async verifyWebhook(
    payload: unknown,
    signature?: string,
    rawBody?: Buffer | string,
  ): Promise<WebhookVerificationResult> {
    return this.provider.verifyWebhook(payload, signature, rawBody);
  }

  async handleWebhook(
    payload: unknown,
    signature?: string,
    rawBody?: Buffer | string,
  ) {
    const verification = await this.verifyWebhook(payload, signature, rawBody);
    if (!verification.isValid) {
      throw new UnauthorizedException(
        `Invalid or missing webhook signature${verification.reason ? ` (${verification.reason})` : ''}`,
      );
    }

    const { gatewayReference, status } = verification;

    const payment = await this.prisma.payment.findUnique({
      where: { gatewayReference },
    });

    if (!payment) {
      this.logger.warn(`Webhook received for unknown gatewayReference: ${gatewayReference}`);
      return { received: false, error: 'Payment not found' };
    }

    // Idempotency: if already processed or succeeded, no-op
    if (payment.status === 'succeeded') {
      this.logger.log(`Payment ${payment.id} (${gatewayReference}) was already processed. Ignoring duplicate webhook.`);
      return { received: true, alreadyProcessed: true, paymentId: payment.id };
    }

    if (payment.status === 'failed') {
      this.logger.warn(`Payment ${payment.id} already failed. Cannot succeed.`);
      // The request was closed (cancelled replacement, ban, ID gate) but the gateway took the money:
      // Finance refunds it — never swallowed.
      if (status === 'succeeded') await this.flagPaidAfterClosed(payment.id, { confirmedBy: 'gateway', gatewayReference });
      return { received: true, alreadyFailed: true, paymentId: payment.id };
    }

    if (status === 'failed') {
      const updatedPayment = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'failed' },
        });
        await recordStatusChange(tx, {
          subjectType: 'payment',
          subjectId: payment.id,
          fromStatus: payment.status,
          toStatus: 'failed',
          changedByStaffId: null,
          reason: 'collection_webhook_failed',
        });
        return updated;
      });
      return { received: true, status: 'failed', paymentId: updatedPayment.id };
    }

    // M6: a signed "paid" webhook confirms the payment only for the amount
    // owed. A different amount (e.g. ₹1 on a ₹14,750 fee) is refused and
    // flagged for Finance. A live gateway that reports no amount is refused
    // too; the mock gateway may leave it out.
    const owedPaise = payment.expectedAmountPaise ?? payment.amount;
    const reportedPaise = verification.amountPaise;
    const amountMissing = reportedPaise === undefined || reportedPaise === null;
    if ((amountMissing && paymentProviderMode() !== 'mock') || (!amountMissing && reportedPaise !== owedPaise)) {
      this.logger.warn(
        `Card webhook for payment ${payment.id} refused: gateway reported ${amountMissing ? 'no amount' : `${reportedPaise} paise`}, owed ${owedPaise} paise`,
      );
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: payment.id,
        details: {
          reason: amountMissing ? 'gateway_amount_missing' : 'gateway_amount_mismatch',
          reportedAmountPaise: amountMissing ? null : reportedPaise,
          expectedAmountPaise: owedPaise,
          gatewayReference,
        },
      });
      return { received: true, confirmed: false, amountMismatch: true, paymentId: payment.id };
    }

    return this.onPaymentSucceeded(payment.id, {
      confirmedAt: new Date(),
      confirmedBy: 'gateway',
      expectedAmountPaise: owedPaise,
    });
  }

  /**
   * A ₹499 that arrived although the ID gate no longer allows it (an under-18 stop raised after the link
   * was opened, or no verified ID): never reversed automatically — Finance and the CEO get a flag.
   */
  private async flagPaidPastIdGate(paymentId: string, seeker: { id: string; code: string; dateOfBirth: Date | null }) {
    try {
      const minimumAge = (await this.pricingService.current()).adultMinimumAge;
      await assertIdReadyForPayment(this.prisma, seeker, minimumAge, new Date());
    } catch (error) {
      // The money is already booked: a check that can't run is logged, never an error for the bank or gateway.
      if (!(error instanceof BadRequestException)) {
        this.logger.warn(`ID gate after payment ${paymentId} could not run: ${(error as Error).message}`);
        return;
      }
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: paymentId,
        details: { reason: 'paid_past_id_gate', jobSeekerCode: seeker.code, idGate: error.message, reversed: false },
      });
    }
  }

  /**
   * C1: money arrived for a request that was already closed (a cancelled replacement's salary
   * difference, a ₹499 closed by a permanent ban or the ID gate) or for a placement no longer waiting
   * for it. It is never swallowed: Finance and the CEO get a payment_mismatch flag to refund it.
   */
  private async flagPaidAfterClosed(paymentId: string, extra: Record<string, unknown> = {}) {
    // One open flag per payment: a webhook retried by the gateway does not raise a second one.
    if (this.prisma.reviewFlag?.findFirst) {
      const already = await this.prisma.reviewFlag.findFirst({ where: { kind: 'payment_mismatch', subjectType: 'payment', subjectId: paymentId, status: 'open' }, select: { id: true } });
      if (already) return;
    }
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: { code: true, type: true, amount: true, placement: { select: { code: true } }, jobSeeker: { select: { code: true, status: true } } },
    });
    const banned = payment?.jobSeeker?.status === 'banned';
    // Closed by an earlier "failed" from the gateway itself (not by Laboura closing the request): its own reason.
    const closedBy = this.prisma.statusHistory?.findFirst
      ? await this.prisma.statusHistory.findFirst({ where: { subjectType: 'payment', subjectId: paymentId, toStatus: 'failed' }, orderBy: { changedAt: 'desc' }, select: { reason: true } })
      : null;
    const gatewayFailed = closedBy?.reason === 'collection_webhook_failed';
    await this.reviewFlagService.raise({
      kind: 'payment_mismatch',
      subjectType: 'payment',
      subjectId: paymentId,
      details: {
        reason: banned ? 'paid_while_permanently_banned' : gatewayFailed ? 'paid_after_gateway_failed' : 'paid_after_request_closed',
        paymentCode: payment?.code ?? null,
        paymentType: payment?.type ?? null,
        amountPaise: payment?.amount ?? null,
        placementCode: payment?.placement?.code ?? null,
        jobSeekerCode: payment?.jobSeeker?.code ?? null,
        ...(banned ? { reactivated: false } : {}),
        ...extra,
      },
    });
  }

  async onPaymentSucceeded(
    paymentId: string,
    confirmation: {
      confirmedAt: Date; confirmedBy: string; confirmedByStaffId?: string; bankUtr?: string; bookedAt?: Date; bookingNote?: string | null; bankCreditId?: string;
      /**
       * Security M1-R1: the amount owed that the caller checked the money against. Read again
       * under the locks; if the request's amount changed since (a CEO salary correction), the
       * payment is not confirmed and Finance gets a payment_mismatch flag.
       */
      expectedAmountPaise?: number;
    },
  ) {
    const { confirmedAt, confirmedBy, confirmedByStaffId, bankUtr } = confirmation;
    // The money is booked on bookedAt (the open month, when the bank's month is
    // closed); the job seeker's clock still starts when the money really arrived.
    const bookedAt = confirmation.bookedAt ?? confirmedAt;
    // Read before the locks: inside the transaction it would need a second connection.
    const payer = this.registrationSteps ? await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { jobSeekerId: true } }) : null;
    const idNeeded = this.registrationSteps && payer?.jobSeekerId ? await this.registrationSteps.requiredForSeeker(payer.jobSeekerId) : true;
    const transition = await this.prisma.$transaction(async (tx) => {
      // Lock order (C1): the placement (or the job seeker for a ₹499) first, then the payment — the same
      // order as cancelling an unpaid replacement (PlacementService.cancelUpgrade) and a permanent ban
      // (ConductService), so a payment and a close at the same moment never deadlock or both win.
      if (tx.$queryRaw) {
        await tx.$queryRaw(Prisma.sql`SELECT pl."id" FROM "Placement" pl JOIN "Payment" pay ON pay."placementId" = pl."id" WHERE pay."id" = ${paymentId} FOR UPDATE OF pl`);
        await tx.$queryRaw(Prisma.sql`SELECT js."id" FROM "JobSeeker" js JOIN "Payment" pay ON pay."jobSeekerId" = js."id" WHERE pay."id" = ${paymentId} AND pay."type" = 'activation' FOR UPDATE OF js`);
      }
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { jobSeeker: true },
      });
      if (!payment) throw new NotFoundException(`Payment '${paymentId}' not found`);
      if (payment.status === 'succeeded') return { alreadyProcessed: true as const, payment };
      if (payment.status === 'failed') return { alreadyFailed: true as const, payment };
      const owedNow = payment.expectedAmountPaise ?? payment.amount;
      if (confirmation.expectedAmountPaise !== undefined && owedNow !== confirmation.expectedAmountPaise) {
        return { amountChanged: true as const, payment, owedNow };
      }

      const claimed = await tx.payment.updateMany({
        where: { id: paymentId, status: payment.status },
        data: {
          status: 'succeeded',
          confirmedAt: bookedAt,
          confirmedBy,
          confirmedByStaffId: confirmedByStaffId ?? null,
          bankUtr: bankUtr ?? payment.bankUtr,
          ...(confirmation.bookingNote ? { bookingNote: confirmation.bookingNote } : {}),
        },
      });
      if (claimed.count !== 1) {
        const now = await tx.payment.findUnique({ where: { id: paymentId }, select: { status: true } });
        return now?.status === 'failed' ? { alreadyFailed: true as const, payment } : { alreadyProcessed: true as const, payment };
      }
      await recordStatusChange(tx, {
        subjectType: 'payment', subjectId: paymentId, fromStatus: payment.status, toStatus: 'succeeded',
        changedByStaffId: confirmedByStaffId ?? null, reason: `payment_confirmed_${confirmedBy}`, changedAt: confirmedAt,
      });
      // Owner, 28 Dec 2026: his Rs 99 and Rs 499 requests can both be open; the one he paid closes the other.
      const closedRequestIds = payment.type === 'activation' && payment.jobSeekerId
        ? await closeOtherActivationRequests(tx, { id: paymentId, jobSeekerId: payment.jobSeekerId }, confirmedAt, confirmedByStaffId ?? null)
        : [];

      let updatedSeeker: Awaited<ReturnType<typeof tx.jobSeeker.update>> | null = null;
      // D11 (rev 176): money for a ₹499 that arrives after a permanent ban never reactivates him; the
      // payment is recorded and flagged for a refund by a person.
      const bannedActivation = payment.type === 'activation' && payment.jobSeeker?.status === 'banned';
      // Rev 181 (H2, Fable final check M-A): while a possible match with a banned person is reviewed,
      // the money is recorded but does not activate him; Finance and the CEO get a flag.
      const reviewActivation = payment.type === 'activation' && payment.jobSeekerId && !bannedActivation
        ? await openBanReview(tx, 'job_seeker', payment.jobSeekerId)
        : null;
      if (payment.type === 'activation' && payment.jobSeekerId && !bannedActivation && !reviewActivation) {
        // Rev 211 (25 Nov): Consent → Selfie → Payment → ID check. With his ID already passed (a field
        // agent scanned it in person, or he comes back after a refund) he is active and the 30 days
        // start now; otherwise he is "paid, waiting for ID": no matching, no hits, no clock.
        // Owner, 21 Dec 2026: on a call-centre link with the selfie and ID check off there is no ID to wait for:
        // he is active and the 30 days start from the day he paid (unless a standing under-18 stop says otherwise).
        const idRequired = idNeeded;
        const afterPayment = await statusAfterPayment(tx, payment.jobSeekerId, confirmedAt, { idRequired });
        // A consent-only person who was selected before he paid is 'placed': paying later must not turn him back to 'active'.
        const keepPlaced = !idRequired && payment.jobSeeker?.status === 'placed';
        updatedSeeker = await tx.jobSeeker.update({
          where: { id: payment.jobSeekerId },
          data: {
            status: keepPlaced ? 'placed' : afterPayment.status, paymentReceivedAt: confirmedAt, guaranteeStartsAt: afterPayment.guaranteeStartsAt,
            hitCount: payment.reactivation ? 0 : (payment.jobSeeker?.hitCount ?? 0),
          },
        });
        if (payment.reactivation) {
          // Paying ₹499 again starts a fresh guarantee: earlier hits stop counting.
          await tx.jobSeekerHit.updateMany({
            where: { jobSeekerId: payment.jobSeekerId, supersededAt: null },
            data: { supersededAt: confirmedAt },
          });
        }
        await recordStatusChange(tx, {
          subjectType: 'job_seeker', subjectId: payment.jobSeekerId,
          fromStatus: payment.jobSeeker?.status ?? null, toStatus: updatedSeeker.status,
          changedByStaffId: confirmedByStaffId ?? null,
          reason: updatedSeeker.status === PAID_WAITING_ID
            ? PAID_WAITING_ID_REASON
            : payment.reactivation ? 'reactivated_via_payment' : 'activated_via_payment',
          changedAt: confirmedAt,
        });
      }

      let placementTransition: {
        placement: Prisma.PlacementGetPayload<{ include: { jobSeeker: true; vacancy: { select: { shiftStartTime: true } } } }>;
        /** Null for a ₹499 first hire: its ₹499 payment carries the invoice (owner, 4 Dec 2026). */
        invoiceCode: string | null;
      } | null = null;
      // The money arrived but the placement is no longer waiting for it (cancelled, or already paid).
      let placementNotWaiting: string | null = null;
      // D3 (rev 176): the salary-upgrade difference of a replacement releases it exactly like a placement fee.
      if ((payment.type === 'placement_fee' || payment.type === 'replacement_upgrade') && payment.placementId) {
        const placement = await tx.placement.findUnique({
          // The vacancy's shift start goes into the joining message (owner decision, 5 Dec 2026).
          where: { id: payment.placementId }, include: { jobSeeker: true, vacancy: { select: { shiftStartTime: true } } },
        });
        if (!placement) throw new NotFoundException('Placement for fee payment was not found');
        const paid = await tx.placement.updateMany({
          where: { id: placement.id, status: 'awaiting_payment' },
          data: { status: 'confirmed', paidAt: bookedAt },
        });
        if (paid.count === 1) {
          let invoiceCode = placement.invoiceCode;
          // The invoice's amounts are frozen now (a first hire's net of the ₹499 invoiced on its own
          // payment); a ₹499 first hire gets none here (placement-invoice.ts).
          const firstHireFee = placement.firstHirePlan || placement.firstHireCreditPaise > 0
            ? (await tx.business.findUnique({ where: { id: placement.businessId }, select: { firstHireFeePaise: true } }))?.firstHireFeePaise ?? null
            : null;
          const invoiced = placementInvoiceAmounts(placement, firstHireFee);
          if (!invoiceCode && invoiced) {
            invoiceCode = await this.idService.generateCode('invoice', tx);
            if (tx.placement.update) {
              await tx.placement.update({
                where: { id: placement.id },
                data: { invoiceCode, invoiceFeePaise: invoiced.feePaise, invoiceGstPaise: invoiced.gstPaise },
              });
            } else {
              await tx.placement.updateMany({
                where: { id: placement.id },
                data: { invoiceCode, invoiceFeePaise: invoiced.feePaise, invoiceGstPaise: invoiced.gstPaise },
              });
            }
          }
          await recordStatusChange(tx, {
            subjectType: 'placement', subjectId: placement.id, fromStatus: 'awaiting_payment', toStatus: 'confirmed',
            changedByStaffId: confirmedByStaffId ?? null, reason: 'placement_fee_payment_succeeded', changedAt: confirmedAt,
          });
          if (placement.jobSeeker.status !== 'placed') {
            await tx.jobSeeker.update({ where: { id: placement.jobSeekerId }, data: { status: 'placed' } });
            await recordStatusChange(tx, {
              subjectType: 'job_seeker', subjectId: placement.jobSeekerId,
              fromStatus: placement.jobSeeker.status, toStatus: 'placed',
              changedByStaffId: confirmedByStaffId ?? null,
              reason: 'placement_fee_payment_succeeded', changedAt: confirmedAt,
            });
          }
          placementTransition = { placement, invoiceCode };
        } else {
          placementNotWaiting = placement.code;
        }
      }
      // Owner, 22 Dec 2026 (two-part fee): the Rs 400 balance is money in only. It never touches the job seeker's status, hits
      // or the 30 days (those start on the Rs 99, an activation payment). A receipt goes to him once it is in.
      const balanceSeeker = payment.type === BALANCE_PAYMENT_TYPE && payment.jobSeekerId && payment.jobSeeker
        ? { id: payment.jobSeekerId, code: payment.jobSeeker.code, city: payment.jobSeeker.city, status: payment.jobSeeker.status }
        : null;
      return { alreadyProcessed: false as const, payment, updatedSeeker, placementTransition, bannedActivation, placementNotWaiting, reviewFlagId: reviewActivation?.id ?? null, balanceSeeker, closedRequestIds };
    });

    if ('alreadyProcessed' in transition && transition.alreadyProcessed) {
      // A repeat delivery runs the after-payment hooks again (each is idempotent), so work a
      // transient failure left undone the first time (₹499 first hire, guarantee) is recovered.
      if (transition.payment.status === 'succeeded') {
        await this.ensureJoiningDateTask(paymentId);
        await this.succeededHooks?.succeeded(transition.payment.type, paymentId, transition.payment.confirmedAt ?? confirmedAt);
      }
      return { received: true, alreadyProcessed: true, paymentId };
    }
    if ('alreadyFailed' in transition && transition.alreadyFailed) {
      // C1: money for a request already closed is flagged for a refund, never swallowed.
      await this.flagPaidAfterClosed(paymentId, { confirmedBy, bankUtr: bankUtr ?? null, bankCreditId: confirmation.bankCreditId ?? null });
      return { received: true, alreadyFailed: true, paymentId };
    }
    if ('amountChanged' in transition && transition.amountChanged) {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: paymentId,
        details: {
          reason: 'amount_changed_before_confirm',
          checkedAgainstPaise: confirmation.expectedAmountPaise ?? null,
          expectedAmountPaise: transition.owedNow,
          confirmedBy,
          bankUtr: bankUtr ?? null,
          bankCreditId: confirmation.bankCreditId ?? null,
        },
      });
      return { received: true, confirmed: false, amountMismatch: true, paymentId };
    }
    if (transition.closedRequestIds?.length && transition.payment.jobSeeker) {
      const actorId = await this.fallbackActorId();
      if (actorId) await this.auditService.log({
        actorId, action: `payment.${CLOSED_OTHER_PAID_REASON}`, entityType: 'job_seeker', entityCode: transition.payment.jobSeeker.code,
        before: null, after: { paidPaymentId: paymentId, closedPaymentIds: transition.closedRequestIds }, city: transition.payment.jobSeeker.city,
      });
    }
    if (transition.placementNotWaiting) {
      await this.flagPaidAfterClosed(paymentId, { confirmedBy, bankUtr: bankUtr ?? null, placementStatus: 'not_awaiting_payment' });
    }
    if (transition.bannedActivation && transition.payment.jobSeeker) {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: paymentId,
        details: { reason: 'paid_while_permanently_banned', jobSeekerCode: transition.payment.jobSeeker.code, reactivated: false },
      });
    }
    if (transition.reviewFlagId && transition.payment.jobSeeker) {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: paymentId,
        details: {
          reason: 'paid_while_ban_review_open',
          paymentCode: transition.payment.code,
          amountPaise: transition.payment.amount,
          jobSeekerCode: transition.payment.jobSeeker.code,
          banReviewFlagId: transition.reviewFlagId,
          activated: false,
        },
      });
    }
    if (transition.balanceSeeker) {
      const seeker = transition.balanceSeeker;
      // The Rs 99 was given back (or he was banned) before the balance arrived: Finance decides, nothing else changes.
      if (seeker.status === 'refunded' || seeker.status === 'banned') {
        await this.reviewFlagService.raise({
          kind: 'payment_mismatch', subjectType: 'payment', subjectId: paymentId,
          details: { reason: 'balance_paid_after_refund_or_ban', jobSeekerCode: seeker.code, jobSeekerStatus: seeker.status, amountPaise: transition.payment.amount },
        });
      }
      const actorId = await this.fallbackActorId();
      if (actorId) await this.auditService.log({
        actorId, action: 'job_seeker.balance_paid', entityType: 'job_seeker', entityCode: seeker.code,
        before: null, after: { paymentId, amountPaise: transition.payment.amount }, city: seeker.city,
      });
      await this.messagingService.sendPreferWhatsApp({
        template: 'payment_receipt', subjectType: 'job_seeker',
        subjectId: seeker.id, relatedType: 'payment', relatedId: paymentId,
        variables: { link: receiptLink(paymentId) },
      });
    }
    if (transition.updatedSeeker) {
      const actorId = await this.fallbackActorId();
      if (actorId) await this.auditService.log({
        actorId,
        action: transition.payment.reactivation ? 'job_seeker.reactivated' : 'job_seeker.activated',
        entityType: 'job_seeker', entityCode: transition.updatedSeeker.code,
        before: transition.payment.jobSeeker ? {
          status: transition.payment.jobSeeker.status,
          hitCount: transition.payment.jobSeeker.hitCount,
          paymentReceivedAt: transition.payment.jobSeeker.paymentReceivedAt,
          guaranteeStartsAt: transition.payment.jobSeeker.guaranteeStartsAt,
        } : null,
        after: {
          status: transition.updatedSeeker.status, hitCount: transition.updatedSeeker.hitCount,
          paymentReceivedAt: transition.updatedSeeker.paymentReceivedAt,
          guaranteeStartsAt: transition.updatedSeeker.guaranteeStartsAt,
          reactivation: transition.payment.reactivation,
        }, city: transition.updatedSeeker.city,
      });
      const paymentReceiptLink = receiptLink(paymentId);
      // Owner, 30 Dec 2026: one message with the confirmation, the ID, a trust line and the receipt, from Inyora in the open chat.
      // Outside the 24 hours (or with her off): the template, WhatsApp first, SMS as backup (rev 211).
      const seeker = transition.updatedSeeker;
      const active = seeker.status === 'active';
      const told = active && await this.flowEvents?.paidMessage({ jobSeekerId: seeker.id, amountPaise: transition.payment.amount, receiptLink: paymentReceiptLink });
      const withId = active && templateApproved('payment_active');
      if (!told) await this.messagingService.sendPreferWhatsApp({
        template: withId ? 'payment_active' : 'payment_receipt', subjectType: 'job_seeker',
        subjectId: seeker.id, relatedType: 'payment', relatedId: paymentId,
        variables: { link: paymentReceiptLink, ...(withId ? { firstName: seeker.name.trim().split(/\s+/)[0], code: seeker.code } : {}) },
      });
      // Customer app notification (Agent C): extra to the SMS/WhatsApp above; never a contact attempt.
      await this.customerNotifications?.jobSeekerPaymentConfirmed(paymentId);      await this.flagPaidPastIdGate(paymentId, transition.updatedSeeker);
      // Rev 211: "payment received, only your ID check is left" — or "your 30 days have started".
      await this.flowEvents?.paid({
        jobSeekerId: transition.updatedSeeker.id, paymentId,
        guaranteeStarted: transition.updatedSeeker.status === 'active' && Boolean(transition.updatedSeeker.guaranteeStartsAt),
        now: confirmedAt,
      });
    }
    if (transition.placementTransition) {
      const { placement, invoiceCode } = transition.placementTransition;
      const actorId = await this.fallbackActorId();
      if (actorId) await this.auditService.log({
        actorId, action: 'placement_fee_paid', entityType: 'Placement', entityCode: placement.code,
        city: placement.city,
        before: { status: 'awaiting_payment', jobSeekerStatus: placement.jobSeeker.status },
        after: { status: 'confirmed', paidAt: confirmedAt.toISOString(), jobSeekerStatus: 'placed', paymentId, invoiceCode },
      });
      if (placement.joiningDate && joiningDatePassed(placement.joiningDate, bookedAt)) {
        // Owner decision 5 Dec 2026: the fee came after the joining date. "confirmed for <past date>" is
        // never sent; the agent calls the job seeker to agree a new date (task + placement history).
        await openJoiningDateAgreeTask(this.prisma, this.idService, {
          placementId: placement.id, jobSeekerId: placement.jobSeekerId, businessId: placement.businessId,
          createdByStaffId: placement.createdByStaffId ?? null, joiningDate: placement.joiningDate, now: confirmedAt,
        });
      } else if (placement.joiningDate) {
        // Owner decision 5 Dec 2026: the payment confirms a FUTURE joining — "Tue 8 Dec 2026, 9:00 AM"
        // (weekday, date and the shift's start when known), never "joined" (joining-text.ts).
        const joiningDate = joiningDateText(placement.joiningDate, placement.vacancy?.shiftStartTime ?? null);
        const business = await this.prisma.business.findUnique({ where: { id: placement.businessId }, select: { name: true } });
        // WhatsApp first, SMS as backup (rev 211); the same variables as every joining_confirmed.
        await this.messagingService.sendPreferWhatsApp({
          template: 'joining_confirmed', subjectType: 'job_seeker',
          subjectId: placement.jobSeekerId, relatedType: 'placement', relatedId: placement.id,
          variables: { candidateName: placement.jobSeeker.name, businessName: business?.name ?? 'the business', joiningDate },
        });
      }
      if (invoiceCode) {
        const placementInvoiceLink = invoiceLink(placement.id);
        await this.messagingService.sendPreferWhatsApp({
          template: 'placement_invoice', subjectType: 'business',
          subjectId: placement.businessId, relatedType: 'placement', relatedId: placement.id,
          variables: { link: placementInvoiceLink, invoiceCode },
        });
      }
      // Customer app notification (Agent C): extra to the SMS/WhatsApp above; never a contact attempt.
      await this.customerNotifications?.placementFeePaid(paymentId);
    }
    await this.succeededHooks?.succeeded(transition.payment.type, paymentId, confirmedAt);
    return { received: true, status: 'succeeded', paymentId };
  }

  /**
   * Recovery for a repeat payment delivery (owner decision 5 Dec 2026): if the first delivery committed the
   * payment but failed before the "agree a new joining date" task was made, make it now. One task per
   * placement (openJoiningDateAgreeTask), so a normal repeat adds nothing.
   */
  private async ensureJoiningDateTask(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { type: true, placementId: true, confirmedAt: true } });
    if (!payment?.placementId || !['placement_fee', 'replacement_upgrade'].includes(payment.type)) return;
    const placement = await this.prisma.placement.findUnique({
      where: { id: payment.placementId },
      select: { id: true, paidAt: true, joiningDate: true, jobSeekerId: true, businessId: true, createdByStaffId: true },
    });
    const paidAt = payment.confirmedAt ?? placement?.paidAt ?? null;
    if (!placement || !placement.paidAt || !placement.joiningDate || !paidAt || !joiningDatePassed(placement.joiningDate, paidAt)) return;
    await openJoiningDateAgreeTask(this.prisma, this.idService, {
      placementId: placement.id, jobSeekerId: placement.jobSeekerId, businessId: placement.businessId,
      createdByStaffId: placement.createdByStaffId ?? null, joiningDate: placement.joiningDate, now: paidAt,
    });
  }

  async handleBankFeedWebhook(rawBody: Buffer | string | undefined, signature?: string): Promise<BankFeedWebhookResult> {
    const verification = await this.bankFeedProvider.verifyWebhook(rawBody, signature);
    if (!verification.isValid || !verification.event) {
      throw new UnauthorizedException(
        `Invalid or missing bank feed webhook signature${verification.reason ? ` (${verification.reason})` : ''}`,
      );
    }

    const { amountPaise, receivedAt, payerName, payerVpaMasked, remark } = verification.event;
    const bankUtr = normaliseUtr(verification.event.bankUtr);

    // Idempotent check by bankUtr
    const existing = await this.prisma.bankCredit.findUnique({
      where: { bankUtr },
    });
    if (existing) {
      this.logger.log(`Bank credit '${bankUtr}' already processed. Idempotent skip.`);
      return { received: true, alreadyProcessed: true, bankCreditId: existing.id };
    }

    // A credit dated in a closed month is booked in the open month with a note.
    const booking = await this.bookingFor(receivedAt);
    const credit = await this.prisma.bankCredit.create({
      data: {
        bankUtr,
        amountPaise,
        receivedAt: booking.at,
        payerName: payerName ?? null,
        payerVpaMasked: payerVpaMasked ?? null,
        remark: remark ?? null,
        source: 'bank_feed',
        status: 'unmatched',
        bookingNote: booking.note,
      },
    });

    return this.matchNewCredit(credit.id, { bankUtr, amountPaise, receivedAt, remark: remark ?? null }, booking, 'bank_feed');
  }

  /**
   * Matches a credit just put in the books (from the bank's feed, or typed in
   * by Finance from the statement) by the payment reference in its note:
   * confirmed when reference and amount agree; otherwise it stays unmatched
   * with a payment_mismatch flag saying why.
   */
  /**
   * P2-02 (5 Dec 2026): after Finance corrects an unmatched statement credit (amount, date, UTR,
   * narration), the same reference matching as a new line runs again: a note carrying a payment's
   * reference with the right amount confirms it; otherwise the right flag is raised again (no
   * reference, unknown reference, amount mismatch). The caller closed the old flags first.
   */
  async rematchCorrectedCredit(creditId: string, actorId: string, now = new Date()): Promise<BankFeedWebhookResult> {
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit || credit.status !== 'unmatched') return { received: true, status: credit?.status ?? 'missing', bankCreditId: creditId };
    const booking = await this.bookingFor(credit.receivedAt, now);
    // A date alone for an earlier day: the events happen now, as when a line is added.
    const eventAt = credit.receivedDateOnly && credit.receivedAt.getTime() < now.getTime() ? now : undefined;
    return this.matchNewCredit(credit.id, { bankUtr: credit.bankUtr, amountPaise: credit.amountPaise, receivedAt: credit.receivedAt, remark: credit.remark, eventAt }, booking, 'finance_manual', actorId);
  }

  private async matchNewCredit(
    creditId: string,
    event: {
      bankUtr: string; amountPaise: number; receivedAt: Date; remark: string | null;
      /** When the status events happen, if not receivedAt (a date-only credit of an earlier day: the moment it was added). */
      eventAt?: Date;
    },
    booking: { at: Date; note: string | null },
    confirmedBy: 'bank_feed' | 'finance_manual',
    /** Who typed the credit in from the statement (recorded on the payment's confirmation). */
    enteredByStaffId?: string,
  ): Promise<BankFeedWebhookResult> {
    const credit = { id: creditId };
    const { bankUtr, amountPaise, receivedAt, remark } = event;
    // 27 Dec 2026 (money build 1): the bank line carries only a 12-digit UTR, never a payer or a note, so the first thing tried
    // is a UTR the customer or an agent already gave (a payment proof) with the same amount. Linked only by a real bank credit.
    // When someone claimed this UTR but it could not be linked (two people, another amount...), Finance has the flag: nothing else is tried.
    const byUtr = await this.autoLinkCreditByUtr(credit.id);
    if (byUtr) return byUtr;
    if (!remark || !remark.trim()) {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'bank_credit',
        subjectId: credit.id,
        details: { bankUtr, amountPaise, reason: 'no_reference' },
      });
      return { received: true, status: 'unmatched', reason: 'no_reference', bankCreditId: credit.id };
    }

    const candidatePayments = await this.prisma.payment.findMany({
      where: {
        upiReference: { not: null },
      },
    });

    const note = remark.toUpperCase();
    // The full reference (code and its random suffix) first, as before.
    let found = candidatePayments.find((p) => p.upiReference && note.includes(p.upiReference.toUpperCase()));
    if (!found) {
      // 27 Dec 2026: the company's merchant UPI link carries only the payment code (PAY-00036) as its note, never the full
      // reference, so the code as a whole word counts too (PAY-0003 inside PAY-00036 does not). The Finance match list already did.
      const codes = [...new Set(note.match(/[A-Z]{2,}-\d+/g) ?? [])];
      if (codes.length) {
        const byCode = await this.prisma.payment.findMany({ where: { code: { in: codes }, upiReference: { not: null } } });
        found = byCode.find((p) => noteHasCode(note, p.code));
      }
    }
    const matchedPayment = found;

    if (!matchedPayment) {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'bank_credit',
        subjectId: credit.id,
        details: { bankUtr, amountPaise, remark, reason: 'unknown_reference' },
      });
      return { received: true, status: 'unmatched', reason: 'unknown_reference', bankCreditId: credit.id };
    }

    // Codex on #276 (P1): the real line of a payment whose matched credit the CEO voided (UTR typed
    // wrongly) goes back to that payment — never a second payment or a duplicate ₹499 refund.
    if (
      matchedPayment.status === 'succeeded'
      && matchedPayment.method !== 'gateway_card'
      && amountPaise === (matchedPayment.expectedAmountPaise ?? matchedPayment.amount)
      && (await waitingForRealLine(this.prisma, matchedPayment))
    ) {
      const linked = await relinkToVoidedPayment(this.prisma, { creditId: credit.id, paymentId: matchedPayment.id, bankUtr, actorId: enteredByStaffId ?? null, now: new Date() });
      if (linked) {
        if (enteredByStaffId) await this.auditService.log({
          actorId: enteredByStaffId,
          action: 'bank_credit.relinked_after_void',
          entityType: 'BankCredit',
          entityCode: bankUtr,
          after: { paymentCode: matchedPayment.code, amountPaise, by: 'reference' },
          changedFields: ['status', 'matchedPaymentId'],
          reason: 'Real bank line of a payment whose credit was voided',
        });
        return { received: true, status: 'succeeded', reason: 'relinked_after_void', paymentId: matchedPayment.id, bankCreditId: credit.id };
      }
    }

    if (
      (matchedPayment.type === 'activation' || matchedPayment.type === BALANCE_PAYMENT_TYPE)
      && matchedPayment.method !== 'gateway_card'
      && matchedPayment.status === 'succeeded'
      && matchedPayment.jobSeekerId
      && amountPaise === (matchedPayment.expectedAmountPaise ?? matchedPayment.amount)
    ) {
      return this.refundDuplicateActivationPayment(matchedPayment, credit.id, bankUtr, amountPaise);
    }

    if (matchedPayment.method === 'gateway_card' || matchedPayment.status === 'succeeded') {
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: matchedPayment.id,
        details: {
          bankCreditId: credit.id,
          bankUtr,
          amountPaise,
          paymentMethod: matchedPayment.method,
          paymentStatus: matchedPayment.status,
          reason: matchedPayment.method === 'gateway_card' ? 'switched_to_card' : 'already_succeeded',
        },
      });
      return {
        received: true,
        status: 'unmatched',
        reason: matchedPayment.method === 'gateway_card' ? 'switched_to_card' : 'already_succeeded',
        bankCreditId: credit.id,
        paymentId: matchedPayment.id,
      };
    }

    const expectedAmount = matchedPayment.expectedAmountPaise ?? matchedPayment.amount;
    if (expectedAmount !== amountPaise) {
      // A placement fee that arrives short may be the business deducting TDS. The
      // TDS rate is not fixed in code, so Finance confirms it and records the short
      // amount as "TDS deducted" (POST /payments/:id/confirm with tdsDeductedPaise).
      const reason =
        isFeePaymentType(matchedPayment.type) && amountPaise < expectedAmount
          ? 'short_possible_tds'
          : 'amount_mismatch';
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: matchedPayment.id,
        details: {
          bankCreditId: credit.id,
          bankUtr,
          expectedAmountPaise: expectedAmount,
          receivedAmountPaise: amountPaise,
          shortByPaise: Math.max(0, expectedAmount - amountPaise),
          reason,
        },
      });
      return { received: true, status: 'unmatched', reason, bankCreditId: credit.id };
    }

    // Claim the credit first (only while still unmatched), then confirm the
    // payment. If the payment was confirmed by something else meanwhile, the
    // credit is released and flagged: an overpayment is never hidden.
    const claimed = await this.prisma.bankCredit.updateMany({
      where: { id: credit.id, status: 'unmatched' },
      data: { status: 'matched', matchedPaymentId: matchedPayment.id },
    });
    if (claimed.count !== 1) {
      return { received: true, status: 'unmatched', reason: 'credit_changed', bankCreditId: credit.id };
    }
    const release = () =>
      this.prisma.bankCredit.updateMany({
        where: { id: credit.id, status: 'matched', matchedPaymentId: matchedPayment.id },
        data: { status: 'unmatched', matchedPaymentId: null },
      });
    let confirmed: Awaited<ReturnType<PaymentService['onPaymentSucceeded']>>;
    try {
      confirmed = await this.onPaymentSucceeded(matchedPayment.id, {
        confirmedAt: event.eventAt ?? receivedAt,
        confirmedBy,
        ...(enteredByStaffId ? { confirmedByStaffId: enteredByStaffId } : {}),
        bankUtr,
        bookedAt: booking.at,
        bookingNote: booking.note,
        bankCreditId: credit.id,
        expectedAmountPaise: expectedAmount,
      });
    } catch (error) {
      await release();
      throw error;
    }
    // M1-R1: the amount owed changed while this credit was being matched: the credit stays unmatched (flagged).
    if (confirmed && 'amountMismatch' in confirmed && confirmed.amountMismatch) {
      await release();
      return { received: true, status: 'unmatched', reason: 'amount_changed', bankCreditId: credit.id, paymentId: matchedPayment.id };
    }
    if (confirmed && 'alreadyProcessed' in confirmed && confirmed.alreadyProcessed) {
      await release();
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment',
        subjectId: matchedPayment.id,
        details: { bankCreditId: credit.id, bankUtr, amountPaise, reason: 'already_succeeded' },
      });
      return { received: true, status: 'unmatched', reason: 'already_succeeded', bankCreditId: credit.id, paymentId: matchedPayment.id };
    }
    // C1: the request was closed before the money came: the credit goes back to unmatched (flagged by
    // onPaymentSucceeded as paid_after_request_closed) for Finance to refund.
    if (confirmed && 'alreadyFailed' in confirmed && confirmed.alreadyFailed) {
      await release();
      return { received: true, status: 'unmatched', reason: 'request_closed', bankCreditId: credit.id, paymentId: matchedPayment.id };
    }

    await this.markProofsLinked(bankUtr, credit.id, matchedPayment);
    return {
      received: true,
      status: 'succeeded',
      paymentId: matchedPayment.id,
      bankCreditId: credit.id,
    };
  }

  /**
   * 27 Dec 2026 (owner, money build 1): links an unmatched bank credit by the 12-digit UTR a customer or an agent gave
   * (a PaymentProof, or the old Payment.payerUtrHint), when the amount is the same. The proof alone never changes a payment:
   * the bank credit is the proof, the typed number only says whose it is. Works in both orders (the credit comes after the
   * number is typed: matchNewCredit; the number is typed after the credit is in the books: PaymentProofService).
   *
   * Never linked, and a payment_mismatch flag for Finance instead: the same UTR on two people; the amount on the screenshot
   * or the amount owed is not the amount in the bank (a ₹99 credit against a ₹499 request is Finance's decision); more than
   * one open request of that amount; no open request. Returns null when nobody claimed this UTR. Never throws: a fault here
   * must not stop a credit from being recorded.
   */
  async autoLinkCreditByUtr(creditId: string, now: Date = new Date()): Promise<BankFeedWebhookResult | null> {
    try {
      return await this.linkCreditByProof(creditId, now);
    } catch (error) {
      proofLogger.warn(`Automatic link by UTR for credit ${creditId} did not run: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  private async linkCreditByProof(creditId: string, now: Date): Promise<BankFeedWebhookResult | null> {
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit || credit.status !== 'unmatched' || !UPI_UTR_12.test(credit.bankUtr)) return null;
    const utr = credit.bankUtr;
    const [proofs, hinted] = await Promise.all([
      this.prisma.paymentProof.findMany({ where: { utr, status: { in: ['hint', 'conflict'] } } }),
      this.prisma.payment.findMany({
        where: { payerUtrHint: utr, status: 'pending' },
        select: { jobSeekerId: true, businessId: true, placement: { select: { businessId: true } } },
      }),
    ]);
    const persons = new Map<string, { type: 'job_seeker' | 'business'; id: string }>();
    for (const proof of proofs) persons.set(`${proof.subjectType}:${proof.subjectId}`, { type: proof.subjectType as 'job_seeker' | 'business', id: proof.subjectId });
    for (const payment of hinted) {
      const person = personOfPayment(payment);
      if (person) persons.set(`${person.type}:${person.id}`, person);
    }
    if (persons.size === 0) return null;

    const refuse = async (reason: string, details: Record<string, unknown>, onPayment?: string): Promise<BankFeedWebhookResult> => {
      const markConflict = ['utr_two_people', 'utr_amount_differs', 'amount_mismatch'].includes(reason);
      if (markConflict && proofs.length) {
        await this.prisma.paymentProof.updateMany({
          where: { utr, status: { in: ['hint', 'conflict'] } },
          data: { status: 'conflict', conflictReason: reason === 'amount_mismatch' ? 'utr_amount_differs' : reason },
        });
      }
      await this.reviewFlagService.raise({
        kind: 'payment_mismatch',
        subjectType: onPayment ? 'payment' : 'bank_credit',
        subjectId: onPayment ?? credit.id,
        details: { bankCreditId: credit.id, bankUtr: utr, amountPaise: credit.amountPaise, by: 'utr', reason, ...details },
      });
      return { received: true, status: 'unmatched', reason, bankCreditId: credit.id };
    };

    if (persons.size > 1) {
      return refuse('utr_two_people', { people: await personCodes(this.prisma, [...persons.values()]) });
    }
    const person = [...persons.values()][0];
    // The amount read from the screenshot must be the amount in the bank (a mistyped UTR that happens to be another line).
    const shown = proofs.find((proof) => proof.amountPaise !== null && proof.amountPaise !== credit.amountPaise);
    if (shown) {
      return refuse('utr_amount_differs', { amountShownPaise: shown.amountPaise, receivedAmountPaise: credit.amountPaise, people: await personCodes(this.prisma, [person]) });
    }

    const pending = await this.prisma.payment.findMany({
      where: {
        status: 'pending',
        method: { not: 'gateway_card' },
        ...(person.type === 'job_seeker'
          ? { type: { in: UTR_LINK_SEEKER_TYPES }, jobSeekerId: person.id }
          : { type: { in: UTR_LINK_BUSINESS_TYPES }, OR: [{ businessId: person.id }, { placement: { businessId: person.id } }] }),
      },
      select: { id: true, code: true, amount: true, expectedAmountPaise: true },
    });
    const owed = (p: { amount: number; expectedAmountPaise: number | null }) => p.expectedAmountPaise ?? p.amount;
    const exact = pending.filter((p) => owed(p) === credit.amountPaise);
    if (exact.length > 1) return refuse('utr_more_than_one_request', { paymentCodes: exact.map((p) => p.code), people: await personCodes(this.prisma, [person]) });
    if (exact.length === 0) {
      if (pending.length === 1) {
        // The same flag as a reference match with another amount (Money in shows "wrong amount"): Finance decides.
        const only = pending[0];
        return refuse('amount_mismatch', { expectedAmountPaise: owed(only), receivedAmountPaise: credit.amountPaise, shortByPaise: Math.max(0, owed(only) - credit.amountPaise) }, only.id);
      }
      return refuse(pending.length ? 'utr_amount_differs' : 'utr_no_open_request', { receivedAmountPaise: credit.amountPaise, people: await personCodes(this.prisma, [person]) });
    }

    const payment = exact[0];
    try {
      await this.confirmPaymentWithBankCredit(payment.id, credit.id, SYSTEM_ACTOR_ID, undefined, now, { confirmedBy: 'utr_hint' });
    } catch (error) {
      // Another save or another credit linked it at the same moment: it is linked, nothing to flag.
      const fresh = await this.prisma.bankCredit.findUnique({ where: { id: credit.id }, select: { status: true, matchedPaymentId: true } });
      if (fresh?.status === 'matched' && fresh.matchedPaymentId === payment.id) {
        return { received: true, status: 'succeeded', reason: 'utr_hint', paymentId: payment.id, bankCreditId: credit.id };
      }
      // The credit and the request stay as they were (the confirm releases the credit); Finance sees why.
      return refuse('utr_link_refused', { paymentCode: payment.code, message: error instanceof Error ? error.message.slice(0, 200) : 'refused' });
    }
    return { received: true, status: 'succeeded', reason: 'utr_hint', paymentId: payment.id, bankCreditId: credit.id };
  }

  /** The proofs of the person the payment is for, for this UTR, are now linked to the bank credit (any way it was linked). */
  private async markProofsLinked(
    utr: string,
    bankCreditId: string,
    payment: { jobSeekerId: string | null; businessId: string | null; placementId?: string | null },
  ): Promise<void> {
    try {
      const businessId = payment.businessId ?? (payment.placementId ? (await this.prisma.placement.findUnique({ where: { id: payment.placementId }, select: { businessId: true } }))?.businessId ?? null : null);
      const person = personOfPayment({ jobSeekerId: payment.jobSeekerId, businessId, placement: null });
      if (!person) return;
      await this.prisma.paymentProof.updateMany({
        where: { utr, subjectType: person.type, subjectId: person.id, status: { in: ['hint', 'conflict'] } },
        data: { status: 'linked', linkedBankCreditId: bankCreditId, conflictReason: null },
      });
    } catch (error) {
      proofLogger.warn(`Marking the payment proofs of a linked credit did not run: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Phase 20 Task 5: when a second ₹499 activation payment arrives for the same job seeker (for example he and his
   * brother both pay), the later one is refunded automatically. The refund is created already approved — it needs no
   * one's decision — and Finance sends it from the company account and records the UTR, like every refund.
   */
  private async refundDuplicateActivationPayment(
    original: { id: string; code: string; city: string; jobSeekerId: string | null },
    bankCreditId: string,
    bankUtr: string,
    amountPaise: number,
  ): Promise<BankFeedWebhookResult> {
    const code = await this.idService.generateCode('payment');
    const refund = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          code,
          city: original.city,
          type: 'duplicate_refund',
          amount: amountPaise,
          status: 'approved',
          approvedAt: new Date(),
          subjectType: 'job_seeker',
          subjectId: original.jobSeekerId!,
          jobSeekerId: original.jobSeekerId,
          payerUtrHint: bankUtr,
        },
      });
      await tx.bankCredit.update({
        where: { id: bankCreditId },
        data: { status: 'matched', matchedPaymentId: created.id },
      });
      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: created.id,
        fromStatus: null,
        toStatus: 'approved',
        changedByStaffId: 'system',
        reason: 'duplicate_activation_payment',
      });
      return created;
    });
    await this.auditService.log({
      actorId: 'system',
      action: 'payment.duplicate_activation_refund_created',
      entityType: 'Payment',
      entityCode: refund.code,
      after: { originalPaymentCode: original.code, amountPaise, bankUtr, status: 'approved' },
      changedFields: ['type', 'amount', 'status'],
      city: original.city,
    });
    return {
      received: true,
      status: 'duplicate_refund_created',
      reason: 'duplicate_activation_payment',
      paymentId: original.id,
      refundPaymentId: refund.id,
      bankCreditId,
    };
  }

  async recordManualBankCredit(
    dto: {
      bankUtr: string;
      amountPaise: number;
      receivedAt: Date | string;
      payerName?: string;
      payerVpaMasked?: string;
      remark?: string;
      /** 28 Dec 2026 (B08): the app the customer paid with ("Paid via PhonePe"), read from an AU statement line. */
      paidViaApp?: string;
    },
    actorId: string,
    now = new Date(),
  ) {
    const bankUtr = normaliseUtr(dto.bankUtr);
    if (!bankUtr) {
      throw new BadRequestException('bankUtr is required');
    }
    const amountPaise = typeof dto.amountPaise === 'string' && String(dto.amountPaise).trim() !== '' ? Number(dto.amountPaise) : dto.amountPaise;
    if (typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > MAX_MANUAL_CREDIT_PAISE) {
      throw new BadRequestException('The amount must be more than ₹0 and at most ₹1,00,00,000 (whole paise)');
    }
    const receivedAt = manualCreditReceivedAt(dto.receivedAt, now);
    if (receivedAt.getTime() < MANUAL_CREDIT_EARLIEST.getTime()) {
      throw new BadRequestException('receivedAt is before the year 2000; check the year on the statement');
    }

    const existing = await this.prisma.bankCredit.findUnique({
      where: { bankUtr },
    });
    if (existing) {
      throw new ConflictException(`Bank credit with UTR '${bankUtr}' already exists`);
    }
    await assertUtrUnused(this.prisma, bankUtr);

    // A credit dated in a closed month is booked in the open month with a note.
    const booking = await this.bookingFor(receivedAt);
    const remark = dto.remark?.trim() || null;
    let credit;
    try {
      credit = await this.prisma.bankCredit.create({
      data: {
        bankUtr,
        amountPaise,
        receivedAt: booking.at,
        bookingNote: booking.note,
        payerName: dto.payerName?.trim() || null,
        payerVpaMasked: dto.payerVpaMasked?.trim() || null,
        remark,
        paidViaApp: typeof dto.paidViaApp === 'string' ? dto.paidViaApp.trim().slice(0, 40) || null : null,
        source: 'finance_manual',
        enteredByStaffId: actorId,
        status: 'unmatched',
        // 5 Dec 2026: the statement showed a date only (matched by hand to any request of that day).
        receivedDateOnly: manualCreditDateOnly(dto.receivedAt),
      },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw utrUsed(bankUtr);
      throw error;
    }

    await this.auditService.log({
      actorId,
      action: 'bank_credit.recorded',
      entityType: 'BankCredit',
      entityCode: bankUtr,
      after: {
        id: credit.id,
        bankUtr,
        amountPaise,
        receivedAt: receivedAt.toISOString(),
        bookedAt: booking.at.toISOString(),
        bookingNote: booking.note,
        source: 'finance_manual',
      },
    });

    // The same reference matching as the bank's feed: a note carrying a
    // payment reference confirms that payment when the amount agrees.
    // A date alone for an earlier day: the events happen now, when it is added (the books keep the date).
    const eventAt = manualCreditDateOnly(dto.receivedAt) && receivedAt.getTime() < now.getTime() ? now : undefined;
    const match = await this.matchNewCredit(credit.id, { bankUtr, amountPaise, receivedAt, remark, eventAt }, booking, 'finance_manual', actorId);
    const fresh = (await this.prisma.bankCredit.findUnique({ where: { id: credit.id } })) ?? credit;
    // A bank day already closed with the statement's balance no longer agrees: say so.
    const day = istDay(booking.at);
    const closedDay = this.prisma.bankDayClose ? await this.prisma.bankDayClose.findUnique({ where: { day }, select: { day: true } }) : null;
    return { ...fresh, match: { status: match.status ?? 'unmatched', reason: match.reason ?? null, paymentId: match.paymentId ?? null }, closedDay: closedDay ? closedDay.day : null };
  }

  async confirmPaymentWithBankCredit(
    paymentId: string,
    bankCreditId: string,
    actorId: string,
    tds?: { tdsDeductedPaise?: number; tdsNote?: string },
    now = new Date(),
    /**
     * 27 Dec 2026 (money build 1): set only by the automatic link by UTR (autoLinkCreditByUtr): the same confirmation as
     * Finance's, recorded as confirmedBy 'utr_hint' with no staff member as the confirmer (nobody pressed a button).
     */
    auto?: { confirmedBy: 'utr_hint' },
  ) {
    if (!bankCreditId) {
      throw new BadRequestException('bankCreditId is required');
    }
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
    if (!payment) {
      throw new NotFoundException(`Payment '${paymentId}' not found`);
    }
    if (payment.status !== 'pending') {
      throw new BadRequestException(`Cannot confirm payment with status '${payment.status}'`);
    }

    const credit = await this.prisma.bankCredit.findUnique({
      where: { id: bankCreditId },
    });
    if (!credit) {
      throw new NotFoundException(`Bank credit '${bankCreditId}' not found`);
    }
    if (credit.status === 'matched') {
      throw new BadRequestException('Bank credit is already matched');
    }
    if (credit.status === 'ignored') {
      throw new BadRequestException('Cannot match an ignored bank credit');
    }
    if (credit.status !== 'unmatched') {
      throw new BadRequestException(`This credit is ${credit.status}; only an unmatched credit is matched`);
    }

    const expectedAmount = payment.expectedAmountPaise ?? payment.amount;
    const tdsRecord = await this.checkTdsShortfall(payment, credit.amountPaise, expectedAmount, tds);

    const existingPaymentWithUtr = await this.prisma.payment.findFirst({
      where: { bankUtr: credit.bankUtr, NOT: { id: payment.id } },
    });
    if (existingPaymentWithUtr) {
      throw new ConflictException(`Bank UTR '${credit.bankUtr}' is already matched to another payment`);
    }
    await assertUtrUnused(this.prisma, credit.bankUtr, { paymentId: payment.id, bankCreditId: credit.id });

    // A credit of a closed month is booked in the open month: the payment (and
    // the placement's invoice) land now, with a note; the closed month's money
    // figures never change.
    const booking = await this.bookingFor(credit.receivedAt, now);
    // Claim the credit first, only while it is still unmatched: a "set aside"
    // or a return at the same moment wins or loses cleanly, never both.
    const claimed = await this.prisma.bankCredit.updateMany({
      where: { id: credit.id, status: 'unmatched' },
      data: {
        status: 'matched',
        matchedPaymentId: payment.id,
        ...(booking.note ? { bookingNote: booking.note } : {}),
      },
    });
    if (claimed.count !== 1) {
      throw new ConflictException('This credit changed meanwhile (matched, returned or set aside); reload');
    }
    const releaseCredit = () =>
      this.prisma.bankCredit.updateMany({
        where: { id: credit.id, status: 'matched', matchedPaymentId: payment.id },
        data: { status: 'unmatched', matchedPaymentId: null, bookingNote: credit.bookingNote },
      });
    let confirmed: Awaited<ReturnType<PaymentService['onPaymentSucceeded']>>;
    try {
      confirmed = await this.onPaymentSucceeded(payment.id, {
        confirmedAt: manualCreditEventAt(credit),
        confirmedBy: auto?.confirmedBy ?? 'finance_manual',
        ...(auto ? {} : { confirmedByStaffId: actorId }),
        bankUtr: credit.bankUtr,
        bookedAt: booking.at,
        bookingNote: booking.note,
        bankCreditId: credit.id,
        expectedAmountPaise: expectedAmount,
      });
    } catch (error) {
      await releaseCredit();
      throw error;
    }
    if (confirmed && 'amountMismatch' in confirmed && confirmed.amountMismatch) {
      await releaseCredit();
      throw new ConflictException('The amount owed on this payment changed meanwhile; the credit stays unmatched and is flagged for Finance');
    }
    // Another credit confirmed this payment at the same moment: this credit
    // goes back to unmatched (it is an overpayment to sort out), never left
    // "matched" to a payment that was already paid.
    if (confirmed && 'alreadyProcessed' in confirmed && confirmed.alreadyProcessed) {
      await releaseCredit();
      throw new ConflictException('This payment was confirmed with another credit meanwhile; this credit stays unmatched');
    }
    if (confirmed && 'alreadyFailed' in confirmed && confirmed.alreadyFailed) {
      await releaseCredit();
      throw new ConflictException('This payment request was closed before the money came; the credit stays unmatched and is flagged for a refund');
    }

    let tdsReceivable: TdsReceivable | null = null;
    if (tdsRecord) {
      tdsReceivable = await this.prisma.tdsReceivable.create({
        data: {
          city: payment.city,
          placementId: tdsRecord.placementId,
          paymentId: payment.id,
          bankCreditId: credit.id,
          amountPaise: tdsRecord.amountPaise,
          sectionNote: tdsRecord.sectionNote,
          status: 'certificate_due',
          recordedByStaffId: actorId,
          recordedAt: now,
        },
      });
      await this.auditService.log({
        actorId,
        action: 'payment.tds_deducted_recorded',
        entityType: 'Payment',
        entityCode: payment.code,
        after: {
          paymentId: payment.id,
          placementId: tdsRecord.placementId,
          bankCreditId: credit.id,
          expectedAmountPaise: expectedAmount,
          receivedAmountPaise: credit.amountPaise,
          tdsDeductedPaise: tdsRecord.amountPaise,
          sectionNote: tdsRecord.sectionNote,
          tdsReceivableId: tdsReceivable.id,
        },
        reason: 'Placement fee arrived short by TDS; recorded as TDS deducted, certificate to collect',
      });
    }

    await this.prisma.reviewFlag.updateMany({
      where: {
        kind: 'payment_mismatch',
        status: 'open',
        OR: [
          { subjectType: 'payment', subjectId: payment.id },
          { subjectType: 'bank_credit', subjectId: credit.id },
        ],
      },
      data: {
        status: 'resolved',
        resolution: auto
          ? 'Linked by itself: the UTR the customer gave equals the bank line, and the amount is the same'
          : tdsRecord ? 'Matched by Finance; short amount recorded as TDS deducted' : 'Matched manually by Finance',
        resolvedAt: new Date(),
        resolvedByStaffId: auto ? null : actorId,
      },
    });

    await this.auditService.log({
      actorId,
      action: auto ? 'payment.confirmed_by_utr' : 'payment.confirmed_manual',
      entityType: 'Payment',
      entityCode: payment.code,
      after: {
        paymentId: payment.id,
        bankCreditId: credit.id,
        // The audit log keeps only the last 4 digits of a UTR typed by a customer or an agent.
        ...(auto ? { utrLast4: credit.bankUtr.slice(-4) } : { bankUtr: credit.bankUtr }),
        confirmedBy: auto?.confirmedBy ?? 'finance_manual',
      },
      ...(auto ? { reason: 'A UTR given by the customer or an agent equals this bank credit, and the amount is the same' } : {}),
    });
    // The proofs for this UTR are now linked (also when Finance matched it by hand).
    await this.markProofsLinked(credit.bankUtr, credit.id, payment);

    return {
      success: true,
      paymentId: payment.id,
      bankCreditId: credit.id,
      ...(tdsReceivable ? { tdsDeductedPaise: tdsReceivable.amountPaise, tdsReceivableId: tdsReceivable.id } : {}),
    };
  }

  /**
   * 28 Dec 2026 (owner): CEO or Finance says a bank credit is this person's payment although no waiting request has its
   * amount (a ₹99 paid while the open request asks ₹499, or the other way round). Under a lock on the person, the waiting
   * request of the other amount is closed, one for the credit's own amount is made and confirmed with the credit. The
   * amount always comes from the credit and must be one the person may still pay (Pricing). Never automatic.
   */
  async linkCreditAsOtherAmount(
    creditId: string,
    person: { jobSeekerId?: string; businessId?: string },
    kind: 'first' | 'full' | 'balance' | 'first_hire' | 'next_vacancy',
    actorId: string,
    reason: string | null,
    now = new Date(),
  ) {
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: creditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${creditId}' not found`);
    if (credit.status !== 'unmatched') throw new ConflictException(`This credit is ${credit.status}; only an unmatched credit is linked`);
    await assertUtrUnused(this.prisma, credit.bankUtr, { bankCreditId: credit.id });
    const policy = await this.pricingService.current();
    const code = await this.idService.generateCode('payment');
    const refuse = () => new ConflictException({ message: 'They cannot pay this now: already paid, or their record takes no payment. Reload and check.', reason: 'not_allowed' });

    const made = await this.prisma.$transaction(async (tx) => {
      if (person.jobSeekerId) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "JobSeeker" WHERE "id" = ${person.jobSeekerId} FOR UPDATE`);
      else await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Business" WHERE "id" = ${person.businessId} FOR UPDATE`);
      const fresh = await tx.bankCredit.findUnique({ where: { id: credit.id }, select: { status: true } });
      if (fresh?.status !== 'unmatched') throw new ConflictException('This credit changed meanwhile; reload');

      let type: string;
      let amountPaise: number | null;
      let city: string;
      let personCode: string;
      let scope: Prisma.PaymentWhereInput;
      if (person.jobSeekerId) {
        const seeker = await tx.jobSeeker.findUnique({ where: { id: person.jobSeekerId } });
        if (!seeker) throw new NotFoundException(`Job seeker '${person.jobSeekerId}' not found`);
        const payments = await tx.payment.findMany({ where: { jobSeekerId: seeker.id } });
        const amounts = linkAmounts(policy);
        if (kind === 'first_hire' || kind === 'next_vacancy' || !allowedSeekerKinds(seeker, payments, amounts).includes(kind)) throw refuse();
        if (kind !== 'balance') await assertIdReadyForPayment(tx, seeker, policy.adultMinimumAge, now);
        type = kind === 'balance' ? BALANCE_PAYMENT_TYPE : 'activation';
        amountPaise = amounts[kind];
        city = seeker.city;
        personCode = seeker.code;
        scope = { jobSeekerId: seeker.id, type: { in: ['activation', BALANCE_PAYMENT_TYPE] } };
      } else {
        const business = await tx.business.findUnique({ where: { id: person.businessId } });
        if (!business) throw new NotFoundException(`Business '${person.businessId}' not found`);
        amountPaise = kind === 'first_hire' ? await firstHireDuePaise(tx, business, policy) : kind === 'next_vacancy' ? await nextVacancyDuePaise(tx, business, policy) : null;
        if (amountPaise === null) throw refuse();
        type = FIRST_HIRE_PAYMENT_TYPE;
        city = business.city;
        personCode = business.code;
        scope = { businessId: business.id, type: FIRST_HIRE_PAYMENT_TYPE };
      }
      if (credit.amountPaise !== amountPaise) throw new BadRequestException('The bank credit is not this amount');

      const pending = await tx.payment.findMany({ where: { AND: [scope, { status: 'pending' }] }, orderBy: { createdAt: 'desc' } });
      const reuse = pending.find((p) => p.type === type && p.laterVacancy === (kind === 'next_vacancy') && p.method === 'upi_direct' && (p.expectedAmountPaise ?? p.amount) === amountPaise);
      const closed = pending.filter((p) => p.id !== reuse?.id);
      for (const old of closed) {
        await tx.payment.update({ where: { id: old.id }, data: { status: 'failed' } });
        await recordStatusChange(tx, { subjectType: 'payment', subjectId: old.id, fromStatus: 'pending', toStatus: 'failed', changedByStaffId: actorId, reason: 'replaced_on_bank_match' });
      }
      let payment = reuse;
      if (!payment) {
        const id = randomUUID();
        payment = await tx.payment.create({
          data: {
            id,
            pageTokenHash: payPageTokenHash(payPageTokenFor(id)),
            code,
            city,
            type,
            amount: amountPaise,
            expectedAmountPaise: amountPaise,
            status: 'pending',
            method: 'upi_direct',
            upiReference: `${code}-${randomBytes(4).toString('hex')}`,
            subjectType: person.jobSeekerId ? 'job_seeker' : 'business',
            subjectId: (person.jobSeekerId ?? person.businessId)!,
            jobSeekerId: person.jobSeekerId ?? null,
            businessId: person.businessId ?? null,
            laterVacancy: kind === 'next_vacancy',
          },
        });
        await recordStatusChange(tx, { subjectType: 'payment', subjectId: id, fromStatus: null, toStatus: 'pending', changedByStaffId: actorId, reason: 'request_made_for_bank_credit' });
      }
      return { payment, created: !reuse, closed, amountPaise, personCode, city };
    });

    try {
      await this.confirmPaymentWithBankCredit(made.payment.id, credit.id, actorId, undefined, now);
    } catch (error) {
      // Nothing was paid with this credit: the requests go back to how they were.
      await this.prisma.$transaction(async (tx) => {
        const current = await tx.payment.findUnique({ where: { id: made.payment.id }, select: { status: true } });
        if (current?.status !== 'pending') return;
        if (made.created) {
          await tx.payment.update({ where: { id: made.payment.id }, data: { status: 'failed' } });
          await recordStatusChange(tx, { subjectType: 'payment', subjectId: made.payment.id, fromStatus: 'pending', toStatus: 'failed', changedByStaffId: actorId, reason: 'bank_match_undone' });
        }
        for (const old of made.closed) {
          await tx.payment.update({ where: { id: old.id }, data: { status: 'pending' } });
          await recordStatusChange(tx, { subjectType: 'payment', subjectId: old.id, fromStatus: 'failed', toStatus: 'pending', changedByStaffId: actorId, reason: 'bank_match_undone' });
        }
      });
      throw error;
    }

    await this.auditService.log({
      actorId,
      action: 'bank_credit.linked_other_amount',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      city: made.city,
      before: { status: 'unmatched', closedRequests: made.closed.map((p) => ({ code: p.code, amountPaise: p.expectedAmountPaise ?? p.amount })) },
      after: { status: 'matched', paymentCode: made.payment.code, personCode: made.personCode, kind, amountPaise: made.amountPaise },
      changedFields: ['status', 'matchedPaymentId'],
      reason,
    });
    return { success: true, paymentId: made.payment.id, paymentCode: made.payment.code };
  }

  /**
   * Guide (Finance, tax handling): a placement fee that arrives short by the TDS the
   * business deducted is recorded as "TDS deducted", not as a mismatch. No TDS rate is
   * fixed here (the CA confirms it): Finance states the amount, which must be exactly
   * the short amount, and a free-text section/note.
   */
  private async checkTdsShortfall(
    payment: { id: string; type: string; placementId: string | null },
    receivedPaise: number,
    expectedPaise: number,
    tds?: { tdsDeductedPaise?: number; tdsNote?: string },
  ): Promise<{ placementId: string; amountPaise: number; sectionNote: string } | null> {
    const wantsTds = tds?.tdsDeductedPaise !== undefined && tds?.tdsDeductedPaise !== null;
    if (expectedPaise === receivedPaise) {
      if (wantsTds) {
        throw new BadRequestException('The credit is the full amount, so there is no TDS to record');
      }
      return null;
    }
    if (!wantsTds) {
      throw new BadRequestException(
        `Amount mismatch: payment expected ${expectedPaise} paise but credit has ${receivedPaise} paise` +
          (isFeePaymentType(payment.type) && receivedPaise < expectedPaise
            ? `. If the business deducted TDS, record the short ${expectedPaise - receivedPaise} paise as TDS deducted (tdsDeductedPaise and tdsNote).`
            : ''),
      );
    }
    if (!isFeePaymentType(payment.type) || !payment.placementId) {
      throw new BadRequestException('TDS deducted can only be recorded on a placement fee payment');
    }
    const shortBy = expectedPaise - receivedPaise;
    if (shortBy <= 0) {
      throw new BadRequestException('TDS deducted explains only a payment that arrived short');
    }
    const tdsPaise = Number(tds!.tdsDeductedPaise);
    if (!Number.isSafeInteger(tdsPaise) || tdsPaise !== shortBy) {
      throw new BadRequestException(
        `TDS deducted must be exactly the short amount: ${shortBy} paise (expected ${expectedPaise}, received ${receivedPaise})`,
      );
    }
    const sectionNote = typeof tds!.tdsNote === 'string' ? tds!.tdsNote.trim() : '';
    if (!sectionNote) {
      throw new BadRequestException('tdsNote is required: write the TDS section or a note from the business');
    }
    const placement = await this.prisma.placement.findUnique({ where: { id: payment.placementId } });
    if (!placement) {
      throw new NotFoundException(`Placement for payment '${payment.id}' not found`);
    }
    // TDS is deducted from the fee itself, so it can never reach the whole fee.
    if (tdsPaise >= placement.placementFee) {
      throw new BadRequestException('TDS deducted cannot be as large as the placement fee itself');
    }
    return { placementId: placement.id, amountPaise: tdsPaise, sectionNote };
  }

  /** TDS businesses deducted from placement fees: Finance collects each certificate. */
  async listTdsReceivables(query?: { status?: string; placementId?: string }) {
    const where: Prisma.TdsReceivableWhereInput = {};
    if (query?.status) where.status = queryText(query.status, 'status');
    if (query?.placementId) where.placementId = queryText(query.placementId, 'placementId');
    return this.prisma.tdsReceivable.findMany({
      where,
      orderBy: { recordedAt: 'desc' },
      include: {
        placement: { select: { id: true, code: true, invoiceCode: true, businessId: true, placementFee: true, gstAmount: true } },
        payment: { select: { id: true, code: true, amount: true, bankUtr: true, confirmedAt: true } },
      },
    });
  }

  /**
   * "Set aside": the credit is not Laboura's money. Only an unmatched credit
   * (never a matched, returned or already set-aside one), claimed with a
   * conditional update so it cannot race a match or a return. Its open
   * mismatch flags (about the credit, or about a payment naming it) close with
   * the same reason.
   */
  async ignoreBankCredit(bankCreditId: string, reason: string, actorId: string, now = new Date()) {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('Write why this credit is set aside (not Laboura’s money)');
    }
    const credit = await this.prisma.bankCredit.findUnique({
      where: { id: bankCreditId },
    });
    if (!credit) {
      throw new NotFoundException(`Bank credit '${bankCreditId}' not found`);
    }
    if (credit.status !== 'unmatched') {
      throw new ConflictException(`This credit is ${credit.status}; only an unmatched credit can be set aside`);
    }
    if (this.monthLocks) await this.monthLocks.assertOpenOn(credit.receivedAt, 'its bank credits');

    const claimed = await this.prisma.bankCredit.updateMany({
      where: { id: credit.id, status: 'unmatched' },
      data: {
        status: 'ignored',
        ignoredReason: reason.trim(),
        ignoredAt: now,
        ignoredByStaffId: actorId,
      },
    });
    if (claimed.count !== 1) {
      throw new ConflictException('This credit changed meanwhile (matched, returned or set aside); reload');
    }

    const openFlagsWhere: Prisma.ReviewFlagWhereInput = {
      kind: 'payment_mismatch',
      status: 'open',
      OR: [
        { subjectType: 'bank_credit', subjectId: credit.id },
        { subjectType: 'payment', details: { path: ['bankCreditId'], equals: credit.id } },
      ],
    };
    const openFlags = (await this.prisma.reviewFlag.findMany({ where: openFlagsWhere, select: { id: true } })) ?? [];
    if (openFlags.length) {
      await this.prisma.reviewFlag.updateMany({
        where: { id: { in: openFlags.map((f) => f.id) } },
        data: {
          status: 'dismissed',
          resolution: reason.trim(),
          resolvedAt: now,
          resolvedByStaffId: actorId,
        },
      });
    }
    for (const flag of openFlags) await this.reviewFlagService.refreshBell(flag.id);

    await this.auditService.log({
      actorId,
      action: 'bank_credit.ignored',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: credit.status },
      after: { status: 'ignored', ignoredReason: reason.trim() },
    });

    return this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  }

  /**
   * The CEO's undo of "Set aside" (owner decision 14 Nov): the credit goes back
   * to unmatched (counted as received again, out of "Set aside, not ours") with
   * a written reason, audited. Only a set-aside credit, only in an open month,
   * claimed atomically. Finance cannot undo (the route allows only the CEO).
   */
  async undoSetAside(bankCreditId: string, reason: string, actorId: string) {
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (!why) throw new BadRequestException('Write why the set-aside is undone');
    const credit = await this.prisma.bankCredit.findUnique({ where: { id: bankCreditId } });
    if (!credit) throw new NotFoundException(`Bank credit '${bankCreditId}' not found`);
    if (credit.status !== 'ignored') {
      throw new ConflictException(`This credit is ${credit.status}; only a set-aside credit can be put back`);
    }
    if (this.monthLocks) await this.monthLocks.assertOpenOn(credit.receivedAt, 'its bank credits');
    const back = await this.prisma.bankCredit.updateMany({
      where: { id: credit.id, status: 'ignored' },
      data: { status: 'unmatched', ignoredReason: null, ignoredAt: null, ignoredByStaffId: null },
    });
    if (back.count !== 1) throw new ConflictException('This credit changed meanwhile; reload');
    await this.auditService.log({
      actorId,
      action: 'bank_credit.set_aside_undone',
      entityType: 'BankCredit',
      entityCode: credit.bankUtr,
      before: { status: 'ignored', ignoredReason: credit.ignoredReason, ignoredAt: credit.ignoredAt, ignoredByStaffId: credit.ignoredByStaffId },
      after: { status: 'unmatched' },
      reason: why,
    });
    // Its old flags were closed when it was set aside: a fresh one puts it back on Finance's bell.
    await this.reviewFlagService.raise({
      kind: 'payment_mismatch',
      subjectType: 'bank_credit',
      subjectId: credit.id,
      details: { bankUtr: credit.bankUtr, amountPaise: credit.amountPaise, reason: 'set_aside_undone', undoneByStaffId: actorId, note: why },
    });
    return this.prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  }

  async listPaymentMismatchFlags(status: string = 'open') {
    const where: Prisma.ReviewFlagWhereInput = {
      kind: { in: PAYMENT_FLAG_KINDS },
    };
    if (status) {
      where.status = status;
    }
    return this.prisma.reviewFlag.findMany({
      where,
      orderBy: { raisedAt: 'desc' },
      include: {
        raisedForStaff: { select: { id: true, code: true, name: true, role: true } },
        resolvedByStaff: { select: { id: true, code: true, name: true, role: true } },
      },
    });
  }

  /**
   * Finance (or the CEO) closes a payment or payout flag with a written
   * resolution. A payout flag needs an outcome:
   *  - "genuine" (checked, nothing wrong): the flag is dismissed and, when no
   *    other payout flag is open for that person, their flagged payout details
   *    go back to waiting (activeFrom kept, so any 48-hour wait still applies);
   *  - "fraud" (confirmed): the flag is resolved and the details stay blocked;
   *    Finance asks for new details.
   * Only an open flag; never by the staff member a "matches staff" flag is about.
   */
  async resolvePaymentMismatchFlag(flagId: string, resolution: string, actorId: string, outcome?: string, now = new Date()) {
    if (!resolution || !resolution.trim()) {
      throw new BadRequestException('A written resolution is required');
    }
    const flag = await this.prisma.reviewFlag.findUnique({ where: { id: flagId } });
    if (!flag || !PAYMENT_FLAG_KINDS.includes(flag.kind)) {
      throw new NotFoundException(`Payment mismatch flag '${flagId}' not found`);
    }
    if (flag.status !== 'open') {
      throw new ConflictException(`This flag is already ${flag.status}`);
    }
    const isPayoutFlag = PAYOUT_FLAG_KINDS.includes(flag.kind);
    if (isPayoutFlag && outcome !== 'genuine' && outcome !== 'fraud') {
      throw new BadRequestException("Say what you found: outcome 'genuine' (checked, release the details) or 'fraud' (keep them blocked)");
    }
    const details = (flag.details ?? {}) as Record<string, unknown>;
    if (flag.kind === 'payout_matches_staff' && details.matchedStaffId === actorId) {
      throw new ForbiddenException('This flag is about your own number; someone else resolves it');
    }
    if (flag.kind === 'payout_name_mismatch' && details.flaggedByStaffId === actorId) {
      throw new ForbiddenException('You recorded the payment that raised this flag; someone else resolves it');
    }
    const genuine = isPayoutFlag && outcome === 'genuine';
    const status = genuine ? 'dismissed' : 'resolved';
    const text = resolution.trim();

    const { updated, released } = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.reviewFlag.updateMany({
        where: { id: flagId, status: 'open' },
        data: {
          status,
          resolution: text,
          resolvedAt: now,
          resolvedByStaffId: actorId,
          // The outcome stays on the flag: a fraud finding blocks any later release.
          ...(isPayoutFlag ? { details: { ...details, outcome } as Prisma.InputJsonValue } : {}),
        },
      });
      if (claimed.count !== 1) throw new ConflictException('This flag was closed meanwhile; reload');
      let releasedCount = 0;
      // Only the payout account this flag is about is released (a name-mismatch
      // flag names no account: it releases nothing), and never when another
      // payout flag for the person is still open or was closed as fraud.
      const accountId = typeof details.payoutAccountId === 'string' ? details.payoutAccountId : null;
      if (genuine && accountId && flag.subjectType && flag.subjectId) {
        const others = await tx.reviewFlag.findMany({
          where: { kind: { in: PAYOUT_FLAG_KINDS }, subjectType: flag.subjectType, subjectId: flag.subjectId, NOT: { id: flagId } },
          select: { status: true, details: true },
        });
        const blocked = others.some((o) => o.status === 'open' || isFraudFinding(o));
        if (!blocked) {
          const back = await tx.payoutAccount.updateMany({
            where: { id: accountId, ownerType: flag.subjectType, ownerId: flag.subjectId, status: 'flagged' },
            data: { status: 'pending_validation' },
          });
          releasedCount = back.count;
        }
      }
      const row = await tx.reviewFlag.findUniqueOrThrow({
        where: { id: flagId },
        include: {
          raisedForStaff: { select: { id: true, code: true, name: true, role: true } },
          resolvedByStaff: { select: { id: true, code: true, name: true, role: true } },
        },
      });
      return { updated: row, released: releasedCount };
    });
    await this.auditService.log({
      actorId,
      action: 'review_flag.resolved',
      entityType: 'review_flag',
      entityCode: flag.code,
      before: { status: flag.status, resolution: flag.resolution },
      after: { status: updated.status, resolution: updated.resolution, ...(isPayoutFlag ? { outcome, payoutDetailsReleased: released } : {}) },
    });
    await this.reviewFlagService.refreshBell(flagId);
    return { ...updated, outcome: isPayoutFlag ? outcome : null, payoutDetailsReleased: released };
  }

  async listBankCredits(query?: { status?: string }) {
    const where: Prisma.BankCreditWhereInput = {};
    if (query?.status) {
      where.status = queryText(query.status, 'status');
    }
    return this.prisma.bankCredit.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        enteredByStaff: {
          select: { id: true, code: true, name: true, role: true },
        },
      },
    });
  }

  async createReferralPayout(
    placementId: string,
    actorId?: string,
  ) {
    const placement = await this.prisma.placement.findUnique({
      where: { id: placementId },
      include: {
        jobSeeker: true,
      },
    });

    if (!placement) {
      throw new NotFoundException(`Placement '${placementId}' not found`);
    }

    if (!placement.jobSeeker?.referredById) {
      return null;
    }

    // Idempotency: a job seeker whose joined event somehow fires twice never produces two payouts
    const existing = await this.prisma.payment.findFirst({
      where: {
        type: 'referral_payout',
        placementId: placement.id,
      },
    });

    if (existing) {
      this.logger.log(
        `Referral payout already exists for placement ${placement.id} (payment: ${existing.id}). Idempotent no-op.`,
      );
      return existing;
    }

    const code = await this.idService.generateCode('payment');
    const referralPayoutPaise = await this.getReferralPayoutPaise();

    // H2: the joined event firing twice at the same moment still creates one payout:
    // the lock makes the second wait and look again (it then returns the first), and
    // the partial unique index on placementId refuses a second payout in any case.
    const existingWhere = { type: 'referral_payout', placementId: placement.id };
    let found: Payment | null = null;
    let payment;
    try {
      payment = await this.prisma.$transaction(async (tx) => {
        await lockSubject(tx, `referral_payout:${placement.id}`);
        found = await tx.payment.findFirst({ where: existingWhere });
        if (found) return null;
        const p = await tx.payment.create({
          data: {
            code,
            city: placement.city,
            type: 'referral_payout',
            amount: referralPayoutPaise,
            status: 'pending',
            gatewayReference: null,
            subjectType: 'referral',
            subjectId: placement.jobSeeker.referredById!,
            referralId: placement.jobSeeker.referredById,
            placementId: placement.id,
            jobSeekerId: placement.jobSeekerId,
            businessId: placement.businessId,
          },
          include: {
            referral: true,
            jobSeeker: true,
            placement: true,
          },
        });

        await recordStatusChange(tx, {
          subjectType: 'payment',
          subjectId: p.id,
          fromStatus: null,
          toStatus: 'pending',
          changedByStaffId: actorId ?? null,
          reason: 'referral_payout_created',
        });

        return p;
      });
    } catch (error) {
      if (!isDuplicatePayout(error)) throw error;
      found = await this.prisma.payment.findFirst({ where: existingWhere });
      if (!found) throw error;
    }
    if (!payment) {
      this.logger.log(
        `Referral payout already exists for placement ${placement.id} (payment: ${found?.id}). Idempotent no-op.`,
      );
      return found;
    }

    const actor = { id: await this.fallbackActorId(actorId) };

    {
      await this.auditService.log({
        actorId: actor.id,
        action: 'referral_payout.created',
        entityType: 'Payment',
        entityCode: payment.code,
        after: {
          id: payment.id,
          code: payment.code,
          type: payment.type,
          amount: payment.amount,
          referralId: payment.referralId,
          placementId: payment.placementId,
          jobSeekerId: payment.jobSeekerId,
          status: payment.status,
        },
        city: payment.city,
      });
    }

    // Phase 18 Task 4: Automatically queue payout details link for referral partner if no account
    if (placement.jobSeeker.referredById) {
      const auditStaffId = await this.fallbackActorId(actorId);
      await this.sendPayoutDetailsLinkIfNoAccount(
        'referral',
        placement.jobSeeker.referredById,
        auditStaffId ?? actorId ?? 'system',
        'system',
      );
    }

    return payment;
  }

  async sendPayoutDetailsLinkIfNoAccount(
    ownerType: 'referral' | 'job_seeker' | 'business',
    ownerId: string,
    actorId: string,
    actorRole = 'system',
    now = new Date(),
  ): Promise<{ linkSent: boolean; reason?: string }> {
    const existing = await this.prisma.payoutAccount.findFirst({
      where: {
        ownerType,
        ownerId,
        status: { not: 'superseded' },
      },
    });
    if (existing) {
      return { linkSent: false, reason: 'account_exists' };
    }

    if (await this.publicLinks.hasActive('payout_details', ownerType, ownerId, now, { ignoreAppLinks: true })) {
      return { linkSent: false, reason: 'link_already_active' };
    }

    let ownerName: string;
    let phone: string;
    if (ownerType === 'job_seeker') {
      const js = await this.prisma.jobSeeker.findUnique({
        where: { id: ownerId },
        select: { id: true, name: true, phone: true },
      });
      if (!js) throw new NotFoundException(`Job seeker '${ownerId}' not found`);
      ownerName = js.name;
      phone = js.phone;
    } else if (ownerType === 'referral') {
      const ref = await this.prisma.referral.findUnique({
        where: { id: ownerId },
        select: { id: true, name: true, phone: true },
      });
      if (!ref) throw new NotFoundException(`Referral '${ownerId}' not found`);
      ownerName = ref.name;
      phone = ref.phone;
    } else if (ownerType === 'business') {
      const biz = await this.prisma.business.findUnique({
        where: { id: ownerId },
        select: { id: true, name: true, phone: true },
      });
      if (!biz) throw new NotFoundException(`Business '${ownerId}' not found`);
      ownerName = biz.name;
      phone = biz.phone;
    } else {
      throw new BadRequestException(`Invalid ownerType '${ownerType}'`);
    }

    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const { token, id } = await this.publicLinks.create({
      purpose: 'payout_details', subjectType: ownerType, subjectId: ownerId,
      phone, expiresAt, metadata: { ownerName },
    });

    // WhatsApp first, SMS as backup (rev 211).
    await this.messagingService.sendPreferWhatsApp({
      template: 'payout_details_link',
      subjectType: ownerType,
      subjectId: ownerId,
      variables: {
        token,
        // The page (P08-Payout), not the API answer (WhatsApp deep check item 28, 3 Dec 2026).
        link: publicPageLink('payoutDetails', token),
      },
    });

    const auditStaffId = await this.fallbackActorId(actorId);

    await this.auditService.log({
      action: 'payout_link_created',
      entityType: 'PayoutAccount',
      entityCode: id,
      actorId: auditStaffId ?? actorId,
      after: {
        ownerType,
        ownerId,
        actorRole,
      },
    });

    return { linkSent: true };
  }

  /**
   * Who audit rows are attributed to: the staff member who acted, else the System (a bank or
   * gateway confirmation, a job, the payer on his link) — never the first CEO account (CEO check
   * 5 Dec 2026; AuditLog.actorId has no foreign key, see common/audit/system-actor.ts).
   */
  private async fallbackActorId(actorId?: string): Promise<string> {
    const actor = actorId && actorId !== SYSTEM_ACTOR_ID ? await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true } }) : null;
    return actor?.id ?? SYSTEM_ACTOR_ID;
  }

  private async loadPayoutPayment(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
    if (!payment) {
      throw new NotFoundException(`Payment '${paymentId}' not found`);
    }
    return payment;
  }

  async approvePayment(paymentId: string, actorId: string, asOf?: Date | string) {
    const payment = await this.loadPayoutPayment(paymentId);

    if (payment.status !== 'pending') {
      throw new BadRequestException(`Payment cannot be approved from status '${payment.status}'`);
    }

    // A caller's asOf stands in for the clock only in tests; production uses the server clock.
    const now = decisionTime(asOf);
    // Who is approving matters only for refunds (approval limits).
    const approver =
      payment.type === 'refund' ? await this.prisma.staff.findUnique({ where: { id: actorId } }) : null;

    // Approval limits: a refund that is with the CEO (above Finance's limit, outside
    // the rules, or sent by Finance) can only be approved by the CEO.
    if (payment.type === 'refund' && (payment.ceoApprovalReason || payment.outsideRules) && approver?.role !== 'ceo') {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'refund_with_ceo',
        message: `Refund ${payment.code} is with the CEO for approval.`,
        paymentId: payment.id,
        paymentCode: payment.code,
      });
    }

    let endsGuaranteeForPlacement: { rootId: string; placementId: string; rootStatus: string } | null = null;
    let refundedSeeker: { id: string; status: string } | null = null;
    let linkRefundTo: string | null = null;

    if (payment.type === 'referral_payout') {
      const referralId = payment.referralId || payment.subjectId;
      const termsConsent = await this.prisma.consent.findFirst({
        where: {
          subjectType: 'referral',
          subjectId: referralId,
          purpose: 'agreement_terms',
          granted: true,
          grantedAt: { not: null },
          withdrawnAt: null,
        },
      });
      if (!termsConsent) {
        throw new BadRequestException('Referral partner has not signed agreement terms');
      }
    } else if (payment.type === 'refund') {
      if (payment.jobSeekerId || payment.subjectType === 'job_seeker') {
        const jsId = payment.jobSeekerId || payment.subjectId;
        const jobSeeker = await this.prisma.jobSeeker.findUnique({
          where: { id: jsId },
        });
        if (!jobSeeker) {
          throw new NotFoundException(`Job seeker '${jsId}' not found`);
        }

        const guards = await loadJobSeekerRefundGuards(this.prisma, jobSeeker);

        // A withdrawal after paying ends the guarantee only while it stands: given again later, it is back (rev 200).
        const standingWithdrawal = jobSeeker.paymentReceivedAt && this.prisma.consent
          ? (await loadStandingWithdrawals(this.prisma, [jobSeeker.id])).get(jobSeeker.id) ?? null
          : null;
        const withdrawnConsent = Boolean(standingWithdrawal && jobSeeker.paymentReceivedAt && standingWithdrawal >= jobSeeker.paymentReceivedAt);

        const openBypassFlag = await this.prisma.reviewFlag.findFirst({
          where: {
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            kind: 'bypass_suspected',
            status: 'open',
          },
        });

        const bypassFollowUp = await this.prisma.followUpTask.findFirst({
          where: {
            subjectType: 'job_seeker',
            subjectId: jobSeeker.id,
            kind: 'refund_check',
            answer: 'working_at_introduced_business',
          },
        });

        const policy = await this.pricingService.current();
        const activationPayment = await this.prisma.payment.findFirst({
          where: {
            jobSeekerId: jobSeeker.id,
            type: { in: ['activation', 'reactivation'] },
            status: { in: ['completed', 'succeeded'] },
          },
          orderBy: { createdAt: 'desc' },
        });

        const eligibility = evaluateJobSeekerRefundEligibility(
          {
            code: jobSeeker.code,
            paymentReceivedAt: jobSeeker.paymentReceivedAt,
            guaranteeStartsAt: jobSeeker.guaranteeStartsAt,
            status: jobSeeker.status,
            hasOfferRejectedHit: guards.hasOfferRejectedHit,
            hasExistingRefund: false,
            activationPaymentPaise: activationPayment ? await paidInTotalFor(this.prisma, jobSeeker.id, activationPayment) : undefined,
            guaranteeDays: policy.jobSeekerGuaranteeDays,
            hasWithdrawnEssentialConsent: Boolean(withdrawnConsent),
            hasOpenBypassFlag: Boolean(openBypassFlag),
            hasWorkingAtIntroducedBusinessFollowUp: Boolean(bypassFollowUp),
            refundCheckRecorded: guards.refundCheckRecorded,
            refundCheckWorkingElsewhere: guards.refundCheckWorkingElsewhere,
            hasOpenOfferReply: guards.hasOpenOfferReply,
          },
          now,
        );

        if (!eligibility.eligible) {
          throw new BadRequestException(eligibility.ineligibleReason!);
        }
        refundedSeeker = { id: jobSeeker.id, status: jobSeeker.status };
        // The refund names the ₹499 it gives back (one live refund per ₹499).
        if (!payment.refundsPaymentId && activationPayment) linkRefundTo = activationPayment.id;
      } else if (payment.placementId || payment.subjectType === 'placement') {
        const placementId = payment.placementId || payment.subjectId;
        const placement = await this.prisma.placement.findUnique({
          where: { id: placementId },
          include: { replacementCandidates: true, business: { select: { suspendedAt: true, suspendedUntil: true } } },
        });
        if (!placement) {
          throw new NotFoundException(`Placement '${placementId}' not found`);
        }

        const rootId = placement.rootPlacementId ?? placement.id;
        const rootPlacement = placement.rootPlacementId
          ? await this.prisma.placement.findUniqueOrThrow({
              where: { id: rootId },
              include: { replacementCandidates: true },
            })
          : placement;

        const selectedReplacement = await this.prisma.placement.findFirst({
          where: {
            rootPlacementId: rootId,
            replacementNumber: { gt: 0 },
            // M6: a replacement waiting for its salary-difference payment is selected too.
            status: { in: ['awaiting_payment', 'confirmed', 'active', 'completed'] },
          },
        });
        const hasAcceptedReplacement = Boolean(
          selectedReplacement ||
            placement.replacementCandidates.some((rc) => rc.status === 'accepted') ||
            rootPlacement.replacementCandidates?.some((rc) => rc.status === 'accepted'),
        );

        const claim = await this.prisma.replacementClaim.findFirst({
          where: {
            placement: { OR: [{ id: rootId }, { rootPlacementId: rootId }] },
            decision: 'accepted',
          },
          orderBy: { decidedAt: 'desc' },
        });

        // The 15-day clock starts at the dropout report, not the claim decision.
        const claimAcceptedAt = claim?.decidedAt ?? null;
        const dropoutReportedAt = claim?.reportedAt ?? placement.dropoutReportedAt;
        const policy = await this.pricingService.current();

        const eligibility = evaluatePlacementRefundEligibility(
          {
            code: rootPlacement.code,
            status: placement.status,
            hasAcceptedReplacement,
            hasSelectedReplacement: Boolean(selectedReplacement),
            claimAcceptedAt,
            dropoutReportedAt,
            placementFee: rootPlacement.placementFee,
            hasExistingRefund: false,
            searchDays: policy.replacementSearchDays,
            guaranteeEndedReason: rootPlacement.guaranteeEndedReason,
            // M10 (rev 178): the clock stands still while the business is suspended.
            ...claimRefundPause(claim, placement.business, now),
          },
          now,
        );

        // A goodwill refund is outside the rules by definition; only the CEO gets here.
        if (!eligibility.eligible && !payment.outsideRules) {
          throw new BadRequestException(eligibility.ineligibleReason!);
        }

        // Approval limits: Finance approves a business refund up to the limit in Settings.
        const ceoReason = businessRefundNeedsCeo({
          actorRole: approver?.role ?? '',
          amountPaise: payment.amount,
          limitPaise: policy.financeBusinessRefundLimitPaise,
          outsideRules: payment.outsideRules,
        });
        if (ceoReason) {
          await this.sendRefundToCeo(payment, ceoReason, actorId, now, policy.financeBusinessRefundLimitPaise);
        }
        endsGuaranteeForPlacement = payment.outsideRules
          ? null
          : { rootId, placementId: placement.id, rootStatus: rootPlacement.status };
      }
    }

    const updated = await this.prisma.payment
      .update({
        where: { id: payment.id },
        data: {
          status: 'approved',
          approvedByStaffId: actorId,
          approvedAt: now,
          ...(linkRefundTo ? { refundsPaymentId: linkRefundTo } : {}),
        },
      })
      .catch((error: unknown) => {
        if (isDuplicatePayout(error)) throw alreadyExists(`A refund of that ₹499`, null);
        throw error;
      });

    await recordStatusChange(this.prisma, {
      subjectType: 'payment',
      subjectId: payment.id,
      fromStatus: payment.status,
      toStatus: 'approved',
      changedByStaffId: actorId,
      reason: 'payment_approved',
    });

    await this.auditService.log({
      actorId,
      action: 'payment_approved',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status },
      after: {
        status: 'approved',
        approvedByStaffId: actorId,
        ...(approver ? { approvedByRole: approver.role } : {}),
        approvedAt: now.toISOString(),
        amount: payment.amount,
        ...(payment.ceoApprovalReason
          ? { ceoApprovalReason: payment.ceoApprovalReason, sentToCeoByStaffId: payment.sentToCeoByStaffId }
          : {}),
        ...(payment.outsideRules ? { outsideRules: true } : {}),
      },
      changedFields: ['status', 'approvedByStaffId', 'approvedAt'],
      reason: 'Payment approved by CEO or Finance',
    });

    // A job seeker whose ₹499 refund is approved leaves the matching pool.
    if (refundedSeeker) {
      await markJobSeekerRefunded(this.prisma, refundedSeeker, actorId, now);
    }

    // A business refund under the guarantee rules ends the guarantee, the same as
    // approving it from the placement.
    if (endsGuaranteeForPlacement) {
      await this.endGuaranteeAfterRefund(endsGuaranteeForPlacement, actorId);
    }

    // Phase 18 Task 4: When a refund becomes owed/approved and receiver has no account, send link
    if (payment.type === 'refund') {
      const receiverOwnerType =
        payment.jobSeekerId || payment.subjectType === 'job_seeker' ? 'job_seeker' : 'business';
      let receiverOwnerId: string;
      if (receiverOwnerType === 'job_seeker') {
        receiverOwnerId = payment.jobSeekerId || payment.subjectId;
      } else {
        if (payment.businessId) {
          receiverOwnerId = payment.businessId;
        } else if (payment.placementId) {
          const pl = await this.prisma.placement.findUnique({ where: { id: payment.placementId } });
          receiverOwnerId = pl?.businessId || payment.subjectId;
        } else {
          receiverOwnerId = payment.subjectId;
        }
      }
      await this.sendPayoutDetailsLinkIfNoAccount(
        receiverOwnerType,
        receiverOwnerId,
        actorId,
        'system',
        now,
      );
    }

    // Customer app notification (Agent C): status only; the money is still released by a person.
    await this.customerNotifications?.paymentApproved(payment.id);

    return updated;
  }

  /**
   * Marks a business refund as waiting for the CEO and stops Finance with a clear
   * message. Who sent it, when and why are kept on the payment and in the audit log.
   */
  private async sendRefundToCeo(
    payment: { id: string; code: string; amount: number; status: string },
    reason: CeoApprovalReason,
    actorId: string,
    now: Date,
    limitPaise: number,
  ): Promise<never> {
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: { ceoApprovalReason: reason, sentToCeoByStaffId: actorId, sentToCeoAt: now },
    });
    await this.auditService.log({
      actorId,
      action: 'refund_sent_to_ceo',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status, ceoApprovalReason: null },
      after: {
        status: payment.status,
        ceoApprovalReason: reason,
        sentToCeoByStaffId: actorId,
        amount: payment.amount,
        financeLimitPaise: limitPaise,
      },
      changedFields: ['ceoApprovalReason', 'sentToCeoByStaffId', 'sentToCeoAt'],
      reason: 'Refund above Finance approval limit sent to the CEO',
    });
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: 'refund_sent_to_ceo',
      message: ceoApprovalMessage(reason, payment.amount, limitPaise, payment.code),
      ceoApprovalReason: reason,
      paymentId: payment.id,
      paymentCode: payment.code,
    });
  }

  private async endGuaranteeAfterRefund(
    target: { rootId: string; placementId: string; rootStatus: string },
    actorId: string,
  ) {
    const now = new Date();
    const closedUpgrades: UpgradeToCancel[] = [];
    await this.prisma.$transaction(async (tx) => {
      const ended = await tx.placement.updateMany({
        where: { id: target.rootId, NOT: { status: 'guarantee_ended' } },
        data: { status: 'guarantee_ended', guaranteeEndedReason: 'refunded' },
      });
      if (target.placementId !== target.rootId) {
        await tx.placement.updateMany({
          where: { id: target.placementId, NOT: { status: 'guarantee_ended' } },
          data: { status: 'guarantee_ended', guaranteeEndedReason: 'refunded' },
        });
      }
      if (ended.count === 1) {
        await recordStatusChange(tx, {
          subjectType: 'placement',
          subjectId: target.rootId,
          fromStatus: target.rootStatus,
          toStatus: 'guarantee_ended',
          changedByStaffId: actorId,
          reason: 'refunded',
        });
      }
      // M6: the guarantee is over, so an open salary-difference request in the chain closes (a payment
      // arriving later is flagged for a refund, never taken).
      // M-C (Fable final check): the same close as PlacementService.cancelUpgrade (cancel-upgrade.ts) —
      // placement locked first, only a row still awaiting payment changes, the candidate is cancelled,
      // the job seeker freed — but the search does not reopen: the guarantee is over.
      const waiting = await tx.placement.findMany({ where: { rootPlacementId: target.rootId, status: 'awaiting_payment', salaryUpgradeDifferencePaise: { not: null } }, select: UPGRADE_TO_CANCEL_SELECT });
      for (const row of waiting) {
        if (await cancelUpgradeInTx(tx, row, { actorId, now, statusReason: 'guarantee_ended_refunded', reopenSearch: false })) closedUpgrades.push(row);
      }
    });
    for (const row of closedUpgrades) {
      await announceUpgradeCancelled(
        {
          audit: this.auditService as unknown as { log: (entry: Record<string, unknown>) => Promise<unknown> },
          notify: this.customerNotifications
            ? async (to, kind) => {
                if (kind === 'replacement_cancelled') await this.customerNotifications!.upgradeCancelled(row);
              }
            : undefined,
          // WhatsApp first, SMS as backup (rev 211).
          sms: (m) => this.messagingService.sendPreferWhatsApp({ template: m.template, subjectType: m.subjectType, subjectId: m.subjectId, relatedType: 'placement', relatedId: m.relatedId, variables: m.variables }),
        },
        row,
        { auditActorId: actorId, automatic: false, reason: 'The guarantee ended with a refund' },
      );
    }
  }

  /** Refunds waiting for the CEO: above Finance's limit, outside the rules, or sent by Finance. */
  async listRefundsWithCeo() {
    return this.prisma.payment.findMany({
      where: { type: 'refund', status: 'pending', ceoApprovalReason: { not: null } },
      orderBy: { sentToCeoAt: 'asc' },
      include: {
        placement: { select: { id: true, code: true, placementFee: true, gstAmount: true, status: true } },
        business: { select: { id: true, code: true, name: true } },
      },
    });
  }

  /** The CEO turns down a refund that was sent to them, with a reason. */
  async rejectRefund(paymentId: string, actorId: string, reason: string, now = new Date()) {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('A reason is required to reject a refund');
    }
    const approver = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (approver?.role !== 'ceo') {
      throw new ForbiddenException('Only the CEO can reject a refund sent for approval');
    }
    const payment = await this.loadPayoutPayment(paymentId);
    if (payment.type !== 'refund' || payment.status !== 'pending') {
      throw new BadRequestException(`Only a pending refund can be rejected. Current status: '${payment.status}'`);
    }
    // R5: the same lock and the same RefundRejection as FN-Refund's Reject, so a
    // rule-based refund the CEO turned down does not come back on the due list.
    const placement = payment.placementId
      ? await this.prisma.placement.findUnique({ where: { id: payment.placementId }, select: { id: true, rootPlacementId: true } })
      : null;
    const rootId = placement ? (placement.rootPlacementId ?? placement.id) : null;
    const lockKey = payment.jobSeekerId ? refundLockKey.jobSeeker(payment.jobSeekerId) : rootId ? refundLockKey.placement(rootId) : `refund:payment:${payment.id}`;
    const rejectionId = await this.prisma.$transaction(async (tx) => {
      await lockSubject(tx, lockKey);
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: 'pending' },
        data: { status: 'rejected' },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException(`Refund ${payment.code} has already been decided`);
      }
      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: payment.id,
        fromStatus: 'pending',
        toStatus: 'rejected',
        changedByStaffId: actorId,
        reason: 'refund_rejected_by_ceo',
        changedAt: now,
      });
      if (!isRuleBasedRefund(payment)) return null;
      if (payment.jobSeekerId) {
        const seeker = await tx.jobSeeker.findUnique({ where: { id: payment.jobSeekerId }, select: { paymentReceivedAt: true } });
        return (await recordRefundRejection(tx, { kind: 'job_seeker', jobSeekerId: payment.jobSeekerId, guaranteeStartedAt: seeker?.paymentReceivedAt ?? null, placementId: null, paymentId: payment.id, amountPaise: payment.amount, reason: reason.trim(), actorId, actorRole: 'ceo', at: now }))?.id ?? null;
      }
      if (rootId) {
        return (await recordRefundRejection(tx, { kind: 'business', jobSeekerId: null, guaranteeStartedAt: null, placementId: rootId, paymentId: payment.id, amountPaise: payment.amount, reason: reason.trim(), actorId, actorRole: 'ceo', at: now }))?.id ?? null;
      }
      return null;
    });
    await this.auditService.log({
      actorId,
      action: 'refund_rejected',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: 'pending' },
      after: {
        status: 'rejected',
        amount: payment.amount,
        ceoApprovalReason: payment.ceoApprovalReason,
        sentToCeoByStaffId: payment.sentToCeoByStaffId,
        rejectionId,
      },
      changedFields: ['status'],
      reason: reason.trim(),
    });
    return this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  }

  async recordPayout(paymentId: string, actorId: string, dto: RecordPayoutDto, now = new Date()) {
    if (!dto.bankUtr || !dto.bankUtr.trim()) {
      throw new BadRequestException('bankUtr is required');
    }
    if (!dto.receiverNameShown || !dto.receiverNameShown.trim()) {
      throw new BadRequestException('receiverNameShown is required');
    }

    const bankUtr = dto.bankUtr.trim();
    const receiverNameShown = dto.receiverNameShown.trim();
    // paidAt is only what Finance says about when the money went. It is kept as a
    // record, but the 48-hour wait is always checked against the server's own time.
    // A date alone ("Paid on", yyyy-mm-dd) is an Indian calendar day (parsePaidOn).
    const paidAtDate = dto.paidAt ? parsePaidOn(dto.paidAt, now, 'paidAt') : now;
    if (paidAtDate.getTime() > now.getTime()) {
      throw new BadRequestException('paidAt cannot be in the future');
    }
    // A closed month never changes: a payout back-dated into one is refused.
    if (this.monthLocks) await this.monthLocks.assertOpenOn(paidAtDate, 'its payouts');
    // A closed bank day would no longer agree with the bank (5 Dec 2026, like salaries).
    await assertBankDayOpen(this.prisma, paidAtDate, 'a payout');

    const payment = await this.loadPayoutPayment(paymentId);

    // 1. Must be approved first
    if (payment.status !== 'approved') {
      throw new BadRequestException(
        `Payment cannot be marked paid without being approved first. Current status: '${payment.status}'`,
      );
    }

    // 2. A UTR is one movement of money: unused anywhere in the books (409 otherwise)
    await assertUtrUnused(this.prisma, bankUtr, { paymentId: payment.id });

    // 3. Resolve payout account
    let ownerType: string;
    let ownerId: string;

    if (payment.type === 'referral_payout') {
      ownerType = 'referral';
      ownerId = payment.referralId || payment.subjectId;
    } else if (payment.type === 'refund') {
      if (payment.jobSeekerId || payment.subjectType === 'job_seeker') {
        ownerType = 'job_seeker';
        ownerId = payment.jobSeekerId || payment.subjectId;
      } else {
        ownerType = 'business';
        if (payment.businessId) {
          ownerId = payment.businessId;
        } else if (payment.placementId) {
          const pl = await this.prisma.placement.findUnique({ where: { id: payment.placementId } });
          ownerId = pl?.businessId || payment.subjectId;
        } else {
          ownerId = payment.subjectId;
        }
      }
    } else {
      ownerType = payment.subjectType;
      ownerId = payment.subjectId;
    }

    let account: PayoutAccount | null = null;
    if (dto.payoutAccountId) {
      account = await this.prisma.payoutAccount.findUnique({
        where: { id: dto.payoutAccountId },
      });
      if (!account || account.ownerType !== ownerType || account.ownerId !== ownerId) {
        throw new BadRequestException(`Specified payout account does not belong to receiver`);
      }
    } else if (payment.payoutAccountId) {
      account = await this.prisma.payoutAccount.findUnique({
        where: { id: payment.payoutAccountId },
      });
    }

    if (!account) {
      account = await this.prisma.payoutAccount.findFirst({
        where: {
          ownerType,
          ownerId,
          status: { not: 'superseded' },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!account) {
      throw new BadRequestException(`Receiver has no payout account on file`);
    }

    if (account.status === 'superseded') {
      throw new BadRequestException(`Payout account has been superseded`);
    }
    if (account.status === 'flagged') {
      throw new BadRequestException(`Payout account is flagged and cannot be paid`);
    }

    // Cooling period check (48-hour wait after payout details change). Counted from
    // when the details changed, against the server's clock — never a caller's paidAt.
    // activeFrom is stamped by the server when the details change (change time + the
    // cooling hours in Settings), so it is the moment the wait ends.
    const waitEndsAt = account.activeFrom;
    if (waitEndsAt.getTime() > now.getTime()) {
      throw new BadRequestException(
        `Payout account is in cooling period (48-hour wait) until ${waitEndsAt.toISOString()}`,
      );
    }
    if (paidAtDate.getTime() < waitEndsAt.getTime()) {
      throw new BadRequestException(
        `paidAt is inside the 48-hour wait after the payout details changed (wait ended ${waitEndsAt.toISOString()})`,
      );
    }

    // 4. Name matching
    const ownerName = account.ownerNameAtEntry;
    const isMatch = matchReceiverName(ownerName, receiverNameShown);

    if (!isMatch) {
      // Raise payout_name_mismatch ReviewFlag to CEO
      await this.reviewFlagService.raise({
        kind: 'payout_name_mismatch',
        subjectType: ownerType,
        subjectId: ownerId,
        details: {
          flaggedByStaffId: actorId,
          severity: 'amber',
          reason: `Receiver name '${receiverNameShown}' does not match account owner '${ownerName}'`,
          notes: `Payment ${payment.code}`,
        },
      });

      await this.auditService.log({
        actorId,
        action: 'payout_name_mismatch',
        entityType: 'payment',
        entityCode: payment.code,
        before: { status: payment.status },
        after: {
          status: payment.status,
          attemptedBankUtr: bankUtr,
          receiverNameShown,
          expectedName: ownerName,
        },
        changedFields: [],
        reason: 'Payout refused: receiver name mismatch',
      });

      throw new BadRequestException(
        `Receiver name '${receiverNameShown}' does not match account owner '${ownerName}'`,
      );
    }

    // 5. Name matched -> mark paid & verify account
    const updated = await this.prisma.$transaction(async (tx) => {
      const claimResult = await tx.payment.updateMany({
        where: { id: payment.id, status: 'approved' },
        data: {
          status: 'succeeded',
          bankUtr,
          payoutAccountId: account.id,
          paidAt: paidAtDate,
          paidByStaffId: actorId,
        },
      });

      if (claimResult.count === 0) {
        throw new BadRequestException('Payment is not approved or has already been paid');
      }

      const p = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });

      await tx.payoutAccount.update({
        where: { id: account.id },
        data: {
          status: 'verified',
          verifiedName: receiverNameShown,
          nameMatches: true,
          validatedAt: paidAtDate,
        },
      });

      await recordStatusChange(tx, {
        subjectType: 'payment',
        subjectId: payment.id,
        fromStatus: payment.status,
        toStatus: 'succeeded',
        changedByStaffId: actorId,
        reason: 'payout_recorded',
      });

      return p;
    }).catch((error: unknown) => {
      if (isUniqueViolation(error)) throw utrUsed(bankUtr);
      throw error;
    });

    await this.auditService.log({
      actorId,
      action: 'payout_recorded',
      entityType: 'payment',
      entityCode: payment.code,
      before: { status: payment.status },
      after: {
        status: 'succeeded',
        bankUtr,
        receiverNameShown,
        paidAt: paidAtDate.toISOString(),
      },
      changedFields: ['status', 'bankUtr', 'payoutAccountId', 'paidAt', 'paidByStaffId'],
      reason: 'Payout recorded by CEO or Finance with verified name',
    });

    // Customer app notification (Agent C): status only.
    await this.customerNotifications?.paymentPaid(payment.id);

    return updated;
  }

  async revealPayoutDetails(paymentId: string, actorId: string, now = new Date()) {
    // Decided 11 Nov: only the CEO and Finance may see the full UPI ID or account
    // number, and every reveal is logged. Checked here as well as on the route, so no
    // other caller of this service can reveal details.
    const revealer = await this.prisma.staff.findUnique({ where: { id: actorId } });
    if (!revealer || !['ceo', 'finance'].includes(revealer.role)) {
      throw new ForbiddenException('Only the CEO or Finance can reveal full payout details');
    }
    const payment = await this.loadPayoutPayment(paymentId);

    if (payment.status !== 'approved') {
      throw new BadRequestException(
        `Payout details can only be revealed for approved payments. Current status: '${payment.status}'`,
      );
    }

    let ownerType: string;
    let ownerId: string;

    if (payment.type === 'referral_payout') {
      ownerType = 'referral';
      ownerId = payment.referralId || payment.subjectId;
    } else if (payment.type === 'refund') {
      if (payment.jobSeekerId || payment.subjectType === 'job_seeker') {
        ownerType = 'job_seeker';
        ownerId = payment.jobSeekerId || payment.subjectId;
      } else {
        ownerType = 'business';
        if (payment.businessId) {
          ownerId = payment.businessId;
        } else if (payment.placementId) {
          const pl = await this.prisma.placement.findUnique({ where: { id: payment.placementId } });
          ownerId = pl?.businessId || payment.subjectId;
        } else {
          ownerId = payment.subjectId;
        }
      }
    } else {
      ownerType = payment.subjectType;
      ownerId = payment.subjectId;
    }

    let account: PayoutAccount | null = null;
    if (payment.payoutAccountId) {
      account = await this.prisma.payoutAccount.findUnique({
        where: { id: payment.payoutAccountId },
      });
    }

    if (!account) {
      account = await this.prisma.payoutAccount.findFirst({
        where: {
          ownerType,
          ownerId,
          status: { not: 'superseded' },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!account) {
      throw new BadRequestException('No payout account found for payment receiver');
    }

    if (account.status === 'superseded') {
      throw new BadRequestException('Payout account has been superseded');
    }
    if (account.status === 'flagged') {
      throw new BadRequestException('Payout account is flagged and cannot be paid');
    }

    if (account.activeFrom.getTime() > now.getTime()) {
      throw new BadRequestException(
        `Payout account is in cooling period (48-hour wait) until ${account.activeFrom.toISOString()}`,
      );
    }

    let upiId: string | undefined;
    let accountNumber: string | undefined;
    let ifsc: string | undefined;

    if (account.method === 'upi') {
      if (!account.upiIdEncrypted) {
        throw new BadRequestException('Payout account has no encrypted UPI ID');
      }
      upiId = decryptPayoutValue(account.upiIdEncrypted);
    } else {
      if (!account.bankAccountEncrypted) {
        throw new BadRequestException('Payout account has no encrypted bank account');
      }
      accountNumber = decryptPayoutValue(account.bankAccountEncrypted);
      ifsc = account.ifsc ?? undefined;
    }

    await this.auditService.log({
      actorId,
      action: 'payout_details_revealed',
      entityType: 'payment',
      entityCode: payment.code,
      before: null,
      after: {
        paymentId: payment.id,
        payoutAccountId: account.id,
        method: account.method,
        maskedValue: account.maskedValue,
        revealedByRole: revealer.role,
      },
      changedFields: [],
      reason: 'Payout details revealed to CEO or Finance for manual disbursement',
    });

    return {
      paymentId: payment.id,
      payoutAccountId: account.id,
      method: account.method,
      maskedValue: account.maskedValue,
      ownerName: account.ownerNameAtEntry,
      upiId,
      accountNumber,
      ifsc,
    };
  }

  async findAll(filters?: PaymentFilterDto) {
    const where: Prisma.PaymentWhereInput = {};

    if (filters?.type) {
      where.type = queryText(filters.type, 'type');
    }

    if (filters?.status) {
      where.status = queryText(filters.status, 'status');
    }

    const from = filters?.fromDate ?? filters?.startDate;
    const to = filters?.toDate ?? filters?.endDate;

    if (from || to) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (from) {
        createdAt.gte = new Date(from);
      }
      if (to) {
        createdAt.lte = new Date(to);
      }
      where.createdAt = createdAt;
    }

    const payments = await this.prisma.payment.findMany({
      where,
      include: {
        jobSeeker: true,
        business: true,
        placement: true,
        referral: true,
        payoutAccount: {
          select: {
            id: true,
            code: true,
            maskedValue: true,
            status: true,
            ownerNameAtEntry: true,
            activeFrom: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const results = await Promise.all(
      payments.map(async (p) => {
        if (p.payoutAccount) {
          return {
            ...p,
            maskedPayoutAccount: p.payoutAccount.maskedValue,
          };
        }
        let ownerType: string | null = null;
        let ownerId: string | null = null;
        if (p.type === 'referral_payout') {
          ownerType = 'referral';
          ownerId = p.referralId;
        } else if (p.type === 'refund') {
          if (p.jobSeekerId) {
            ownerType = 'job_seeker';
            ownerId = p.jobSeekerId;
          } else if (p.businessId) {
            ownerType = 'business';
            ownerId = p.businessId;
          } else if (p.placement?.businessId) {
            ownerType = 'business';
            ownerId = p.placement.businessId;
          }
        }
        if (ownerType && ownerId && this.prisma.payoutAccount?.findFirst) {
          const acc = await this.prisma.payoutAccount.findFirst({
            where: { ownerType, ownerId, status: { not: 'superseded' } },
            orderBy: { createdAt: 'desc' },
            select: { maskedValue: true, status: true, activeFrom: true },
          });
          if (acc) {
            return {
              ...p,
              maskedPayoutAccount: acc.maskedValue,
              payoutAccountStatus: acc.status,
              payoutAccountActiveFrom: acc.activeFrom,
            };
          }
        }
        return {
          ...p,
          maskedPayoutAccount: null,
        };
      }),
    );
    return results;
  }

  async findById(id: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        jobSeeker: true,
        business: true,
        placement: true,
        referral: true,
      },
    });
    if (!payment) {
      throw new NotFoundException(`Payment '${id}' not found`);
    }
    return payment;
  }

  /**
   * True when this ₹499 was asked for because a business's interview waited for the job seeker in the app. An older
   * registration fee keeps its own words on the receipt, because it was paid under its own promise.
   */
  async paidForInterviews(payment: { type: string; jobSeekerId: string | null; createdAt: Date }): Promise<boolean> {
    if (payment.type !== 'activation' || !payment.jobSeekerId) return false;
    const asked = await this.prisma.appMeeting.count({ where: { jobSeekerId: payment.jobSeekerId, seekerAskedAt: { not: null, lte: payment.createdAt } } });
    return asked > 0;
  }

  async simulateMockWebhook(body: Record<string, unknown>) {
    if (!mockPaymentToolsAllowed()) {
      throw new NotFoundException('Cannot simulate webhook: payments are not in mock mode');
    }
    const gatewayReference = String(body.gatewayReference || body.reference || '');
    const status = body.status === 'failed' ? 'failed' : 'succeeded';
    const payment = await this.prisma.payment.findUnique({
      where: { gatewayReference },
    });
    if (!payment) {
      return { received: false, error: 'Payment not found' };
    }
    if (payment.status === 'succeeded') {
      return { received: true, alreadyProcessed: true, paymentId: payment.id };
    }
    if (payment.status === 'failed') {
      if (status === 'succeeded') await this.flagPaidAfterClosed(payment.id, { confirmedBy: 'gateway', gatewayReference });
      return { received: true, alreadyFailed: true, paymentId: payment.id };
    }
    if (status === 'failed') {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'failed' },
      });
      return { received: true, status: 'failed', paymentId: payment.id };
    }
    const result = await this.onPaymentSucceeded(payment.id, {
      confirmedAt: new Date(),
      confirmedBy: 'gateway',
    });
    return {
      received: true,
      status: 'succeeded',
      paymentId: payment.id,
      alreadyProcessed: result.alreadyProcessed,
    };
  }
}
