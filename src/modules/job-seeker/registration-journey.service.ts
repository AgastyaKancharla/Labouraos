import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { forJobSeeker, ForPerson } from '../pay-links/for-person';
import { legalCopyLink } from '../legal/legal-copy-link';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { receiptToken } from '../payment/receipt-link';
import { ensurePayPageToken } from '../payment/pay-page-token';
import { calculateAge } from './job-seeker.validator';
import { buildJourneyStatus, JourneyStatus, maskPublicPhone, publicLanguage, PublicLanguage } from './registration-journey';
import { LegalDocumentService, LegalStatus } from '../legal/legal-document.service';
import { STILL_GOOD_NOTICE_VERSIONS } from '../consent/consent.constants';

/** Statuses in which a recorded ₹499 is no longer held for him (refunded, or banned: requests closed). */
const PAYMENT_NOT_HELD_STATUSES = ['refunded', 'banned'];

export interface JourneyLocked {
  otpRequired: true;
  /** Whose link this is: first name and the last 4 digits (owner, 28 Dec 2026). */
  forPerson: ForPerson | null;
  maskedPhone: string;
  language: PublicLanguage | null;
  /** Lets a page that waits for the bank stop polling without a fresh OTP. Nothing else is shown. */
  registrationComplete: boolean;
  /** The ₹499 is bank-confirmed (paid, maybe still waiting for the ID check). Same purpose. */
  paymentConfirmed: boolean;
  /** Refunded or banned: nothing is left to do on this link; the page says so (never why). */
  registrationClosed: boolean;
  /** Only on the Rs 99 payment link: the amount of its payment step (so the opening page does not say Rs 499). */
  firstPaymentPaise?: number;
  /** True on a payment link an agent sent (the page says plainly that it is a payment link). */
  paymentLink?: boolean;
  /** 3 Dec (bug 5 of 2 Dec): he agreed to older terms; the page says "updated terms" before the code. */
  termsUpdateDue: boolean;
  /** 7 Dec: which of the four steps are done, shown before the code. Nothing else about him. */
  progress: { consent: boolean; selfie: boolean; payment: boolean; idCheck: boolean };
  /** false: a registration-only link (three steps, no payment; owner, 20 Dec 2026). */
  paymentOnLink: boolean;
  /** false: this link asks only for consent (owner, 21 Dec 2026). */
  selfieIdRequired: boolean;
  /** Consent, selfie and ID check done (on a registration-only link that is the end). Consent only: consent done. */
  registered: boolean;
}

/** payPageToken (INF-1): opens his ₹499 pay page while it waits for money; the UPI reference no longer does. */
export type JourneyResponse = JourneyLocked | (JourneyStatus & { forPerson: ForPerson | null; receiptToken: string | null; payPageToken: string | null; reconsent: LegalStatus | null; termsCopyUrl: string | null });

