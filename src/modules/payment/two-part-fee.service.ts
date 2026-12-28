import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { BALANCE_PAYMENT_TYPE, TWO_PART_FEE_SWITCH } from '../../common/money/two-part-fee';
import { currentGuaranteeRefundWhere } from '../../common/money/current-guarantee-refund';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { blocksFor } from '../call/contact-block';
import { renderTemplate } from '../message/whatsapp-templates';
import { assertOwnNumber, resolveTo } from '../pay-links/own-number';
import { PricingService } from '../pricing/pricing.service';
import { UpiCollectionService } from './upi-collection.service';

const RECEIVED = ['succeeded', 'completed'];

export interface BalanceState {
  /** The CEO switch `two_part_fee`. */
  on: boolean;
  /** He paid the Rs 99 (his latest paid activation payment is the Rs 99 first payment). */
  paidFirst: boolean;
  /** The Rs 400 for this guarantee is in. */
  balancePaid: boolean;
  /** The "Rs 400 balance" button shows: switch on, Rs 99 paid, balance not paid, nothing refunded or closed. */
  balanceDue: boolean;
  /** Why the button is hidden (for the agent's screen and the refusal), or null. */
  reason: 'switch_off' | 'first_payment_not_paid' | 'paid_in_full' | 'balance_already_paid' | 'refunded' | 'closed' | null;
}

/**
 * Owner, 22 Dec 2026: the Rs 400 balance of a job seeker who paid the Rs 99. The agent presses "Rs 400 balance" when the job is
 * finalised (interview done, both sides agree): there is no automatic trigger. The request is its own kind of payment
 * (activation_balance), so it can never start or restart the 30 days, which belong to the Rs 99. Not linked to the business's payment.
 */
