import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { UpiCollectionService, buildUpiQr } from '../payment/upi-collection.service';
import { PaymentSucceededHooks } from '../payment/payment-succeeded-hooks';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { MessagingService } from '../message/messaging.service';
import { receiptLink } from '../payment/receipt-link';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import {
  FIRST_HIRE_PAYMENT_TYPE,
  FIRST_HIRE_UPGRADE_STATUSES,
  GUARANTEE_UPGRADE_PAYMENT_TYPE,
  FirstHirePlan,
  guaranteeUpgradeDue,
  isFirstHirePlan,
  agreementAsksFirstHirePayment,
} from './first-hire.rules';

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
      plan: (first?.firstHirePlan ?? business.firstHirePlan) as FirstHirePlan,
      planLocked: Boolean(first),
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

  /** ₹499 or 15%, chosen before the first person is selected (later: the upgrade). */
  async choosePlan(ref: string, plan: unknown, actor: Actor, now: Date = new Date()) {
    if (!isFirstHirePlan(plan)) throw new BadRequestException("plan must be 'starter' (₹499) or 'guarantee' (15%)");
    const business = await this.business(ref);
    const first = await this.firstPlacement(business.id);
    if (first) {
      throw new ConflictException('The first person is already selected: a ₹499 first hire can move to 15% with "Add the guarantee"');
    }
    if (business.firstHirePlan !== plan) {
      await this.prisma.business.update({ where: { id: business.id }, data: { firstHirePlan: plan, firstHirePlanChangedAt: now } });
      await this.audit.log({
        action: 'business.first_hire_plan_chosen', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
        before: { firstHirePlan: business.firstHirePlan }, after: { firstHirePlan: plan },
      });
    }
    return this.status(business.id, now);
  }

  /** The ₹499 request, sent to the owner (WhatsApp first, SMS as backup), once the agreement is signed. */
  async requestPayment(ref: string, actor: Actor, channel?: 'whatsapp' | 'sms', now: Date = new Date()) {
    const business = await this.business(ref);
    await this.assertMaySend(business.id, actor);
    if (business.firstHirePaidAt) throw new ConflictException('The ₹499 first-hire payment is already paid');
    const agreement = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { id: true, version: true } });
    if (!agreement) throw new BadRequestException('The owner signs the agreement first, then pays the ₹499');
    // Only a business that accepted the ₹499 (agreement 1.3 or later) is asked for it.
    if (!business.firstHireRequired || !agreementAsksFirstHirePayment(agreement.version)) {
      throw new ConflictException('This business signed an earlier agreement: the ₹499 first hire is not asked. It applies once the owner signs the current agreement.');
    }
    const policy = await this.pricing.current();
    const request = await this.upi.createRequest({
      type: FIRST_HIRE_PAYMENT_TYPE,
      subjectType: 'business',
      subjectId: business.id,
      amountPaise: business.firstHireFeePaise ?? policy.firstHireFeePaise,
      city: business.city,
      businessId: business.id,
      notifySubjectType: 'business',
      notifySubjectId: business.id,
      notifyChannel: channel,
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

  /** Finance or the CEO: the ₹499 was paid before the software asked (owner decision: JP Nagar shops). */
  async recordPaidOutside(ref: string, body: { note?: unknown }, actor: Actor, now: Date = new Date()) {
    if (!['finance', 'ceo'].includes(actor.role)) throw new ForbiddenException('Only Finance or the CEO records a payment made outside the software');
    const note = typeof body?.note === 'string' ? body.note.trim() : '';
    if (note.length < 3) throw new BadRequestException('Say how and when the ₹499 was paid (for example "cash to Sanket, 26 Nov")');
    const business = await this.business(ref);
    if (business.firstHirePaidAt) throw new ConflictException('The ₹499 first-hire payment is already recorded');
    // One transaction: the business is marked paid and any ₹499 request still open is closed, so the
    // owner cannot pay twice (money that still arrives on it is flagged, C1).
    await this.prisma.$transaction(async (tx) => {
      await tx.business.update({
        where: { id: business.id },
        // A business on the earlier agreement that paid ₹499 outside is on the ₹499 first hire from now on.
        data: {
          firstHirePaidAt: now,
          firstHirePaidOutside: true,
          firstHireRequired: true,
          firstHireFeePaise: business.firstHireFeePaise ?? (await this.pricing.current()).firstHireFeePaise,
        },
      });
      const open = await tx.payment.findMany({ where: { businessId: business.id, type: FIRST_HIRE_PAYMENT_TYPE, status: 'pending' }, select: { id: true } });
      if (open.length) {
        await tx.payment.updateMany({ where: { id: { in: open.map((p) => p.id) }, status: 'pending' }, data: { status: 'failed' } });
        for (const p of open) {
          await recordStatusChange(tx, { subjectType: 'payment', subjectId: p.id, fromStatus: 'pending', toStatus: 'failed', changedByStaffId: actor.id, reason: 'first_hire_paid_outside', changedAt: now });
        }
      }
    });
    await this.audit.log({
      action: 'business.first_hire_paid_outside', entityType: 'Business', entityCode: business.code, actorId: actor.id, city: business.city,
      before: { firstHirePaidAt: null }, after: { firstHirePaidAt: now.toISOString(), paidOutside: true, note },
    });
    return this.status(business.id, now);
  }

  /** The ₹499 request reached the bank (PaymentService.onPaymentSucceeded). */
  async onFirstHirePaid(paymentId: string, confirmedAt: Date): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { type: true, businessId: true, status: true, code: true } });
    if (!payment || payment.type !== FIRST_HIRE_PAYMENT_TYPE || !payment.businessId || !PAID.includes(payment.status)) return;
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

  /** The upgrade was paid (PaymentService.onPaymentSucceeded). */
  async onUpgradePaid(paymentId: string, confirmedAt: Date): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { type: true, placementId: true, businessId: true, status: true } });
    if (!payment || payment.type !== GUARANTEE_UPGRADE_PAYMENT_TYPE || !payment.placementId || !PAID.includes(payment.status)) return;
    const added = await this.markUpgraded(payment.placementId, confirmedAt, null);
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

  private async systemActorId(): Promise<string | null> {
    const staff = await this.prisma.staff.findFirst({ where: { role: 'ceo', status: 'active' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    return staff?.id ?? null;
  }
}