/** Loads what the public registration pages need (see registration-journey.ts). */
@Injectable()
export class RegistrationJourneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    @Optional() private readonly legal?: LegalDocumentService,
  ) {}

  async status(jobSeekerId: string, otpVerified: boolean, options: { paymentOnLink?: boolean; selfieIdRequired?: boolean; amountPaise?: number; paymentLink?: boolean } = {}): Promise<JourneyResponse> {
    const paymentOnLink = options.paymentOnLink !== false;
    const selfieIdRequired = options.selfieIdRequired !== false;
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: {
        id: true, name: true, code: true, phone: true, messageLanguage: true, photoStoragePath: true,
        paymentReceivedAt: true, guaranteeStartsAt: true, status: true, termsAcceptedAt: true, guaranteeFloorPaise: true, dateOfBirth: true, storeReview: true,
      },
    });
    if (!seeker) throw new NotFoundException('Job seeker not found');
    if (!otpVerified) {
      const { status: locked } = await this.computeStatus(seeker, paymentOnLink, selfieIdRequired, options.amountPaise);
      return {
        otpRequired: true,
        forPerson: forJobSeeker(seeker),
        maskedPhone: maskPublicPhone(seeker.phone),
        language: publicLanguage(seeker.messageLanguage),
        // Complete means the 30 days have started: paid and ID verified (rev 211 order puts
        // the ID check after payment, so a payment alone is not complete).
        registrationComplete: Boolean(seeker.guaranteeStartsAt),
        // A refund (e.g. "ID not verified") or a ban leaves paymentReceivedAt set but the money is
        // not his payment any more (#202 review): never say "Payment received" then.
        paymentConfirmed: Boolean(seeker.paymentReceivedAt) && !PAYMENT_NOT_HELD_STATUSES.includes(seeker.status),
        // #204 review: without this a refunded or banned person's Paid page polled "confirming" forever.
        registrationClosed: PAYMENT_NOT_HELD_STATUSES.includes(seeker.status),
        // 4 Dec 2026 (live test): also before payment (consent given, the selfie still to do) — the
        // re-consent check itself applies only to someone who did the first consent step.
        termsUpdateDue: this.legal ? Boolean((await this.legal.status('job_seeker', seeker.id)).needsReconsent) : false,
        // 7 Dec: the four done / to-do flags show before the code (a returning person sees where he stopped).
        // Nothing personal: no name, no ID details, no payment amount; the link itself is the secret.
        progress: locked.steps,
        paymentOnLink: locked.paymentOnLink,
        selfieIdRequired: locked.selfieIdRequired,
        registered: locked.registered,
        // 23 Dec 2026: only the Rs 99 link names its amount here (the opening page's "Pay Rs 99" step); no other link does.
        ...(options.amountPaise ? { firstPaymentPaise: options.amountPaise } : {}),
        ...(options.paymentLink ? { paymentLink: true } : {}),
      };
    }
    const { status, latestPayment } = await this.computeStatus(seeker, paymentOnLink, selfieIdRequired, options.amountPaise);
    // Accepted an older terms / notice version: "We've updated our terms" comes first (rev 176).
    const legalStatus = status.currentStep !== 'consent' && this.legal ? await this.legal.status('job_seeker', seeker.id) : null;
    // Item 12 (3 Dec 2026): once he has agreed to the terms, his own printable copy (signed link, 7 days).
    const acceptanceId = this.legal ? await this.legal.latestAcceptanceId('job_seeker', seeker.id, 'job_seeker_terms') : null;
    return {
      forPerson: forJobSeeker(seeker),
      termsCopyUrl: acceptanceId ? legalCopyLink(acceptanceId) : null,
      ...status,
      receiptToken: status.payment.paymentId ? receiptToken(status.payment.paymentId) : null,
      payPageToken: latestPayment && latestPayment.status === 'pending' && status.payment.upiReference
        ? await ensurePayPageToken(this.prisma, latestPayment.id)
        : null,
      reconsent: legalStatus?.needsReconsent ? legalStatus : null,
      ...(options.paymentLink ? { paymentLink: true } : {}),
    };
  }

  /** The step flags and payment state of one job seeker (shared by the locked and the opened page). */
  private async computeStatus(seeker: {
    id: string; name: string; code: string; phone: string; messageLanguage: string | null; photoStoragePath: string | null;
    paymentReceivedAt: Date | null; guaranteeStartsAt: Date | null; status: string; termsAcceptedAt: Date | null;
    guaranteeFloorPaise: number | null; dateOfBirth: Date | null; storeReview?: boolean;
  }, paymentOnLink = true, selfieIdRequired = true, amountOverridePaise?: number) {
    const [policy, consents, latestVerification, latestPayment, under18Stop, anyVerified] = await Promise.all([
      this.pricing.current(),
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, granted: true, withdrawnAt: null },
        select: { purpose: true, noticeVersion: true },
      }),
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id },
        orderBy: { createdAt: 'desc' },
        select: { status: true, nameMatches: true, isAdult: true, failureReason: true, vendor: true, anotherIdRequestedAt: true },
      }),
      this.prisma.payment.findFirst({
        where: { jobSeekerId: seeker.id, type: 'activation' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, upiReference: true, expectedAmountPaise: true, payerUtrHint: true, confirmedAt: true },
      }),
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
        select: { id: true },
      }),
      // Any verified check counts (guarantee-start.ts PASSED_ID_WHERE), not only the latest.
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id, status: 'verified', nameMatches: true, isAdult: true },
        select: { id: true },
      }),
    ]);
    const now = this.clock.now();
    // Owner, 22 Dec 2026: an open request for another amount than this link asks (a Rs 499 request left open, the Rs 99 link opened,
    // or the other way round) is not shown: the page asks him to agree again and the new request replaces it. Never when he says he paid.
    const askedPaise = amountOverridePaise ?? policy.activationFeePaise;
    const openForOtherAmount = latestPayment?.status === 'pending' && !latestPayment.payerUtrHint
      && latestPayment.expectedAmountPaise !== null && latestPayment.expectedAmountPaise !== askedPaise;
    // 28 Dec 2026: the Rs 99 and Rs 499 requests can both be open (show the one this link asks), and paying one closes the
    // other (a closed request must never hide the payment that was made).
    const otherRow = openForOtherAmount
      ? { status: 'pending' as const, expectedAmountPaise: askedPaise }
      : latestPayment?.status === 'failed' && seeker.paymentReceivedAt ? { status: 'succeeded' as const } : null;
    let shownPayment = openForOtherAmount ? null : latestPayment;
    if (otherRow) {
      const found = await this.prisma.payment.findFirst({
        where: { jobSeekerId: seeker.id, type: 'activation', ...otherRow },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, upiReference: true, expectedAmountPaise: true, payerUtrHint: true, confirmedAt: true },
      });
      if (found && found.status === otherRow.status && (!openForOtherAmount || found.expectedAmountPaise === askedPaise)) shownPayment = found;
    }
    const status = buildJourneyStatus({
      seeker: {
        ...seeker,
        isUnder18ByDateOfBirth: seeker.dateOfBirth ? calculateAge(seeker.dateOfBirth, now) < policy.adultMinimumAge : false,
      },
      grantedPurposes: consents.map((row) => row.purpose),
      grantedUnderCurrentNotice: consents.filter((row) => STILL_GOOD_NOTICE_VERSIONS.includes(row.noticeVersion)).map((row) => row.purpose),
      latestVerification,
      latestPayment: shownPayment,
      activationFeePaise: amountOverridePaise ?? policy.activationFeePaise,
      guaranteeDays: policy.jobSeekerGuaranteeDays,
      under18Stop: Boolean(under18Stop),
      // A store reviewer has no Indian ID to show and meets only the other reviewer's account (app-meeting idPassed).
      anyVerifiedCheck: Boolean(anyVerified) || seeker.storeReview === true,
      paymentOnLink,
      selfieIdRequired,
    });
    return { status, latestPayment: shownPayment };
  }
}