@Injectable()
export class TwoPartFeeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly upi: UpiCollectionService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
  ) {}

  /** The balance: the registration fee less its first part, both from PricingPolicy. */
  async balancePaise(): Promise<number> {
    const policy = await this.pricing.current();
    return policy.activationFeePaise - policy.firstPaymentPaise;
  }

  async state(jobSeekerId: string): Promise<BalanceState> {
    const on = await this.switches.isOn(TWO_PART_FEE_SWITCH);
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { id: true, status: true, paymentReceivedAt: true } });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    const activation = await this.prisma.payment.findFirst({
      where: { jobSeekerId: seeker.id, type: { in: ['activation', 'reactivation'] }, status: { in: RECEIVED } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const prices = activation ? await this.pricing.firstPaymentPrices() : [];
    const none = { on, paidFirst: false, balancePaid: false, balanceDue: false };
    if (!on) return { ...none, paidFirst: Boolean(activation && prices.includes(activation.amount)), reason: 'switch_off' };
    if (!activation) return { ...none, reason: 'first_payment_not_paid' };
    if (!prices.includes(activation.amount)) return { ...none, reason: 'paid_in_full' };
    const balance = await this.prisma.payment.findFirst({
      where: { jobSeekerId: seeker.id, type: BALANCE_PAYMENT_TYPE, status: { in: RECEIVED }, createdAt: { gte: activation.createdAt } },
      select: { id: true },
    });
    if (balance) return { on, paidFirst: true, balancePaid: true, balanceDue: false, reason: 'balance_already_paid' };
    const refunded = await this.prisma.payment.findFirst({ where: currentGuaranteeRefundWhere(seeker.id, { latestPaidActivationId: activation.id, paymentReceivedAt: seeker.paymentReceivedAt }), select: { id: true } });
    if (refunded || seeker.status === 'refunded') return { on, paidFirst: true, balancePaid: false, balanceDue: false, reason: 'refunded' };
    if (seeker.status === 'banned' || seeker.status === 'closed') return { on, paidFirst: true, balancePaid: false, balanceDue: false, reason: 'closed' };
    return { on, paidFirst: true, balancePaid: false, balanceDue: true, reason: null };
  }

  private async assertDue(jobSeekerId: string) {
    const state = await this.state(jobSeekerId);
    if (state.balanceDue) return state;
    const message: Record<string, string> = {
      switch_off: 'The Rs 400 balance is not switched on.',
      first_payment_not_paid: 'The Rs 99 is not paid yet, so there is no Rs 400 balance to send. Send the Rs 99 payment link first.',
      paid_in_full: 'He paid the full Rs 499: there is no balance to send.',
      balance_already_paid: 'The Rs 400 balance is already paid.',
      refunded: 'His payment was given back: there is no balance to send.',
      closed: 'His account is closed: there is no balance to send.',
    };
    throw new ConflictException({ message: message[state.reason ?? 'switch_off'], reason: state.reason ?? 'switch_off' });
  }

  private async refuseBlocked(jobSeekerId: string) {
    const blocks = await blocksFor(this.prisma, { subjectType: 'job_seeker', subjectId: jobSeekerId });
    if (blocks.has('do_not_call')) throw new ConflictException({ message: 'They asked not to be contacted (do not call): no link is sent. A Team Lead can lift it if they ask again.', reason: 'do_not_call' });
    if (blocks.has('wrong_number')) throw new ConflictException({ message: 'This number was marked as a wrong number: no link is sent until the number is corrected.', reason: 'wrong_number' });
  }

  /** "Rs 400 balance": makes (or reuses) the open balance request and sends its pay link on WhatsApp (SMS as backup) or by SMS. */
  async send(jobSeekerId: string, staff: { id: string; role: string }, channel?: 'whatsapp' | 'sms', options: { to?: unknown; recipientPhone?: string } = {}) {
    await this.assertDue(jobSeekerId);
    await this.refuseBlocked(jobSeekerId);
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId }, select: { id: true, code: true, city: true } });
    const recipient = options.recipientPhone ?? (await resolveTo(this.prisma, 'job_seeker', seeker.id, options.to));
    if (recipient) await assertOwnNumber(this.prisma, 'job_seeker', seeker.id, recipient);
    const amountPaise = await this.balancePaise();
    const sent = await this.upi.createRequest({
      type: BALANCE_PAYMENT_TYPE, subjectType: 'job_seeker', subjectId: seeker.id, amountPaise,
      city: seeker.city, jobSeekerId: seeker.id, notifyChannel: channel, ...(recipient ? { notifyRecipientPhone: recipient } : {}),
    });
    await this.audit.log({
      actorId: staff.id, action: 'job_seeker.balance_link_sent', entityType: 'job_seeker', entityCode: seeker.code, city: seeker.city,
      after: { paymentCode: sent.paymentCode, amountPaise, sentBy: sent.sentBy, byRole: staff.role },
      reason: 'Rs 400 balance sent',
    });
    return { success: true, sentBy: sent.sentBy, ...(sent.reason ? { reason: sent.reason } : {}), ...(sent.notSentReason ? { notSentReason: sent.notSentReason, metaCode: sent.metaCode } : {}), amountPaise };
  }

  /** "Copy link": the same request, sent to nobody; the text to paste into his WhatsApp chat. */
  async copy(jobSeekerId: string, staff: { id: string; role: string }) {
    await this.assertDue(jobSeekerId);
    await this.refuseBlocked(jobSeekerId);
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: jobSeekerId }, select: { id: true, code: true, city: true } });
    const amountPaise = await this.balancePaise();
    const made = await this.upi.prepareRequest({
      type: BALANCE_PAYMENT_TYPE, subjectType: 'job_seeker', subjectId: seeker.id, amountPaise,
      city: seeker.city, jobSeekerId: seeker.id,
    });
    await this.audit.log({
      actorId: staff.id, action: 'job_seeker.link_copied', entityType: 'job_seeker', entityCode: seeker.code, city: seeker.city,
      after: { kind: 'balance', paymentCode: made.payment.code }, reason: 'Copy link to paste in the chat',
    });
    const text = renderTemplate('payment_request', { amount: String(amountPaise / 100), payeeName: made.payeeName, link: made.link });
    return { link: made.link, text };
  }
}
