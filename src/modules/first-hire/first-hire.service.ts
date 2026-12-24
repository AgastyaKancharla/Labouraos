import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { formatINR } from '../../common/money/money';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { UpiCollectionService, buildUpiQr } from '../payment/upi-collection.service';
import { PaymentSucceededHooks } from '../payment/payment-succeeded-hooks';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { MessagingService } from '../message/messaging.service';
import { receiptLink } from '../payment/receipt-link';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { IdService } from '../../common/id/id.service';
import {
  FIRST_HIRE_PAYMENT_TYPE,
  FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
  OUTSIDE_PAYMENT_METHODS,
  firstHireBalanceInvoice,
  firstHirePaidOutsideAmount,
  paidOutsideGstPercent,
  firstHireRequestAmount,
  isOutsidePaymentMethod,
  splitFirstHireCredit,
  FIRST_HIRE_UPGRADE_STATUSES,
  GUARANTEE_UPGRADE_PAYMENT_TYPE,
  guaranteeUpgradeDue,
  isFirstHirePlan,
  agreementAsksFirstHirePayment,
  normaliseFirstHirePlan,
  upfrontFirstHireDue,
} from './first-hire.rules';
import { feePlanAtSelectionOn, FEE_PLAN_AT_SELECTION_OFF_MESSAGE } from './fee-plan-switch';

const PAID = ['succeeded', 'completed'];
const DAY_MS = 24 * 60 * 60 * 1000;

type Actor = { id: string; role: string };

/**
 * A business's first hire (owner, 1 Dec 2026; rules in first-hire.rules.ts): the plan the
 * business picked (₹499 by default, or 15% with the guarantee), the ₹499 paid right after signing,
 * and a ₹499 first hire moving to the guarantee while the worker is still in the job.
 */
