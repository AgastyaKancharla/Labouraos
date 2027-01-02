import { productLanguage } from '../../common/language/english-only';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { cardPaymentsEnabled } from './card-payments';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { Payment, Prisma } from '@prisma/client';
import * as qrcode from 'qrcode-generator';
import { publicPageLink } from '../../common/public-pages';
import { renderTemplate } from '../message/whatsapp-templates';
import { NotSent, whyNotSent } from '../message/link-not-sent';
import { PricingService } from '../pricing/pricing.service';
import { PAY_PAGE_OPENED } from '../pay-links/link-progress';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { forBusiness, forJobSeeker } from '../pay-links/for-person';
import { AuditService } from '../../common/audit/audit.service';
import { firstHireChoice, refuseFirstHirePlanChangeOnLink } from '../first-hire/first-hire-choice';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { MessagingService } from '../message/messaging.service';
import { PaymentService } from './payment.service';
import { PaymentProofService } from '../payment-proof/payment-proof.service';
import { BANK_COLLECTION_PROVIDER, BankCollectionProvider, safeExtraMethods } from './bank-collection-provider';
import { ensurePayPageToken, payPageExpired, payPageTokenFor, payPageTokenHash } from './pay-page-token';
import { assertNoOpenBanReview, openBanReview, UNDER_REVIEW_MESSAGE } from '../conduct/permanent-ban.check';
import { assertIdReadyForPayment, PAYMENT_STOPPED_MESSAGE, PAYMENT_STOPPED_REASON, stopActivationIfIdGateFails } from '../job-seeker/id-payment-gate';

/** The payment page's language: English only (Master Guide rev 193). */
function publicLanguageOf(_value?: string | null): 'en' {
  return productLanguage(_value);
}

export type PublicPaymentState = 'pending' | 'confirming' | 'received' | 'closed';

export interface CreateUpiRequestInput {
  type: string;
  subjectType: 'job_seeker' | 'placement' | 'bypass_charge' | 'business' | 'app_position';
  subjectId: string;
  amountPaise: number;
  city?: string;
  jobSeekerId?: string;
  businessId?: string;
  placementId?: string;
  notifySubjectType?: 'job_seeker' | 'business';
  notifySubjectId?: string;
  notifyRecipientPhone?: string;
  /** "Send by SMS" picked by the agent; otherwise WhatsApp first with SMS as backup (rev 211). */
  notifyChannel?: 'whatsapp' | 'sms';
  reactivation?: boolean;
  /** "Copy link" (23 Dec 2026): the request and its link are made, nothing is sent; the answer carries the text to paste. */
  noSend?: boolean;
}

/** What a business payment link says it is for. */
const BUSINESS_LINK_WORDS: Record<string, string> = {
  first_hire_fee: 'your first hire',
  placement_fee: 'the placement fee',
  replacement_upgrade: 'the replacement salary difference',
  guarantee_upgrade: 'the replacement guarantee for your first hire',
};

export interface QrMatrix {
  size: number;
  darkModules: boolean[];
  svg: string;
}

export function buildUpiQr(link: string): QrMatrix {
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const size = qr.getModuleCount();
  const darkModules: boolean[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      darkModules.push(qr.isDark(row, column));
    }
  }
  return { size, darkModules, svg: qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true }) };
}

