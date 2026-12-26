import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerNotificationService } from './customer-notification.service';
import { joiningDatePassed, joiningDateText } from '../placement/joining-text';

function firstName(name: string | null | undefined): string | null {
  const word = name?.trim().split(/\s+/)[0];
  return word ? word : null;
}

/**
 * The events other modules already have, turned into app notifications.
 * Each existing service calls ONE of these after its own work is saved
 * (marked "Customer app notification (Agent C)" at the call). Every method
 * looks up what it needs by id, never throws, and does nothing for a person
 * without the app. None of them changes the event itself: the SMS, WhatsApp
 * and calls the guide requires still go out exactly as before (C17).
 */
@Injectable()
export class CustomerNotificationHooks {
  private readonly logger = new Logger(CustomerNotificationHooks.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: CustomerNotificationService,
  ) {}

  private async safely(label: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(`Customer app notification (${label}) skipped: ${(error as Error).message}`);
    }
  }

  /**
   * A replacement waiting for its salary difference was closed (placement/cancel-upgrade.ts): the
   * business hears replacement_cancelled, the selected job seeker selection_cancelled.
   */
  async upgradeCancelled(placement: { id: string; businessId: string; jobSeekerId: string }): Promise<void> {
    await this.safely('replacement_cancelled', () => this.notifications.notify({ businessId: placement.businessId }, 'replacement_cancelled', {}, { dedupeKey: `replacement_cancelled:${placement.id}` }));
    await this.safely('selection_cancelled', () => this.notifications.notify({ jobSeekerId: placement.jobSeekerId }, 'selection_cancelled', {}, { dedupeKey: `selection_cancelled:${placement.id}` }));
  }

  /** 4 Dec 2026: staff cancelled an interview ("Cancel interview"): both sides hear interview_cancelled. */
  async interviewCancelled(interview: { id: string; jobSeekerId: string; businessId: string }): Promise<void> {
    await this.safely('interview_cancelled', () => this.notifications.notify({ jobSeekerId: interview.jobSeekerId }, 'interview_cancelled', {}, { dedupeKey: `interview_cancelled:${interview.id}` }));
    await this.safely('interview_cancelled', () => this.notifications.notify({ businessId: interview.businessId }, 'interview_cancelled', {}, { dedupeKey: `interview_cancelled:business:${interview.businessId}:${interview.id}` }));
  }

  private async guaranteeDays(): Promise<number | null> {
    const policy = await this.prisma.pricingPolicy.findFirst({
      where: { effectiveFrom: { lte: new Date() } },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      select: { jobSeekerGuaranteeDays: true },
    });
    return policy?.jobSeekerGuaranteeDays ?? null;
  }

  /**
   * PaymentService.onPaymentSucceeded: a job seeker's ₹499 is confirmed (the 30 days start).
   * A receipt goes out at night only when the person just paid by card (the
   * gateway confirmed it); a UPI credit Finance or the bank feed matched later
   * is not their action of the moment and waits for 9 AM (privacy review M3).
   */
  async jobSeekerPaymentConfirmed(paymentId: string): Promise<void> {
    await this.safely('payment_confirmed', async () => {
      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: { type: true, status: true, confirmedBy: true, jobSeekerId: true, jobSeeker: { select: { name: true, referredById: true } } },
      });
      if (!payment || payment.type !== 'activation' || payment.status !== 'succeeded' || !payment.jobSeekerId) return;
      const days = await this.guaranteeDays();
      if (days !== null) {
        await this.notifications.notify(
          { jobSeekerId: payment.jobSeekerId },
          'payment_confirmed',
          { days },
          { dedupeKey: `payment_confirmed:${paymentId}`, selfAction: payment.confirmedBy === 'gateway' },
        );
      }
      const referredBy = payment.jobSeeker?.referredById;
      const name = firstName(payment.jobSeeker?.name);
      if (referredBy && name) {
        await this.notifications.notify({ referralId: referredBy }, 'referral_paid', { firstName: name }, { dedupeKey: `referral_paid:${paymentId}` });
      }
    });
  }

  /**
   * PaymentService.onPaymentSucceeded: a business paid the placement fee (invoice ready, joining confirmed).
   * The receipt goes to the owners only (no branch limit; M4) and skips quiet
   * hours only for a card payment the gateway confirmed, reaching one owner (M3).
   */
  async placementFeePaid(paymentId: string): Promise<void> {
    await this.safely('fee_paid', async () => {
      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          type: true,
          status: true,
          confirmedBy: true,
          confirmedAt: true,
          placement: { select: { id: true, businessId: true, jobSeekerId: true, joiningDate: true, vacancy: { select: { branchId: true, shiftStartTime: true } } } },
        },
      });
      const placement = payment?.placement;
      // A replacement's salary-upgrade difference (D3) releases the joining like a placement fee.
      if (!payment || !['placement_fee', 'replacement_upgrade'].includes(payment.type) || payment.status !== 'succeeded' || !placement) return;
      // 4 Dec 2026 (live test): a first hire covered by the ₹499 is no new payment and has no invoice of
      // its own — no "Payment received … your invoice" notice; the joining notices below still go.
      if (payment.confirmedBy !== 'first_hire_credit') {
        await this.notifications.notify(
          { businessId: placement.businessId },
          'fee_paid',
          {},
          { dedupeKey: `fee_paid:${paymentId}`, selfAction: payment.confirmedBy === 'gateway' },
        );
      }
      // A joining date already past gets no "confirmed for <date>" notice either (the agent agrees a new date by call).
      if (placement.joiningDate && !joiningDatePassed(placement.joiningDate, payment.confirmedAt ?? new Date())) {
        // Owner decision 5 Dec 2026: the confirmed (future) joining day, as in the WhatsApp/SMS (joining-text.ts).
        const joiningDay = joiningDateText(placement.joiningDate, placement.vacancy?.shiftStartTime ?? null);
        await this.notifications.notify({ jobSeekerId: placement.jobSeekerId }, 'joining_confirmed', { joiningDay }, { dedupeKey: `joining_confirmed:${placement.id}` });
        await this.notifications.notify(
          { businessId: placement.businessId, branchId: placement.vacancy?.branchId ?? null },
          'joining_confirmed',
          { joiningDay },
          { dedupeKey: `joining_confirmed:${placement.id}` },
        );
      }
    });
  }

  private async payee(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        type: true,
        status: true,
        subjectType: true,
        subjectId: true,
        jobSeekerId: true,
        businessId: true,
        referralId: true,
        placement: { select: { businessId: true } },
      },
    });
    if (!payment) return null;
    if (payment.type === 'refund') {
      if (payment.jobSeekerId || payment.subjectType === 'job_seeker') {
        return { payment, target: { jobSeekerId: payment.jobSeekerId ?? payment.subjectId }, kind: 'refund' as const };
      }
      const businessId = payment.businessId ?? payment.placement?.businessId ?? (payment.subjectType === 'business' ? payment.subjectId : null);
      return businessId ? { payment, target: { businessId }, kind: 'refund' as const } : null;
    }
    if (payment.type === 'referral_payout') {
      const referralId = payment.referralId ?? (payment.subjectType === 'referral' ? payment.subjectId : null);
      return referralId ? { payment, target: { referralId }, kind: 'payout' as const } : null;
    }
    return null;
  }

  /** PaymentService.approvePayment: a refund or referral payout is approved by CEO or Finance. */
  async paymentApproved(paymentId: string): Promise<void> {
    await this.safely('payment_approved', async () => {
      const found = await this.payee(paymentId);
      if (!found || found.payment.status !== 'approved') return;
      const kind = found.kind === 'refund' ? 'refund_approved' : 'payout_approved';
      await this.notifications.notify(found.target, kind, {}, { dedupeKey: `${kind}:${paymentId}` });
    });
  }

  /** PaymentService.recordPayout: the money went out (status shown only; released by a person). */
  async paymentPaid(paymentId: string): Promise<void> {
    await this.safely('payment_paid', async () => {
      const found = await this.payee(paymentId);
      if (!found || found.payment.status !== 'succeeded') return;
      const kind = found.kind === 'refund' ? 'refund_paid' : 'payout_paid';
      await this.notifications.notify(found.target, kind, {}, { dedupeKey: `${kind}:${paymentId}` });
    });
  }

  /**
   * FinancePayoutsService.markFailed: the bank refused a referral payout (partner test, 21 Dec 2026).
   * Once per failure: marking it again (or a repeat call) sends nothing new; a retry that fails
   * again is a new failure (its own payoutFailedAt) and is told again.
   */
  async payoutFailed(paymentId: string): Promise<void> {
    await this.safely('payout_failed', async () => {
      const found = await this.payee(paymentId);
      if (!found || found.kind !== 'payout' || found.payment.status !== 'failed') return;
      const failedAt = (await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { payoutFailedAt: true } }))?.payoutFailedAt;
      await this.notifications.notify(found.target, 'payout_failed', {}, { dedupeKey: `payout_failed:${paymentId}:${failedAt?.toISOString() ?? ''}` });
    });
  }

  /** Who a payout account belongs to, as a notification target (null for an unknown owner type). */
  private payoutOwnerTarget(account: { ownerType: string; ownerId: string }) {
    if (account.ownerType === 'referral') return { referralId: account.ownerId };
    if (account.ownerType === 'job_seeker') return { jobSeekerId: account.ownerId };
    if (account.ownerType === 'business') return { businessId: account.ownerId };
    return null;
  }

  /**
   * PayoutAccountService.submitPayoutAccount: a CHANGE of UPI ID or bank account was saved (partner
   * test, 21 Dec 2026). The owner hears it at once ("not you? cancel it"), with when it is used. Once
   * per change. Lock screen: no UPI ID, account number or amount.
   */
  async payoutDetailsChanged(payoutAccountId: string): Promise<void> {
    await this.safely('payout_details_changed', async () => {
      const account = await this.prisma.payoutAccount.findUnique({
        where: { id: payoutAccountId },
        select: { ownerType: true, ownerId: true, activeFrom: true, replacedAccountId: true, changeOtpRequestId: true },
      });
      if (!account || (!account.replacedAccountId && !account.changeOtpRequestId)) return;
      const target = this.payoutOwnerTarget(account);
      if (!target) return;
      await this.notifications.notify(target, 'payout_details_changed', { when: account.activeFrom }, { dedupeKey: `payout_details_changed:${payoutAccountId}`, selfAction: true });
    });
  }

  /**
   * InterviewService.book: an offer (a confirmed interview) was sent by SMS and
   * WhatsApp. The app push is extra and urgent; the offer itself and its
   * 48-hour clock are unchanged.
   */
  async interviewOffered(interviewId: string): Promise<void> {
    await this.safely('interview_booked', async () => {
      const interview = await this.prisma.interview.findUnique({
        where: { id: interviewId },
        select: { jobSeekerId: true, status: true, offerSentAt: true, replyDueAt: true },
      });
      if (!interview || interview.status !== 'offered') return;
      const hours = Math.max(1, Math.round((interview.replyDueAt.getTime() - interview.offerSentAt.getTime()) / 3_600_000));
      await this.notifications.notify({ jobSeekerId: interview.jobSeekerId }, 'interview_booked', { hours }, { urgent: true, dedupeKey: `interview_booked:${interviewId}` });
    });
  }

  /**
   * InterviewService.applyOwnerResult: the result is saved (owner's link, field agent or office agent).
   * Selected and not selected each send one message; "did not come" sends nothing. "Not selected" says
   * Laboura keeps looking, which is true only while he is in the matching pool (status active), so
   * nobody else gets it. The reason and the business are never in the message.
   */
  async interviewResultRecorded(interviewId: string): Promise<void> {
    await this.safely('interview_result', async () => {
      const interview = await this.prisma.interview.findUnique({
        where: { id: interviewId },
        select: { jobSeekerId: true, result: true, jobSeeker: { select: { status: true } } },
      });
      if (!interview) return;
      if (interview.result === 'selected') {
        await this.notifications.notify({ jobSeekerId: interview.jobSeekerId }, 'interview_selected', {}, { dedupeKey: `interview_selected:${interviewId}` });
      } else if (interview.result === 'not_selected' && interview.jobSeeker.status === 'active') {
        await this.notifications.notify({ jobSeekerId: interview.jobSeekerId }, 'interview_not_selected', {}, { dedupeKey: `interview_not_selected:${interviewId}` });
      }
    });
  }

  /**
   * BusinessVerificationService.assign: a field agent is assigned to visit the
   * business at the time the owner picked in the app (visit_booked). Only when
   * a time is known (requestedFor).
   */
  async visitAssigned(assignmentId: string): Promise<void> {
    await this.safely('visit_booked', async () => {
      const assignment = await this.prisma.visitAssignment.findUnique({
        where: { id: assignmentId },
        select: { businessId: true, status: true, requestedFor: true, assignedStaff: { select: { name: true } } },
      });
      const agentFirstName = firstName(assignment?.assignedStaff?.name);
      if (!assignment || assignment.status !== 'assigned' || !assignment.requestedFor || !agentFirstName) return;
      await this.notifications.notify(
        { businessId: assignment.businessId },
        'visit_booked',
        { agentFirstName, when: assignment.requestedFor },
        { dedupeKey: `visit_booked:${assignmentId}:${agentFirstName}` },
      );
    });
  }

  /** BusinessVerificationService.approve: the Team Lead approved the business (verified). */
  async businessApproved(businessId: string): Promise<void> {
    await this.safely('business_approved', async () => {
      const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { verificationStatus: true, verifiedAt: true } });
      if (!business || business.verificationStatus !== 'verified') return;
      await this.notifications.notify(
        { businessId },
        'business_approved',
        {},
        { dedupeKey: `business_approved:${businessId}:${business.verifiedAt?.toISOString() ?? ''}` },
      );
    });
  }

  /** VacancyConfirmationService: the contact person confirmed the vacancy by OTP. */
  async vacancyConfirmed(vacancyId: string): Promise<void> {
    await this.safely('vacancy_confirmed', async () => {
      const vacancy = await this.prisma.vacancy.findUnique({ where: { id: vacancyId }, select: { code: true, businessId: true, branchId: true } });
      if (!vacancy) return;
      await this.notifications.notify(
        { businessId: vacancy.businessId, branchId: vacancy.branchId },
        'vacancy_confirmed',
        { vacancyCode: vacancy.code },
        { dedupeKey: `vacancy_confirmed:${vacancyId}` },
      );
    });
  }
}