@Injectable()
export class FirstHireService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly upi: UpiCollectionService,
    hooks: PaymentSucceededHooks,
    private readonly flags: ReviewFlagService,
    private readonly messaging: MessagingService,
    private readonly ids: IdService,
  ) {
    hooks.on(FIRST_HIRE_PAYMENT_TYPE, (paymentId, at) => this.onFirstHirePaid(paymentId, at));
    hooks.on(GUARANTEE_UPGRADE_PAYMENT_TYPE, (paymentId, at) => this.onUpgradePaid(paymentId, at));
  }

  private async business(ref: string) {
    const business = await this.prisma.business.findFirst({
      where: ref.startsWith('BZ-') ? { code: ref } : { id: ref },
      select: {
        id: true, code: true, city: true, name: true, firstHirePlan: true, firstHireRequired: true,
        firstHirePaidAt: true, firstHirePaidOutside: true, firstHirePlanChangedAt: true, firstHireFeePaise: true,
      },
    });
    if (!business) throw new NotFoundException(`Business '${ref}' not found`);
    return business;
  }

  /**
   * Who may send the ₹499 or the guarantee request: a call agent for any business (like a
   * vacancy confirmation link, by phone), a field agent only for his own account (or a lead he
   * created that is still waiting for its visit), the CEO for any.
   */
  private async assertMaySend(businessId: string, actor: Actor): Promise<void> {
    if (actor.role !== 'field_agent') return;
    const b = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { accountAgentId: true, leadCreatedByStaffId: true, verificationStatus: true },
    });
    if (!b) throw new NotFoundException('Business not found');
    if (b.accountAgentId === actor.id) return;
    if (b.leadCreatedByStaffId === actor.id && ['lead', 'pending_visit'].includes(b.verificationStatus ?? '')) return;
    throw new ForbiddenException('Only the account agent sends this request from Laboura Field');
  }

  /**
   * 21 Dec 2026 (business scenario test): another business at the same address (an open duplicate flag marked
   * `holdsFirstHire`, BusinessAutoCheckService) holds the ₹499 first hire until a Team Lead resolves or dismisses
   * the flag. Only the ₹499 price waits: the 15% plans stay open, since there the ₹499 is only part of the 15%.
   */
  private async firstHireHeld(businessId: string): Promise<boolean> {
    const flags = await this.prisma.reviewFlag.findMany({
      where: { kind: 'duplicate_business', subjectType: 'business', subjectId: businessId, status: 'open' },
      select: { details: true },
    });
    return flags.some((f) => Boolean(f.details && typeof f.details === 'object' && (f.details as Record<string, unknown>).holdsFirstHire === true));
  }

  /** The business's first hire: the first placement that was not cancelled. */
  private firstPlacement(businessId: string) {
    return this.prisma.placement.findFirst({
      where: { businessId, status: { not: 'cancelled' }, replacementNumber: 0 },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, code: true, status: true, firstHirePlan: true, firstHireCreditPaise: true, firstHireUpgradedAt: true,
        agreedSalary: true, feePercentAtCreation: true, gstPercentAtCreation: true, joinedDate: true, selectedAt: true,
      },
    });
  }

  private upiFor(payment: { code: string; upiReference: string | null; expectedAmountPaise: number | null } | null) {
    if (!payment?.upiReference || payment.expectedAmountPaise === null) return null;
    try {
      const uri = this.upi.upiUriFor({ code: payment.code, upiReference: payment.upiReference, expectedAmountPaise: payment.expectedAmountPaise });
      return { upiUri: uri, qrSvg: buildUpiQr(uri).svg };
    } catch {
      return null;
    }
  }

  /** What every screen shows about the first hire. Managers get it with the money stripped. */
  async status(ref: string, now: Date = new Date()) {
    const business = await this.business(ref);
    const policy = await this.pricing.current();
    const [payment, first, agreement] = await Promise.all([
      this.prisma.payment.findFirst({
        where: { businessId: business.id, type: FIRST_HIRE_PAYMENT_TYPE, status: { notIn: ['failed', 'rejected'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, code: true, status: true, amount: true, expectedAmountPaise: true, upiReference: true, confirmedAt: true },
      }),
      this.firstPlacement(business.id),
      this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { version: true, signedAt: true, feePercent: true, gstPercent: true } }),
    ]);
    const paid = Boolean(business.firstHirePaidAt);
    const held = !paid && !first && await this.firstHireHeld(business.id);
    const upgradePayment = first
      ? await this.prisma.payment.findFirst({
        where: { placementId: first.id, type: GUARANTEE_UPGRADE_PAYMENT_TYPE, status: { notIn: ['failed', 'rejected'] } },
        orderBy: { createdAt: 'desc' },
        select: { code: true, status: true, expectedAmountPaise: true, upiReference: true },
      })
      : null;
    const upgrade = first ? this.upgradeCheck(first, policy.replacementWindowDays, now) : null;
    const due = first && first.firstHirePlan === 'starter'
      ? guaranteeUpgradeDue({
        salaryPaise: first.agreedSalary,
        feePercent: first.feePercentAtCreation ?? policy.placementFeePercent,
        gstPercent: first.gstPercentAtCreation ?? policy.gstPercent,
        creditPaise: first.firstHireCreditPaise,
      })
      : null;
    const refundAfter = business.firstHirePaidAt && !business.firstHirePaidOutside
      ? new Date(business.firstHirePaidAt.getTime() + policy.firstHireRefundDays * DAY_MS)
      : null;
    return {
      businessId: business.id,
      businessCode: business.code,
      required: business.firstHireRequired,
      agreementSigned: Boolean(agreement),
      agreementVersion: agreement?.version ?? null,
      plan: normaliseFirstHirePlan(first?.firstHirePlan ?? business.firstHirePlan),
      /** Owner, 20 Dec 2026: false on the "15% at selection" plan: no ₹499 is asked before candidates (see upfrontFirstHireDue). */
      upfrontDue: upfrontFirstHireDue(business),
      planLocked: Boolean(first),
      /** 21 Dec 2026: another business at the same address: the ₹499 plan waits for a Team Lead's check (15% stays open). */
      heldForReview: held,
      // Owner, 18 Dec 2026: ₹499 is an option, never a silent default: true only once a plan was picked on purpose.
      planChosen: Boolean(first) || Boolean(business.firstHirePlanChangedAt),
      firstHireFeePaise: business.firstHireFeePaise ?? policy.firstHireFeePaise,
      laterHireFeePercent: agreement?.feePercent ?? policy.placementFeePercent,
      gstPercent: agreement?.gstPercent ?? policy.gstPercent,
      paid,
      paidAt: business.firstHirePaidAt,
      paidOutside: business.firstHirePaidOutside,
      payment: payment
        ? {
          code: payment.code,
          status: payment.status,
          amountPaise: payment.expectedAmountPaise ?? payment.amount,
          ...(payment.status === 'pending' ? this.upiFor(payment) ?? {} : {}),
        }
        : null,
      refund: {
        days: policy.firstHireRefundDays,
        turnDowns: policy.firstHireRefundTurnDowns,
        after: refundAfter,
      },
      firstPlacement: first
        ? {
          code: first.code,
          status: first.status,
          plan: first.firstHirePlan,
          upgradedAt: first.firstHireUpgradedAt,
          canUpgrade: upgrade?.ok ?? false,
          cannotUpgradeReason: upgrade && !upgrade.ok ? upgrade.reason : null,
          upgradeDuePaise: due?.dueNow ?? null,
          upgradePayment: upgradePayment
            ? {
              code: upgradePayment.code,
              status: upgradePayment.status,
              amountPaise: upgradePayment.expectedAmountPaise,
              ...(upgradePayment.status === 'pending' ? this.upiFor(upgradePayment) ?? {} : {}),
            }
            : null,
        }
        : null,
    };
  }

  private upgradeCheck(
    first: { status: string; firstHirePlan: string | null; joinedDate: Date | null },
    windowDays: number,
    now: Date,
  ): { ok: true } | { ok: false; reason: string } {
    if (first.firstHirePlan !== 'starter') return { ok: false, reason: 'This first hire already has the guarantee' };
    if (!(FIRST_HIRE_UPGRADE_STATUSES as readonly string[]).includes(first.status)) {
      return { ok: false, reason: 'The worker is no longer in the job: the next person is a second hire at the usual fee' };
    }
    if (first.joinedDate && now.getTime() - first.joinedDate.getTime() > windowDays * DAY_MS) {
      return { ok: false, reason: `The ${windowDays}-day guarantee time from the joining date has passed` };
    }
    return { ok: true };
  }

  /**
   * ₹499, 15% (₹499 now) or 15% at selection (nothing now), chosen before the first person is selected (later: the
   * upgrade). The third plan is the agent's alone (owner, 20 Dec 2026): refused for the customer app, and while the
   * FEE_PLAN_AT_SELECTION server switch is off (21 Dec 2026). Switching either way before the first selection is allowed.
   */
  async choosePlan(ref: string, plan: unknown, actor: Actor, now: Date = new Date()) {
    if (!isFirstHirePlan(plan)) throw new BadRequestException("plan must be 'starter' (₹499), 'guarantee' (15%, ₹499 now) or 'full_at_selection' (15% at selection, nothing now)");
    if (plan === 'full_at_selection') {
      if (actor.role === 'customer') throw new ConflictException('Your Laboura agent sets this plan');
      if (!feePlanAtSelectionOn()) throw new ConflictException(FEE_PLAN_AT_SELECTION_OFF_MESSAGE);
    }
    const business = await this.business(ref);
    if (plan === 'starter' && !business.firstHirePaidAt && await this.firstHireHeld(business.id)) throw this.heldError(business.firstHireFeePaise);
    const first = await this.firstPlacement(business.id);
    if (first) {
      throw new ConflictException('The first person is already selected: a ₹499 first hire can move to 15% with "Add the guarantee"');
    }
    // Owner, 18 Dec 2026: picking ₹499 (the default) on purpose counts as a choice too, so it is always stamped.
    {
      await this.prisma.business.update({ where: { id: business.id }, data: { firstHirePlan: plan, firstHirePlanChangedAt: now } });
      await this.audit.log({
        action: 'business.first_hire_plan_chosen', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
        before: { firstHirePlan: business.firstHirePlan }, after: { firstHirePlan: plan },
      });
    }
    return this.status(business.id, now);
  }

  /** The signed agreement and the request amount for a business that is asked the ₹499; refuses any other. */
  private async firstHireRequestFor(business: Awaited<ReturnType<FirstHireService['business']>>) {
    if (business.firstHirePaidAt) throw new ConflictException('The ₹499 first-hire payment is already paid');
    // Owner, 20 Dec 2026: on "15% at selection" nothing is paid now; the fee is asked automatically at selection.
    if (business.firstHirePlan === 'full_at_selection') {
      throw codedError(HttpStatus.CONFLICT, 'NO_UPFRONT_PAYMENT', 'On the 15% at selection plan nothing is paid now: the fee is asked automatically when a person is selected.');
    }
    const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { id: true, version: true, gstPercent: true } });
    if (!agreement) throw new BadRequestException('The owner signs the agreement first, then pays the ₹499');
    if (normaliseFirstHirePlan(business.firstHirePlan) === 'starter' && await this.firstHireHeld(business.id)) throw this.heldError(business.firstHireFeePaise);
    // Only a business that accepted the ₹499 (agreement 1.3 or later) is asked for it.
    if (!business.firstHireRequired || !agreementAsksFirstHirePayment(agreement.version)) {
      throw new ConflictException('This business signed an earlier agreement: the ₹499 first hire is not asked. It applies once the owner signs the current agreement.');
    }
    const policy = await this.pricing.current();
    // The ₹499 plus GST at the agreement's rate: 0 until Laboura is GST-registered (owner, 4 Dec 2026).
    return firstHireRequestAmount(business.firstHireFeePaise ?? policy.firstHireFeePaise, agreement.gstPercent ?? policy.gstPercent).amountPaise;
  }

  private heldError(firstHireFeePaise: number | null) {
    const amount = firstHireFeePaise ? formatINR(firstHireFeePaise) : 'the first-hire';
    return codedError(
      HttpStatus.CONFLICT,
      'FIRST_HIRE_HELD_FOR_REVIEW',
      `Another business is registered at this address, so a Laboura Team Lead checks it before the ${amount} first hire. The 15% plan with the guarantee can be chosen now.`,
    );
  }

  /** The ₹499 request, sent to the owner (WhatsApp first, SMS as backup), once the agreement is signed. */
  /**
   * `recipientPhone` (owner, 21 Dec 2026, "send to another number"): this one message goes to that number instead of the
   * owner's usual one; nothing on the business changes and every check above is the same.
   */
  async requestPayment(ref: string, actor: Actor, channel?: 'whatsapp' | 'sms', now: Date = new Date(), recipientPhone?: string) {
    const business = await this.business(ref);
    await this.assertMaySend(business.id, actor);
    const amountPaise = await this.firstHireRequestFor(business);
    const request = await this.upi.createRequest({
      type: FIRST_HIRE_PAYMENT_TYPE,
      subjectType: 'business',
      subjectId: business.id,
      amountPaise,
      city: business.city,
      businessId: business.id,
      notifySubjectType: 'business',
      notifySubjectId: business.id,
      notifyChannel: channel,
      ...(recipientPhone ? { notifyRecipientPhone: recipientPhone } : {}),
    });
    await this.audit.log({
      action: 'business.first_hire_payment_requested', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
      after: { paymentCode: request.paymentCode, amountPaise: request.amountPaise, sentBy: request.sentBy },
    });
    return {
      sentBy: request.sentBy,
      paymentCode: request.paymentCode,
      amountPaise: request.amountPaise,
      upiUri: request.upiUri,
      qrSvg: buildUpiQr(request.upiUri).svg,
      status: await this.status(business.id, now),
    };
  }

  /**
   * "Copy link" beside "Send the 499 link" (23 Dec 2026): the same request, amount and link, sent to nobody. The agent pastes
   * the text into the owner's WhatsApp chat. Same checks as sending; audited.
   */
  async copyPaymentLink(ref: string, actor: Actor) {
    const business = await this.business(ref);
    await this.assertMaySend(business.id, actor);
    const amountPaise = await this.firstHireRequestFor(business);
    const request = await this.upi.createRequest({
      type: FIRST_HIRE_PAYMENT_TYPE,
      subjectType: 'business',
      subjectId: business.id,
      amountPaise,
      city: business.city,
      businessId: business.id,
      noSend: true,
    });
    await this.audit.log({
      action: 'business.link_copied', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
      after: { kind: 'first_hire_payment', paymentCode: request.paymentCode }, reason: 'Copy link to paste in the chat',
    });
    return { link: request.paymentLink, text: request.text!, amountPaise: request.amountPaise };
  }

  /**
   * One-link onboarding (16 Dec 2026): the same ₹499 request (same payment row, amount, GST rule and UPI link),
   * made for the owner's own page and not sent as a message: his page shows the amount, the pay button and the QR.
   * Opened with his agreement link, so no staff actor; the audit row names the journey.
   */
  async requestPaymentOnJourney(businessId: string, linkId: string) {
    const business = await this.business(businessId);
    const amountPaise = await this.firstHireRequestFor(business);
    const request = await this.upi.createRequest({
      type: FIRST_HIRE_PAYMENT_TYPE,
      subjectType: 'business',
      subjectId: business.id,
      amountPaise,
      city: business.city,
      businessId: business.id,
    });
    await this.audit.log({
      action: 'business.first_hire_payment_requested', entityType: 'Business', entityCode: business.code, actorId: SYSTEM_ACTOR_ID, city: business.city,
      after: { paymentCode: request.paymentCode, amountPaise: request.amountPaise, onJourneyLinkId: linkId },
      reason: 'The owner opened the ₹499 step on his agreement link',
    });
    return {
      paymentCode: request.paymentCode,
      amountPaise: request.amountPaise,
      upiUri: request.upiUri,
      paymentLink: request.paymentLink,
      payeeName: request.payeeName,
      upiReference: request.upiReference,
      qrSvg: buildUpiQr(request.upiUri).svg,
    };
  }

  /**
   * Finance or the CEO: the ₹499 was paid outside the app (cash, a direct UPI or bank transfer —
   * owner decision: JP Nagar shops). Owner, 4 Dec 2026: it is recorded as a payment like an in-app
   * one (with how it was paid), so it reaches revenue, the P&L, the books and the CEO totals, with
   * its own invoice. Counted once: refused when a ₹499 is already paid or recorded, and any ₹499
   * request still open is closed in the same transaction (money that still arrives on it is
   * flagged for a refund, C1, never counted).
   */
  async recordPaidOutside(ref: string, body: { note?: unknown; method?: unknown }, actor: Actor, now: Date = new Date()) {
    if (!['finance', 'ceo'].includes(actor.role)) throw new ForbiddenException('Only Finance or the CEO records a payment made outside the software');
    const note = typeof body?.note === 'string' ? body.note.trim() : '';
    if (note.length < 3) throw new BadRequestException('Say how and when the ₹499 was paid (for example "cash to Sanket, 26 Nov")');
    if (body?.method !== undefined && body.method !== null && body.method !== '' && !isOutsidePaymentMethod(body.method)) {
      throw new BadRequestException(`method is one of ${OUTSIDE_PAYMENT_METHODS.join(', ')}`);
    }
    const method = isOutsidePaymentMethod(body?.method) ? body.method : 'other';
    const business = await this.business(ref);
    if (business.firstHirePaidAt) throw new ConflictException('The ₹499 first-hire payment is already recorded');
    const policy = await this.pricing.current();
    const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { gstPercent: true } });
    const feePaise = business.firstHireFeePaise ?? policy.firstHireFeePaise;
    // C2-30: the payment equals the ₹499 received; any GST is inside it, never added on top.
    // GST only once Laboura is GST-registered (Settings rate above 0), then at the agreement's rate.
    const amount = firstHirePaidOutsideAmount(feePaise, paidOutsideGstPercent(policy.gstPercent, agreement?.gstPercent));
    const [paymentCode, invoiceCode] = [await this.ids.generateCode('payment'), await this.ids.generateCode('invoice')];
    // One transaction: the business is marked paid, the payment is recorded and any ₹499 request
    // still open is closed, so the owner cannot pay twice.
    const recorded = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.business.updateMany({
        where: { id: business.id, firstHirePaidAt: null },
        // A business on the earlier agreement that paid ₹499 outside is on the ₹499 first hire from now on.
        data: { firstHirePaidAt: now, firstHirePaidOutside: true, firstHireRequired: true, firstHireFeePaise: feePaise },
      });
      if (claimed.count !== 1) throw new ConflictException('The ₹499 first-hire payment is already recorded');
      const open = await tx.payment.findMany({ where: { businessId: business.id, type: FIRST_HIRE_PAYMENT_TYPE, status: 'pending' }, select: { id: true } });
      if (open.length) {
        await tx.payment.updateMany({ where: { id: { in: open.map((p) => p.id) }, status: 'pending' }, data: { status: 'failed' } });
        for (const p of open) {
          await recordStatusChange(tx, { subjectType: 'payment', subjectId: p.id, fromStatus: 'pending', toStatus: 'failed', changedByStaffId: actor.id, reason: 'first_hire_paid_outside', changedAt: now });
        }
      }
      const payment = await tx.payment.create({
        data: {
          code: paymentCode,
          city: business.city,
          type: FIRST_HIRE_PAYMENT_TYPE,
          amount: amount.amountPaise,
          expectedAmountPaise: amount.amountPaise,
          status: 'succeeded',
          method,
          subjectType: 'business',
          subjectId: business.id,
          businessId: business.id,
          confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
          confirmedByStaffId: actor.id,
          confirmedAt: now,
          paidAt: now,
          approvalNote: note,
          invoiceCode,
          invoiceFeePaise: amount.feePaise,
          invoiceGstPaise: amount.gstPaise,
        },
      });
      await recordStatusChange(tx, { subjectType: 'payment', subjectId: payment.id, fromStatus: null, toStatus: 'succeeded', changedByStaffId: actor.id, reason: 'first_hire_paid_outside', changedAt: now });
      return payment;
    });
    await this.audit.log({
      action: 'business.first_hire_paid_outside', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
      before: { firstHirePaidAt: null },
      after: { firstHirePaidAt: now.toISOString(), paidOutside: true, paymentCode: recorded.code, invoiceCode, amountPaise: recorded.amount, method, note },
    });
    return this.status(business.id, now);
  }

  /**
   * The invoice issued on a first-hire payment (owner, 4 Dec 2026): the ₹499, or a guarantee added
   * later, dated in the month paid. Once only (a repeated confirmation finds it issued).
   */
  private async issuePaymentInvoice(paymentId: string, invoice: { feePaise: number; gstPaise: number }): Promise<void> {
    const current = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { invoiceCode: true } });
    if (!current || current.invoiceCode) return;
    const invoiceCode = await this.ids.generateCode('invoice');
    await this.prisma.payment.updateMany({
      where: { id: paymentId, invoiceCode: null },
      data: { invoiceCode, invoiceFeePaise: invoice.feePaise, invoiceGstPaise: invoice.gstPaise },
    });
  }

  /** The ₹499 request reached the bank (PaymentService.onPaymentSucceeded). */
  async onFirstHirePaid(paymentId: string, confirmedAt: Date): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { type: true, businessId: true, status: true, code: true, amount: true } });
    if (!payment || payment.type !== FIRST_HIRE_PAYMENT_TYPE || !payment.businessId || !PAID.includes(payment.status)) return;
    // Its own invoice in the month paid: the ₹499 fee and the GST on it (owner, 4 Dec 2026).
    const agreed = await this.prisma.business.findUnique({ where: { id: payment.businessId }, select: { firstHireFeePaise: true } });
    await this.issuePaymentInvoice(paymentId, splitFirstHireCredit(payment.amount, agreed?.firstHireFeePaise));
    const updated = await this.prisma.business.updateMany({
      where: { id: payment.businessId, firstHirePaidAt: null },
      data: { firstHirePaidAt: confirmedAt },
    });
    if (updated.count === 1) {
      const business = await this.prisma.business.findUnique({ where: { id: payment.businessId }, select: { code: true, city: true } });
      const actorId = await this.systemActorId();
      if (actorId && business) {
        await this.audit.log({
          action: 'business.first_hire_paid', entityType: 'Business', entityCode: business.code, actorId, city: business.city,
          after: { firstHirePaidAt: confirmedAt.toISOString(), paymentCode: payment.code },
        });
      }
      await this.sendReceipt(payment.businessId, paymentId);
    }
  }

  /**
   * Item 24 (3 Dec 2026): the business gets a receipt for its ₹499 and for the guarantee upgrade,
   * the same `payment_receipt` message as a job seeker (WhatsApp first, SMS as backup). Sent once:
   * the callers send it only on the change that marks the payment, so a repeated bank
   * confirmation sends nothing. A failed send never undoes the payment.
   */
  private async sendReceipt(businessId: string, paymentId: string): Promise<void> {
    try {
      await this.messaging.sendPreferWhatsApp({
        template: 'payment_receipt', subjectType: 'business', subjectId: businessId,
        relatedType: 'payment', relatedId: paymentId, contactAttempt: false,
        variables: { link: receiptLink(paymentId) },
      });
    } catch {
      // Recorded by the messaging service; Finance can resend the receipt link from the payment.
    }
  }

  /** A ₹499 first hire moves to the guarantee: 15% + GST less the ₹499, while the worker is still in the job. */
  async requestUpgrade(placementRef: string, actor: Actor, channel?: 'whatsapp' | 'sms', now: Date = new Date()) {
    const placement = await this.prisma.placement.findFirst({
      where: placementRef.startsWith('PL-') ? { code: placementRef } : { id: placementRef },
      select: {
        id: true, code: true, city: true, businessId: true, status: true, firstHirePlan: true, firstHireCreditPaise: true,
        agreedSalary: true, feePercentAtCreation: true, gstPercentAtCreation: true, joinedDate: true,
      },
    });
    if (!placement) throw new NotFoundException(`Placement '${placementRef}' not found`);
    await this.assertMaySend(placement.businessId, actor);
    const policy = await this.pricing.current();
    const check = this.upgradeCheck(placement, policy.replacementWindowDays, now);
    if (!check.ok) throw new ConflictException(check.reason);
    const due = guaranteeUpgradeDue({
      salaryPaise: placement.agreedSalary,
      feePercent: placement.feePercentAtCreation ?? policy.placementFeePercent,
      gstPercent: placement.gstPercentAtCreation ?? policy.gstPercent,
      creditPaise: placement.firstHireCreditPaise,
    });
    if (due.dueNow <= 0) {
      await this.markUpgraded(placement.id, now, actor.id);
      return this.status(placement.businessId, now);
    }
    const request = await this.upi.createRequest({
      type: GUARANTEE_UPGRADE_PAYMENT_TYPE,
      subjectType: 'placement',
      subjectId: placement.id,
      amountPaise: due.dueNow,
      city: placement.city,
      businessId: placement.businessId,
      placementId: placement.id,
      notifySubjectType: 'business',
      notifySubjectId: placement.businessId,
      notifyChannel: channel,
    });
    await this.audit.log({
      action: 'placement.guarantee_upgrade_requested', entityType: 'Placement', entityCode: placement.code, actorId: actor.id, city: placement.city,
      after: { paymentCode: request.paymentCode, amountPaise: request.amountPaise, sentBy: request.sentBy },
    });
    return this.status(placement.businessId, now);
  }

  /** "Copy link" beside "Send upgrade link" (23 Dec 2026): the same request and link as requestUpgrade, sent to nobody; audited. */
  async copyUpgradeLink(placementRef: string, actor: Actor, now: Date = new Date()) {
    const placement = await this.prisma.placement.findFirst({
      where: placementRef.startsWith('PL-') ? { code: placementRef } : { id: placementRef },
      select: {
        id: true, code: true, city: true, businessId: true, status: true, firstHirePlan: true, firstHireCreditPaise: true,
        agreedSalary: true, feePercentAtCreation: true, gstPercentAtCreation: true, joinedDate: true,
      },
    });
    if (!placement) throw new NotFoundException(`Placement '${placementRef}' not found`);
    await this.assertMaySend(placement.businessId, actor);
    const policy = await this.pricing.current();
    const check = this.upgradeCheck(placement, policy.replacementWindowDays, now);
    if (!check.ok) throw new ConflictException(check.reason);
    const due = guaranteeUpgradeDue({
      salaryPaise: placement.agreedSalary,
      feePercent: placement.feePercentAtCreation ?? policy.placementFeePercent,
      gstPercent: placement.gstPercentAtCreation ?? policy.gstPercent,
      creditPaise: placement.firstHireCreditPaise,
    });
    if (due.dueNow <= 0) throw new ConflictException('Nothing is due for the guarantee: no link is needed.');
    const request = await this.upi.createRequest({
      type: GUARANTEE_UPGRADE_PAYMENT_TYPE,
      subjectType: 'placement',
      subjectId: placement.id,
      amountPaise: due.dueNow,
      city: placement.city,
      businessId: placement.businessId,
      placementId: placement.id,
      noSend: true,
    });
    await this.audit.log({
      action: 'placement.link_copied', entityType: 'Placement', entityCode: placement.code, actorId: actor.id, city: placement.city,
      after: { kind: 'guarantee_upgrade', paymentCode: request.paymentCode }, reason: 'Copy link to paste in the chat',
    });
    return { link: request.paymentLink, text: request.text!, amountPaise: request.amountPaise };
  }

  /** The upgrade was paid (PaymentService.onPaymentSucceeded). */
  async onUpgradePaid(paymentId: string, confirmedAt: Date): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { type: true, placementId: true, businessId: true, status: true, amount: true, invoiceCode: true } });
    if (!payment || payment.type !== GUARANTEE_UPGRADE_PAYMENT_TYPE || !payment.placementId || !PAID.includes(payment.status)) return;
    const added = await this.markUpgraded(payment.placementId, confirmedAt, null);
    if (added === 'added' || (added === 'already' && !payment.invoiceCode && !(await this.otherUpgradeInvoiced(payment.placementId, paymentId)))) {
      // Owner, 4 Dec 2026: the guarantee is its own invoice, dated in the month paid; the first
      // placement's invoice (or the ₹499's) is never rewritten.
      const placement = await this.prisma.placement.findUnique({
        where: { id: payment.placementId },
        select: { placementFee: true, gstAmount: true, firstHireCreditPaise: true, firstHirePlan: true, gstPercentAtCreation: true, business: { select: { firstHireFeePaise: true } } },
      });
      if (placement?.firstHirePlan === 'guarantee') {
        await this.issuePaymentInvoice(paymentId, firstHireBalanceInvoice({
          placementFee: placement.placementFee, gstAmount: placement.gstAmount, creditPaise: placement.firstHireCreditPaise,
          firstHireFeePaise: placement.business.firstHireFeePaise, amountPaise: payment.amount, gstPercent: placement.gstPercentAtCreation ?? 0,
        }));
      }
    }
    if (added === 'added' && payment.businessId) await this.sendReceipt(payment.businessId, paymentId);
    if (added === 'not_eligible') {
      // Paid after the worker left (or after the window): the guarantee is not added and the money
      // is never swallowed — Finance and the CEO get a payment_mismatch flag to refund it (C1).
      const open = await this.prisma.reviewFlag.findFirst({ where: { kind: 'payment_mismatch', subjectType: 'payment', subjectId: paymentId, status: 'open' }, select: { id: true } });
      if (!open) {
        const row = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { code: true, type: true, amount: true, placement: { select: { code: true } } } });
        await this.flags.raise({
          kind: 'payment_mismatch',
          subjectType: 'payment',
          subjectId: paymentId,
          details: { reason: 'guarantee_paid_after_worker_left', paymentCode: row?.code ?? null, paymentType: row?.type ?? null, amountPaise: row?.amount ?? null, placementCode: row?.placement?.code ?? null },
        });
      }
    }
  }

  private async markUpgraded(placementId: string, at: Date, actorId: string | null): Promise<'added' | 'already' | 'not_eligible'> {
    const policy = await this.pricing.current();
    const placement = await this.prisma.placement.findUnique({
      where: { id: placementId },
      select: { id: true, code: true, city: true, businessId: true, firstHirePlan: true, agreedSalary: true, feePercentAtCreation: true, gstPercentAtCreation: true, firstHireCreditPaise: true, status: true, joinedDate: true },
    });
    if (!placement || placement.firstHirePlan !== 'starter') return 'already';
    // Checked again when the money lands: the worker must still be in the job, inside the window.
    if (!this.upgradeCheck(placement, policy.replacementWindowDays, at).ok) return 'not_eligible';
    const due = guaranteeUpgradeDue({
      salaryPaise: placement.agreedSalary,
      feePercent: placement.feePercentAtCreation ?? policy.placementFeePercent,
      gstPercent: placement.gstPercentAtCreation ?? policy.gstPercent,
      creditPaise: placement.firstHireCreditPaise,
    });
    let added = true;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.placement.updateMany({
        where: { id: placement.id, firstHirePlan: 'starter', status: { in: [...FIRST_HIRE_UPGRADE_STATUSES] } },
        data: { firstHirePlan: 'guarantee', firstHireUpgradedAt: at, placementFee: due.placementFee, gstAmount: due.gstAmount },
      });
      if (claimed.count !== 1) {
        added = false;
        return;
      }
      await tx.business.update({ where: { id: placement.businessId }, data: { firstHirePlan: 'guarantee', firstHirePlanChangedAt: at } });
      await recordStatusChange(tx, {
        subjectType: 'placement', subjectId: placement.id, fromStatus: placement.status, toStatus: placement.status,
        changedByStaffId: actorId, changedAt: at, reason: 'first_hire_guarantee_added',
      });
    });
    if (!added) {
      // Another delivery added it a moment earlier: nothing to flag.
      const now_ = await this.prisma.placement.findUnique({ where: { id: placement.id }, select: { firstHirePlan: true } });
      return now_?.firstHirePlan === 'guarantee' ? 'already' : 'not_eligible';
    }
    const auditActor = actorId ?? (await this.systemActorId());
    if (auditActor) {
      await this.audit.log({
        action: 'placement.guarantee_added', entityType: 'Placement', entityCode: placement.code, actorId: auditActor, city: placement.city,
        before: { firstHirePlan: 'starter' }, after: { firstHirePlan: 'guarantee', placementFee: due.placementFee, gstAmount: due.gstAmount },
      });
    }
    return 'added';
  }

  /** Whether another guarantee payment on this placement already carries the guarantee's invoice. */
  private async otherUpgradeInvoiced(placementId: string, paymentId: string): Promise<boolean> {
    const other = await this.prisma.payment.findFirst({ where: { placementId, type: GUARANTEE_UPGRADE_PAYMENT_TYPE, id: { not: paymentId }, invoiceCode: { not: null } }, select: { id: true } });
    return Boolean(other);
  }

  /** A bank confirmation or a job: the System, never the first CEO account (CEO check 5 Dec 2026). */
  private async systemActorId(): Promise<string | null> {
    return SYSTEM_ACTOR_ID;
  }
}