function amountInRupees(amountPaise: number): string {
  return `${Math.floor(amountPaise / 100)}.${String(amountPaise % 100).padStart(2, '0')}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

@Injectable()
export class UpiCollectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idService: IdService,
    private readonly messagingService: MessagingService,
    @Optional() private readonly paymentService?: PaymentService,
    @Optional() private readonly pricing?: PricingService,
    @Optional() @Inject(BANK_COLLECTION_PROVIDER) private readonly bank?: BankCollectionProvider,
    @Optional() private readonly audit?: AuditService,
    // 27 Dec 2026: a UTR typed on the pay page also becomes a payment proof (and is linked at once when the bank line is in).
    @Optional() private readonly proofs?: PaymentProofService,
  ) {}

  private getConfiguration() {
    const vpa = process.env.COMPANY_UPI_VPA?.trim();
    const payeeName = process.env.COMPANY_UPI_PAYEE_NAME?.trim();
    if (!vpa || !payeeName) {
      throw new BadRequestException('UPI collection is not configured. Set COMPANY_UPI_VPA and COMPANY_UPI_PAYEE_NAME.');
    }
    return { vpa, payeeName };
  }

  private buildUpiUri(payment: { code: string; upiReference: string; expectedAmountPaise: number }) {
    const { vpa, payeeName } = this.getConfiguration();
    const note = payment.code;
    // Owner, 18 Dec 2026: the AU business UPI ID is a merchant ID. Its own QR reads
    // upi://pay?ver=01&mode=01&pa=…&pn=LABOURA&mc=5963 — PhonePe refuses a link to it without the merchant code
    // ("The receiver is not accepting payments on this UPI ID") and a reference (tr) the bank did not issue. With
    // COMPANY_UPI_MCC set, the link is the bank's QR plus the amount and the note; without it, as before.
    const merchantCode = process.env.COMPANY_UPI_MCC?.trim();
    const params = merchantCode
      ? new URLSearchParams({
          ver: '01',
          mode: '01',
          pa: vpa,
          pn: payeeName,
          mc: merchantCode,
          am: amountInRupees(payment.expectedAmountPaise),
          cu: 'INR',
          tn: note,
        })
      : new URLSearchParams({
          pa: vpa,
          pn: payeeName,
          am: amountInRupees(payment.expectedAmountPaise),
          tn: note,
          tr: payment.upiReference,
          cu: 'INR',
        });
    return { uri: `upi://pay?${params.toString()}`, payeeName };
  }

  /** 1 Dec: the UPI link of a pending request (the first-hire ₹499 shown as a QR on the agent's phone). */
  upiUriFor(payment: { code: string; upiReference: string; expectedAmountPaise: number }): string {
    return this.buildUpiUri(payment).uri;
  }

  /** Throws when the company UPI ID is not set, before anything is saved. */
  assertConfigured(): void {
    this.getConfiguration();
  }

  async createRequest(input: CreateUpiRequestInput) {
    this.getConfiguration();
    this.assertAmount(input.amountPaise);
    const lockKey = `payment:${input.type}:${input.subjectType}:${input.subjectId}`;
    const payment = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
      return this.createRequestRecord(tx, input);
    });
    return this.deliverRequest(payment, input);
  }

  /**
   * A payment request made and saved but sent to nobody ("Copy link", and the app's own "pay now" step). Reuses a pending
   * request for the same amount, like createRequest.
   */
  async prepareRequest(input: CreateUpiRequestInput) {
    this.getConfiguration();
    this.assertAmount(input.amountPaise);
    const lockKey = `payment:${input.type}:${input.subjectType}:${input.subjectId}`;
    const payment = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
      return this.createRequestRecord(tx, input);
    });
    const { payeeName } = this.buildUpiUri({ code: payment.code, upiReference: payment.upiReference!, expectedAmountPaise: payment.expectedAmountPaise! });
    return { payment, link: publicPageLink('payment', await this.payPageToken(payment.id)), payeeName };
  }

  private assertAmount(amountPaise: number) {
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      throw new BadRequestException('amountPaise must be a positive integer');
    }
  }

  /**
   * The payment request row, inside the caller's transaction (so a record that
   * needs it — a bypass charge — is saved together with it, or not at all).
   * Reuses a pending request for the same subject (a registration fee: for the same amount). Call deliverRequest after
   * the transaction commits to send the link.
   */
  async createRequestRecord(tx: Prisma.TransactionClient, input: CreateUpiRequestInput) {
    this.getConfiguration();
    this.assertAmount(input.amountPaise);
    const existing = await tx.payment.findFirst({
      where: {
        type: input.type,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        status: 'pending',
        method: 'upi_direct',
        gatewayReference: null,
        upiReference: { not: null },
        expectedAmountPaise: { not: null },
        reactivation: input.reactivation ?? false,
        // Owner, 28 Dec 2026: a link never cancels another. The ₹99 and the ₹499 requests of a job seeker stay open side by
        // side (one per amount); paying one closes the other (close-other-requests.ts).
        ...(input.type === 'activation' ? { expectedAmountPaise: input.amountPaise } : {}),
      },
    });
    if (existing && existing.expectedAmountPaise === input.amountPaise) return existing;
    // A business fee whose amount changed (a salary correction): the open request for the old amount is closed (nothing was
    // paid on it) and a new one is made, so the page and the QR always show the amount of the link opened.
    if (existing) {
      await tx.payment.update({ where: { id: existing.id }, data: { status: 'failed' } });
      await recordStatusChange(tx, {
        subjectType: 'payment', subjectId: existing.id, fromStatus: 'pending', toStatus: 'failed',
        reason: 'replaced_by_other_amount',
      });
    }

    const code = await this.idService.generateCode('payment', tx);
    const upiReference = `${code}-${randomBytes(4).toString('hex')}`;
    // INF-1: the pay page has its own token (only its hash is kept); upiReference is for UPI tr= and the bank.
    const id = randomUUID();
    const created = await tx.payment.create({
      data: {
        id,
        pageTokenHash: payPageTokenHash(payPageTokenFor(id)),
        code,
        city: input.city ?? 'Bengaluru',
        type: input.type,
        amount: input.amountPaise,
        expectedAmountPaise: input.amountPaise,
        status: 'pending',
        method: 'upi_direct',
        upiReference,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        jobSeekerId: input.jobSeekerId ?? null,
        businessId: input.businessId ?? null,
        placementId: input.placementId ?? null,
        reactivation: input.reactivation ?? false,
      },
    });
    await recordStatusChange(tx, {
      subjectType: 'payment', subjectId: created.id, fromStatus: null, toStatus: 'pending',
      reason: 'upi_payment_request_created',
    });
    return created;
  }

  /** Builds the UPI link for a saved request and sends it (after the saving transaction has committed). */
  async deliverRequest(
    payment: { id: string; code: string; upiReference: string | null; expectedAmountPaise: number | null; status: string },
    input: CreateUpiRequestInput,
  ) {
    const { uri, payeeName } = this.buildUpiUri({
      code: payment.code,
      upiReference: payment.upiReference!,
      expectedAmountPaise: payment.expectedAmountPaise!,
    });
    const link = publicPageLink('payment', await this.payPageToken(payment.id));
    const notifySubjectType = input.notifySubjectType ?? (input.subjectType === 'job_seeker' ? 'job_seeker' : undefined);
    const notifySubjectId = input.notifySubjectId ?? (input.subjectType === 'job_seeker' ? input.subjectId : undefined);
    let sent: { sentBy: 'whatsapp' | 'sms' | null } & NotSent = { sentBy: null };
    if (!input.noSend && notifySubjectType && notifySubjectId) {
      sent = await this.sendPaymentLink({ ...payment, type: input.type }, notifySubjectType, notifySubjectId, link, payeeName, input.notifyRecipientPhone, input.notifyChannel);
    }
    return {
      ...(input.noSend ? { text: this.paymentLinkText(link, payment.expectedAmountPaise, payeeName) } : {}),
      ...sent,
      paymentId: payment.id,
      paymentCode: payment.code,
      amountPaise: payment.expectedAmountPaise,
      upiReference: payment.upiReference,
      upiUri: uri,
      paymentLink: link,
      payeeName,
      status: payment.status,
    };
  }

  /**
   * L8: an agent may re-send a payment link only for an account they hold:
   * the business's account agent (or lead creator), or the agent who
   * registered the job seeker.
   */
  async assertAccountAgentForPayment(paymentId: string, staffId: string): Promise<void> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: {
        business: { select: { accountAgentId: true, leadCreatedByStaffId: true } },
        jobSeeker: { select: { registeredByStaffId: true } },
      },
    });
    if (!payment) throw new NotFoundException('Pending UPI payment request not found');
    const holders = [
      payment.business?.accountAgentId,
      payment.business?.leadCreatedByStaffId,
      payment.jobSeeker?.registeredByStaffId,
    ];
    if (!holders.includes(staffId)) {
      throw new ForbiddenException('Only Finance, the CEO or the agent who holds this account can re-send its payment link');
    }
  }

  /** The words a pasted payment link carries: the same text the payment_request message sends. */
  paymentLinkText(link: string, amountPaise: number | null, payeeName: string): string {
    return renderTemplate('payment_request', { link, amount: amountInRupees(amountPaise ?? 0), payeeName });
  }

  /** "Copy link" for a pending request: the same gates and the same link as resendRequest, nothing sent. */
  async copyRequestLink(paymentId: string, actorId: string) {
    const answer = await this.resendRequest(paymentId, undefined, undefined, undefined, undefined, true);
    await this.audit?.log({
      actorId, action: 'payment.link_copied', entityType: 'payment', entityCode: answer.paymentCode!,
      after: { paymentId: answer.paymentId }, reason: 'Copy link to paste in the chat',
    });
    return { link: answer.paymentLink, text: answer.text!, paymentId: answer.paymentId };
  }

  async resendRequest(paymentId: string, notifySubjectType?: 'job_seeker' | 'business', notifySubjectId?: string, recipientPhone?: string, channel?: 'whatsapp' | 'sms', noSend = false) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.method !== 'upi_direct' || payment.gatewayReference !== null || payment.status !== 'pending' || !payment.upiReference || payment.expectedAmountPaise === null) {
      throw new NotFoundException('Pending UPI payment request not found');
    }
    // A ₹499 request sent again asks the same ID gate as when it was made (Fable final re-check, L-5):
    // an under-18 stop raised since, or no verified ID, and the link is not sent.
    if (payment.type === 'activation' && payment.jobSeekerId) {
      // Rev 181 (H2, Fable final check M-A): an existing ₹499 waits while a possible ban match is reviewed.
      await assertNoOpenBanReview(this.prisma, 'job_seeker', payment.jobSeekerId);
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: payment.jobSeekerId }, select: { id: true, dateOfBirth: true } });
      if (seeker) {
        // The age from Pricing (no number here); without Pricing the date-of-birth check is left to the stop and the verified ID.
        const minimumAge = this.pricing ? (await this.pricing.current()).adultMinimumAge : null;
        await assertIdReadyForPayment(this.prisma, seeker, minimumAge, new Date());
      }
    }
    const { payeeName } = this.buildUpiUri({
      code: payment.code, upiReference: payment.upiReference, expectedAmountPaise: payment.expectedAmountPaise,
    });
    const link = publicPageLink('payment', await this.payPageToken(payment.id));
    let subjectType = notifySubjectType;
    let subjectId = notifySubjectId;
    if (!subjectType || !subjectId) {
      if (payment.jobSeekerId) {
        subjectType = 'job_seeker';
        subjectId = payment.jobSeekerId;
      } else if (payment.businessId) {
        subjectType = 'business';
        subjectId = payment.businessId;
      } else if (payment.placementId) {
        const pl = await this.prisma.placement.findUnique({ where: { id: payment.placementId } });
        if (pl) {
          subjectType = 'business';
          subjectId = pl.businessId;
        }
      }
    }
    let sent: { sentBy: 'whatsapp' | 'sms' | null } & NotSent = { sentBy: null };
    if (!noSend && subjectType && subjectId) {
      sent = await this.sendPaymentLink(payment, subjectType, subjectId, link, payeeName, recipientPhone, channel);
    }
    return { paymentId: payment.id, paymentLink: link, upiReference: payment.upiReference, ...sent, ...(noSend ? { text: this.paymentLinkText(link, payment.expectedAmountPaise, payeeName), paymentCode: payment.code } : {}) };
  }

  private async sendPaymentLink(
    payment: { id: string; type?: string; expectedAmountPaise: number | null },
    subjectType: 'job_seeker' | 'business',
    subjectId: string,
    link: string,
    payeeName: string,
    recipientPhone?: string,
    channel?: 'whatsapp' | 'sms',
  ): Promise<{ sentBy: 'whatsapp' | 'sms' | null } & NotSent> {
    const variables: Record<string, string> = {
      link,
      amount: amountInRupees(payment.expectedAmountPaise ?? 0),
      payeeName,
    };
    // Each link says what it is for (28 Dec 2026); payment_request stands in until Meta approves its own template.
    let template = 'payment_request';
    if (payment.type === BALANCE_PAYMENT_TYPE && subjectType === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker?.findUnique({ where: { id: subjectId }, select: { name: true } });
      template = 'js_pay_balance';
      variables.firstName = seeker?.name?.trim().split(/\s+/)[0] ?? 'there';
    } else if (subjectType === 'business' && payment.type && BUSINESS_LINK_WORDS[payment.type]) {
      const business = await this.prisma.business?.findUnique({ where: { id: subjectId }, select: { name: true } });
      template = 'biz_pay_link';
      variables.businessName = business?.name ?? 'your business';
      variables.whatFor = BUSINESS_LINK_WORDS[payment.type]!;
    }
    // WhatsApp first, SMS as backup; "Send by SMS" when the agent picked it (rev 211).
    const sent = await this.messagingService.sendOn(channel, {
      template, subjectType, subjectId,
      relatedType: 'payment', relatedId: payment.id, variables, recipientPhone,
    });
    return { sentBy: sent.channel, ...whyNotSent(sent) };
  }

  /**
   * A pending ₹499 goes no further once the ID gate fails (under-18 stop, or no verified ID): the
   * request is closed so it can't be paid later (id-payment-gate.ts). True when it was stopped now.
   */
  private async activationStopped(payment: { id: string; type: string; status: string; jobSeekerId: string | null }): Promise<boolean> {
    const minimumAge = this.pricing ? (await this.pricing.current()).adultMinimumAge : null;
    return (await stopActivationIfIdGateFails(this.prisma, payment, minimumAge, new Date())).stopped;
  }

  /** Rev 181 (H2, M-A): a ₹499 is not paid while a possible match with a banned person is open (neutral 409 UNDER_REVIEW). */
  private async assertActivationNotUnderReview(payment: { type: string; jobSeekerId: string | null }): Promise<void> {
    if (payment.type === 'activation' && payment.jobSeekerId) await assertNoOpenBanReview(this.prisma, 'job_seeker', payment.jobSeekerId);
  }

  /** A ₹499 request closed by the ID gate (now or earlier): the page says so plainly. */
  private async closedByIdGate(paymentId: string): Promise<boolean> {
    const row = await this.prisma.statusHistory.findFirst({ where: { subjectType: 'payment', subjectId: paymentId, reason: PAYMENT_STOPPED_REASON }, select: { id: true } });
    return Boolean(row);
  }

  /**
   * INF-1: the pay page token of a payment (for its link, a resend, or the person's
   * own OTP-verified page). Saves its hash on rows made before page tokens existed.
   */
  async payPageToken(paymentId: string): Promise<string> {
    return ensurePayPageToken(this.prisma, paymentId);
  }

  /**
   * The payment a pay page token opens (by the hash of the token only).
   */
  private async paymentForPage(token: string) {
    if (typeof token !== 'string' || !token || token.length > 200) return null;
    // Security L3: the UPI reference never opens it; requests made before page tokens get their
    // hash from src/scripts/backfill-pay-page-tokens.ts.
    return this.prisma.payment.findUnique({ where: { pageTokenHash: payPageTokenHash(token) } });
  }

  async getPaymentPage(token: string) {
    return this.paymentPageFor(await this.paymentForPage(token));
  }

  /** The UPI details for a pending request (also used by the payment-only link page). */
  async paymentPageFor(payment: Payment | null) {
    if (!payment || payment.method !== 'upi_direct' || payment.status !== 'pending' || payment.expectedAmountPaise === null) {
      throw new NotFoundException('Payment request not found or already used');
    }
    if (await this.activationStopped(payment)) throw new ConflictException(PAYMENT_STOPPED_MESSAGE);
    await this.assertActivationNotUnderReview(payment);
    const { uri, payeeName } = this.buildUpiUri({
      code: payment.code, upiReference: payment.upiReference!, expectedAmountPaise: payment.expectedAmountPaise,
    });
    // 21 Nov (rev 204): card / netbanking only when a bank API offers them (none today); direct UPI always.
    // UPI first: a card option only while card payments are on (CARD_PAYMENTS_ENABLED, card-payments.ts).
    const cardPayments = cardPaymentsEnabled();
    const extraMethods = (this.bank
      ? safeExtraMethods(await this.bank.extraMethods({
        paymentId: payment.id, paymentCode: payment.code, amountPaise: payment.expectedAmountPaise, upiReference: payment.upiReference!,
      }))
      : []).filter((method) => cardPayments || method.kind !== 'card');
    return {
      type: payment.type,
      description: payment.type === 'activation' ? 'Job seeker registration' : payment.type === BALANCE_PAYMENT_TYPE ? 'Job seeker registration balance' : payment.type === 'bypass_charge' ? 'No-bypass charge (agreement)' : payment.type === 'replacement_upgrade' ? 'Replacement salary difference' : payment.type === 'first_hire_fee' ? 'First hire (₹499)' : payment.type === 'guarantee_upgrade' ? 'Replacement guarantee for your first hire' : payment.type === 'position_fee' ? 'Interview fee for one position' : 'Placement fee',
      amountPaise: payment.expectedAmountPaise,
      amount: amountInRupees(payment.expectedAmountPaise),
      payeeName,
      upiReference: payment.upiReference,
      // The QR and every "Or pay with" app button open this same request: payee, exact amount, reference.
      upiUri: uri,
      qrSvg: buildUpiQr(uri).svg,
      extraMethods,
      cardPayments,
      confirmsAutomatically: this.bank?.confirmsAutomatically ?? false,
    };
  }

  /**
   * The public payment page (P05b) by UPI reference: the state of the money and,
   * for a placement fee, the breakdown the owner is paying (50% fee + 18% GST)
   * and the deadline. It never says "paid" until the money is in Laboura's bank:
   * a payer's UPI reference hint only moves it to "confirming".
   */
  async getPublicSummary(token: string, now: Date = new Date()) {
    const found = await this.paymentForPage(token);
    if (found?.status === 'pending') await this.notePayPageOpened(found);
    const payment = found && await this.prisma.payment.findUnique({
      where: { id: found.id },
      include: {
        jobSeeker: { select: { name: true, code: true, messageLanguage: true, phone: true } },
        placement: {
          select: {
            id: true, agreedSalary: true, placementFee: true, gstAmount: true, feePercentAtCreation: true,
            gstPercentAtCreation: true, paymentDueAt: true, joiningDate: true, firstHireCreditPaise: true, firstHirePlan: true,
            jobSeeker: { select: { name: true } },
            business: { select: { name: true, contactLanguage: true, phone: true } },
          },
        },
      },
    });
    if (!payment || payment.method !== 'upi_direct' || payment.expectedAmountPaise === null || !['activation', BALANCE_PAYMENT_TYPE, 'placement_fee', 'replacement_upgrade', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'].includes(payment.type)) {
      throw new NotFoundException('Payment request not found');
    }
    // INF-1: a paid page closes PAY_PAGE_DAYS_AFTER_PAYMENT days after the bank confirmed it.
    if (['succeeded', 'completed'].includes(payment.status) && payPageExpired(payment.confirmedAt, now)) {
      throw new NotFoundException('This payment page has expired');
    }
    // Owner rule (under 18 stops before payment): a pending ₹499 the ID gate no longer allows is closed here.
    const stoppedNow = await this.activationStopped(payment);
    const status = stoppedNow ? 'failed' : payment.status;
    const stopped = stoppedNow || (payment.type === 'activation' && status === 'failed' && (await this.closedByIdGate(payment.id)));
    // Rev 181 (H2, M-A): while a possible ban match is reviewed the ₹499 page shows only "being checked".
    const underReview = payment.type === 'activation' && status === 'pending' && payment.jobSeekerId !== null && Boolean(await openBanReview(this.prisma, 'job_seeker', payment.jobSeekerId));
    const state: PublicPaymentState = ['succeeded', 'completed'].includes(status)
      ? 'received'
      : status === 'pending'
        ? payment.payerUtrHint ? 'confirming' : 'pending'
        : 'closed';
    const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0] ?? null;
    // 1 Dec 2026: the business's ₹499 first hire and a ₹499 first hire taking the guarantee use the
    // business fee page with their own heading (no fee breakdown: the amount is the whole of it).
    const forWhat = payment.type === 'first_hire_fee' ? 'first_hire' as const : payment.type === 'guarantee_upgrade' ? 'guarantee_upgrade' as const : payment.type === 'position_fee' ? 'position' as const : null;
    const placement = forWhat ? null : payment.placement;
    const forBusinessRow = forWhat && payment.businessId
      ? await this.prisma.business.findUnique({ where: { id: payment.businessId }, select: { name: true, contactLanguage: true, phone: true } })
      : null;
    // 4 Dec 2026 (live test): a first hire fully covered by the business's ₹499 is a ₹0 request
    // confirmed by that earlier payment, not money the bank confirmed today: the page says it was
    // covered by the ₹499 paid on <date>, and no receipt or invoice goes out for it (the ₹499 had its own).
    const coveredByFirstHire = payment.type === 'placement_fee' && placement && state === 'received'
      && (payment.confirmedBy === 'first_hire_credit' || ((payment.expectedAmountPaise ?? 0) === 0 && (placement.firstHireCreditPaise ?? 0) > 0))
      ? await this.firstHireCoverFor(payment.businessId, placement.firstHireCreditPaise ?? 0)
      : null;
    // The first-hire plan the agent set (owner, 19 Dec 2026; never set = the default ₹499), shown on the ₹499 link.
    // The amount now is ₹499 either way; the 15% is paid at selection.
    const firstHire = forWhat === 'first_hire' && payment.businessId && (state === 'pending' || state === 'confirming')
      ? await this.firstHireChoiceFor(payment.businessId)
      : null;
    return {
      // Whose link this is (28 Dec 2026): a first name or the shop name, and the last 4 digits. Nothing else.
      forPerson: payment.type === 'activation' || payment.type === BALANCE_PAYMENT_TYPE
        ? forJobSeeker(payment.jobSeeker)
        : forBusiness(forBusinessRow ?? placement?.business),
      forWhat,
      businessName: forBusinessRow?.name ?? null,
      firstHire,
      coveredByFirstHire,
      // A replacement's salary-upgrade difference (D3) uses the business fee page.
      type: (payment.type === 'activation' || payment.type === BALANCE_PAYMENT_TYPE ? 'activation' : 'placement_fee') as 'activation' | 'placement_fee',
      upgrade: payment.type === 'replacement_upgrade',
      state,
      amountPaise: payment.expectedAmountPaise,
      upiReference: payment.upiReference,
      confirmedAt: state === 'received' ? payment.confirmedAt : null,
      language: publicLanguageOf(placement?.business.contactLanguage ?? forBusinessRow?.contactLanguage ?? payment.jobSeeker?.messageLanguage),
      jobSeeker: (payment.type === 'activation' || payment.type === BALANCE_PAYMENT_TYPE) && payment.jobSeeker
        ? { firstName: firstName(payment.jobSeeker.name), code: payment.jobSeeker.code }
        : null,
      placement: placement
        ? {
          candidateFirstName: firstName(placement.jobSeeker.name),
          // D17 (rev 176): once the fee is in the bank the business gets the full name and the
          // joining details; the candidate's phone stays masked (never sent) until the joining day.
          candidateFullName: state === 'received' ? placement.jobSeeker.name : null,
          joiningDate: state === 'received' ? (placement.joiningDate ?? null) : null,
          businessName: placement.business.name,
          agreedSalaryPaise: placement.agreedSalary,
          feePercent: placement.feePercentAtCreation,
          placementFeePaise: placement.placementFee,
          gstPercent: placement.gstPercentAtCreation,
          gstPaise: placement.gstAmount,
          // 1 Dec 2026: a 15% first hire owes the fee (+ GST) less the ₹499 already paid.
          firstHireCreditPaise: placement.firstHireCreditPaise,
          paymentDueAt: placement.paymentDueAt,
        }
        : null,
      pay: !underReview && (state === 'pending' || state === 'confirming') ? await this.paymentPageFor(payment) : null,
      underReview,
      underReviewMessage: underReview ? UNDER_REVIEW_MESSAGE : null,
      // The ID gate closed this ₹499: the page shows only "can't go ahead, contact Laboura".
      stopped,
      stoppedMessage: stopped ? PAYMENT_STOPPED_MESSAGE : null,
      // INF-1: no receipt or invoice token on the public page; both go to the payer by SMS / WhatsApp.
      // A covered ₹0 fee and a ₹499 first hire ("starter") get no placement receipt or invoice (owner, 4 Dec 2026).
      sentBySms: state === 'received' && !forWhat && !coveredByFirstHire && placement?.firstHirePlan !== 'starter'
        ? (placement ? 'receipt_and_invoice' : 'receipt')
        : null,
      // How long a payment-only link for someone else works (Settings, 15 minutes by default).
      paymentOnlyLinkMinutes: payment.type === 'activation' ? await this.paymentOnlyLinkMinutes() : null,
    };
  }

  /** The first-hire plan shown on the ₹499 link (set by the agent; the default ₹499 when never set). */
  private async firstHireChoiceFor(businessId: string) {
    if (!this.pricing) return null;
    return firstHireChoice(this.prisma, await this.pricing.current(), businessId);
  }

  /** Owner, 19 Dec 2026: the plan is the agent's; the link only answers for the plan already set (any other is refused). */
  async chooseFirstHirePlanByLink(token: string, plan: unknown, now: Date = new Date()) {
    const payment = await this.paymentForPage(token);
    if (!payment || payment.type !== 'first_hire_fee' || !payment.businessId) throw new NotFoundException('Payment request not found');
    if (payment.status !== 'pending') throw new ConflictException('This payment is already made or closed: the plan can no longer change here');
    await refuseFirstHirePlanChangeOnLink(this.prisma, payment.businessId, plan);
    return this.getPublicSummary(token, now);
  }

  /** Owner, 28 Dec 2026: agents see that the pay page was opened. Written once per payment; never stops the page. */
  private async notePayPageOpened(payment: { code: string; city: string }) {
    if (!this.audit) return;
    try {
      const seen = await this.prisma.auditLog.findFirst({ where: { action: PAY_PAGE_OPENED, entityType: 'Payment', entityCode: payment.code }, select: { id: true } });
      if (!seen) await this.audit.log({ actorId: SYSTEM_ACTOR_ID, action: PAY_PAGE_OPENED, entityType: 'Payment', entityCode: payment.code, city: payment.city, reason: 'The payer opened the pay page' });
    } catch {
      // Only the dot on the agent's screen is lost.
    }
  }

  /** The business's ₹499 first-hire payment that covered a ₹0 fee: its amount and when it was paid. */
  private async firstHireCoverFor(businessId: string | null, creditPaise: number): Promise<{ amountPaise: number; paidAt: Date | null }> {
    if (!businessId) return { amountPaise: creditPaise, paidAt: null };
    const [firstHire, business] = await Promise.all([
      this.prisma.payment.findFirst({
        where: { businessId, type: 'first_hire_fee', laterVacancy: false, status: { in: ['succeeded', 'completed'] } },
        orderBy: { confirmedAt: 'asc' },
        select: { confirmedAt: true, amount: true },
      }),
      this.prisma.business.findUnique({ where: { id: businessId }, select: { firstHirePaidAt: true } }),
    ]);
    return {
      amountPaise: creditPaise > 0 ? creditPaise : (firstHire?.amount ?? 0),
      paidAt: firstHire?.confirmedAt ?? business?.firstHirePaidAt ?? null,
    };
  }

  private async paymentOnlyLinkMinutes(): Promise<number> {
    const minutes = this.pricing ? (await this.pricing.current()).paymentOnlyLinkMinutes : 15;
    return Number.isInteger(minutes) && minutes > 0 ? minutes : 15;
  }

  async renderPaymentPage(token: string) {
    const details = await this.getPaymentPage(token);
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Pay Laboura</title><style>body{font:16px system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:1rem;color:#172033}main{border:1px solid #d9dfeb;border-radius:1rem;padding:1.25rem}h1{font-size:1.5rem}svg{display:block;width:min(80vw,20rem);height:auto;margin:1rem auto}button,a{display:block;width:100%;box-sizing:border-box;padding:.85rem;margin:.6rem 0;border:0;border-radius:.5rem;background:#155eef;color:white;text-align:center;font:inherit;text-decoration:none}input{box-sizing:border-box;width:100%;padding:.75rem;margin:.5rem 0}small{color:#526078}</style></head><body><main><h1>Pay Laboura</h1><p>${escapeHtml(details.description)}</p><p><strong>₹${escapeHtml(details.amount)}</strong></p><p>Pay to ${escapeHtml(details.payeeName)}</p>${details.qrSvg}<a href="${escapeHtml(details.upiUri)}">Pay with a UPI app</a>${details.cardPayments ? `<form method="post" action="/payments/request/${encodeURIComponent(token)}/card"><button type="submit">Pay by card</button></form>` : ''}<form method="post" action="/payments/request/${encodeURIComponent(token)}/utr-hint"><label for="utr">Paid already? Enter your UPI reference number (12 digits) to help us find it faster</label><input id="utr" name="utr" inputmode="numeric" pattern="[0-9]{12}" maxlength="12"><button type="submit">Send reference hint</button></form><small>Payment is confirmed once it reaches Laboura's bank. A UTR hint does not confirm payment.</small></main></body></html>`;
  }

  async saveUtrHint(token: string, utr: unknown) {
    if (typeof utr !== 'string' || !/^\d{12}$/.test(utr)) {
      throw new BadRequestException('UPI reference number must contain 12 digits');
    }
    const payment = await this.paymentForPage(token);
    if (!payment || payment.status !== 'pending' || payment.method !== 'upi_direct') {
      throw new NotFoundException('Pending UPI payment request not found');
    }
    if (await this.activationStopped(payment)) throw new ConflictException(PAYMENT_STOPPED_MESSAGE);
    await this.prisma.payment.update({ where: { id: payment.id }, data: { payerUtrHint: utr } });
    // The old field keeps working. The same number also joins the proofs, which link by themselves when the bank line matches (never marking paid on their own).
    await this.proofs?.capturePayPageHint({ jobSeekerId: payment.jobSeekerId, businessId: payment.businessId, placementId: payment.placementId }, utr);
    return { saved: true, status: 'pending' };
  }

  async payByCard(token: string) {
    // The card start checks the ban review in PaymentService.payByCard (rev 181, M-A).
    if (!this.paymentService) {
      throw new BadRequestException('PaymentService is not injected in UpiCollectionService');
    }
    const payment = await this.paymentForPage(token);
    if (!payment?.upiReference) throw new NotFoundException('Payment request not found');
    return this.paymentService.payByCard(payment.upiReference);
  }
}
