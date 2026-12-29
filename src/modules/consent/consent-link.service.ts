import { PRODUCT_LANGUAGE, productLanguage } from '../../common/language/english-only';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { issueJourneyProof } from '../business-journey/journey-proof';
import { createHash } from 'crypto';
import { PublicLinkPurpose } from '@prisma/client';
import { isAppIssuedLink } from '../../common/customer-auth/app-payment';
import { PrismaService } from '../../common/prisma/prisma.service';
import { blocksFor } from '../call/contact-block';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { ConsentClock } from './consent-clock';
import { ConsentService } from './consent.service';
import { MessagingService } from '../message/messaging.service';
import { OtpService } from '../../common/otp/otp.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { DEFAULT_NOTICE_VERSION, JOB_SEEKER_CONSENT_PURPOSES, JOB_SEEKER_REQUIRED_CONSENT_PURPOSES, STILL_GOOD_NOTICE_VERSIONS } from './consent.constants';
import { PricingService } from '../pricing/pricing.service';
import {
  AgreementLanguage,
  AgreementTermsNumbers,
  maskAgreementPhone,
  PLAN_RECORD_LABELS,
  renderSignedAgreementDocument,
} from './business-agreement.template';
import { LegalDocumentService, LegalStatus } from '../legal/legal-document.service';
import { formatIstDateTime } from '../legal/legal-dates';
import { AGREEMENT_DOCUMENT_STORAGE, AgreementDocumentStorage } from './agreement-document.storage';
import { AuditService } from '../../common/audit/audit.service';
import { BusinessVerificationService } from '../business/business-verification.service';
import { BusinessOwnerPhotoService, OwnerPhotoState } from '../business/business-owner-photo.service';
import { BusinessOwnerCheckService } from '../business/business-owner-check.service';
import { publicPageLink, PublicPage } from '../../common/public-pages';
import { renderTemplate } from '../message/whatsapp-templates';
import { isBanned } from '../../common/banned/not-banned';
import { BANNED_MESSAGE } from '../conduct/permanent-ban.check';
import { NotSent, whyNotSent } from '../message/link-not-sent';
import { PublicOtpLimiter } from '../../common/public-otp-limiter.service';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { linkTargetPhone, maskedNumber, noCodeProofOn, separateNumberWarning, type ProofSubjectType } from '../../common/number-proof';
import {
  pageGateAnswerBody,
  PageGateKind,
  PageGateLink,
  PageGateService,
  PageRequestContext,
  TickProof,
} from '../../common/page-gate/page-gate.service';
import { normaliseIndianMobile } from '../../common/phone/indian-mobile';
import { PROOF_LABELS } from '../../common/number-proof';
import { JobSeekerFlowEvents } from '../job-seeker/job-seeker-flow-events';
import { AGREEMENT_RECEIPT_TEMPLATE, agreementReceiptText } from './agreement-receipt';

/**
 * Agreement links sent to a business owner by SMS (rev 188; rev 192 fix S2): at most one a
 * minute and five in 24 hours per business, on every path that sends one (the business form's
 * first link, the office, "Resend agreement link" in Laboura Field). One counter: the
 * business's live (not withdrawn) agreement links created in the last 24 hours.
 */
export const AGREEMENT_LINK_MIN_GAP_MS = 60 * 1000;
export const AGREEMENT_LINK_MAX_PER_DAY = 12; // Owner, 18 Dec 2026: "change it to 1–12" (was 5).
export const AGREEMENT_LINK_WINDOW_MS = 24 * 3600 * 1000;

export type AgreementLinkWindow = { allowedNow: boolean; retryAt: Date | null; limit: 'gap' | 'day' | null };

/** Whether another agreement link may be sent now, from the links of the last 24 hours (newest first). */
export function agreementLinkWindow(recentLinks: Date[], now: Date): AgreementLinkWindow {
  const latest = recentLinks[0];
  if (latest && now.getTime() - latest.getTime() < AGREEMENT_LINK_MIN_GAP_MS) {
    return { allowedNow: false, retryAt: new Date(latest.getTime() + AGREEMENT_LINK_MIN_GAP_MS), limit: 'gap' };
  }
  if (recentLinks.length >= AGREEMENT_LINK_MAX_PER_DAY) {
    const oldest = recentLinks[AGREEMENT_LINK_MAX_PER_DAY - 1];
    return { allowedNow: false, retryAt: new Date(oldest.getTime() + AGREEMENT_LINK_WINDOW_MS), limit: 'day' };
  }
  return { allowedNow: true, retryAt: null, limit: null };
}

interface ConsentLinkTokenBase {
  token: string;
  expiresAt: Date;
  usedAt?: Date | null;
  createdAt: Date;
  /** "customer:<accountId>" when the link was issued to the signed-in person in the Laboura app. */
  issuedTo?: string | null;
  /** PublicLink id and the number the link was sent to (NO_CODE_PROOF: the page gate and the proof saved with each tick). */
  linkId?: string;
  linkPhone?: string | null;
}

/**
 * The status history reason when the registration link gives the last required
 * consent. 3 Dec 2026: the link goes on WhatsApp first (SMS as backup) or opens
 * in the app, so the reason names the link, not SMS. Older rows keep
 * "..._via_sms_link"; the job seeker history shows both the same way. The
 * consent method recorded on the consent (sms_link / in_app) is unchanged.
 */
export function consentStatusReason(nextStatus: 'consented' | 'active'): string {
  return nextStatus === 'active'
    ? 'all_required_consents_restored_via_registration_link'
    : 'all_required_consents_granted_via_registration_link';
}

/** Consent given on a link opened inside the Laboura app is recorded as in_app, not sms_link. */
export function consentMethodFor(record: { issuedTo?: string | null }): 'in_app' | 'sms_link' {
  return typeof record.issuedTo === 'string' && record.issuedTo.startsWith('customer:') ? 'in_app' : 'sms_link';
}

export type InterviewLinkPurpose = 'candidate_reply' | 'candidate_check' | 'owner_result';

export interface InterviewActionLinkRecord extends ConsentLinkTokenBase {
  subjectType: 'interview';
  interviewId: string;
  purpose: InterviewLinkPurpose;
  phone: string;
}

export type ConsentLinkTokenRecord = ConsentLinkTokenBase & (
  | { subjectType: 'job_seeker'; subjectId: string; jobSeekerId: string; resumable?: boolean }
  | {
      subjectType: 'business';
      subjectId: string;
      businessId: string;
      businessPhone: string;
      createdByStaffId: string;
      /** Owner, 21 Dec 2026: the call centre's agreement link (metadata onboardingOnly); with the switch off it needs no owner photos. */
      onboardingOnly?: boolean;
      agreement: AgreementTermsNumbers & {
        version: string;
        language: AgreementLanguage;
        termsHtml: string;
        termsHash: string;
        /** "In short" and the full text of termsHtml, for P04 (v1.1). */
        summaryHtml?: string;
        bodyHtml?: string;
        /** 1 Dec 2026: the ₹499 first-hire figures frozen with the text (links sent before have none). */
        firstHireFeePaise?: number;
        firstHireRefundDays?: number;
        /** Switch terms_two_part: the first-hire plan the frozen text's "Your plan" section was built from (links made while it was off have none). */
        planKey?: BusinessPlanKey;
        /** Switch terms_two_part: the "Your plan" box as plain lines, for the page (the same words are inside termsHtml). */
        planBox?: { title: string; lines: string[] };
      };
    }
  | {
      subjectType: 'referral';
      subjectId: string;
      referralId: string;
      partnerPhone: string;
      partnerName: string;
      createdByStaffId: string;
      terms: {
        referralPayoutPaise: number;
        version: string;
        language: AgreementLanguage;
        termsHtml: string;
        termsHash: string;
        summaryHtml?: string;
        bodyHtml?: string;
      };
    }
  | InterviewActionLinkRecord
);

/** The page gate's answer as the pages get it: `state`, and a `pass` only when a new one was just issued. */
export type PageGateBody = ReturnType<typeof pageGateAnswerBody>;

export interface SubmitConsentDto {
  token: string;
  /** Empty with NO_CODE_PROOF=on: the number proof on file replaces the code. */
  otpRequestId: string;
  otpCode?: string;
  purposes: string[];
  language?: string;
  signedName?: string;
  /** sha256 of the terms text the page showed (GET /legal/documents/:key → hash); a mismatch is refused. */
  textHash?: string;
}

/** The terms text changed (Settings or a new version) while the person was reading it. */
export const TERMS_TEXT_CHANGED_MESSAGE = 'The terms have changed while you were reading. Please read the updated text and accept again.';

export type ConsentLinkDetails =
  | {
      valid: true;
      subjectType: 'business';
      businessId: string;
      businessName: string;
      maskedPhone: string;
      preferredLanguage: AgreementLanguage;
      agreementTermsHtml: string;
      /** v1.1: the "In short" box and the full text shown under "Read the full terms". */
      agreementSummaryHtml: string | null;
      agreementBodyHtml: string | null;
      /** Switch terms_two_part: the "Your plan" box (title and plain lines) of the plan this link was built for. Absent while the switch is off. */
      yourPlan?: { title: string; lines: string[] };
      version: string;
      /** The version this business accepted before (re-signing a newer version), if any. */
      previousVersion: string | null;
      /** Pre-fills "Your full name" (P04); the signer can change it. */
      ownerName: string | null;
      /** The numbers frozen when the link was sent, for the summary cards (P04). */
      terms: { feePercent: number; gstPercent: number; noBypassMonths: number; noBypassPenaltyPercent: number };
      guarantee: { replacementWindowDays: number; maxFreeReplacements: number; replacementSearchDays: number };
      /** 1 Dec 2026: the ₹499 first hire, when this agreement version asks for it (1.3 and later). */
      firstHire: { feePaise: number; refundDays: number } | null;
      /** 25 Nov (rev 211, B1): the owner's live photos taken so far; signing waits for both. */
      ownerPhotos: OwnerPhotoState | null;
      /** Owner, 21 Dec 2026: false on a call-centre agreement link while the switch is off (ownerPhotos is then null). */
      ownerPhotosRequired: boolean;
      /** NO_CODE_PROOF only: the page gate's answer (a new pass the browser keeps). Absent with the setting off. */
      pageGate?: PageGateBody;
    }
  | {
      valid: true;
      subjectType: 'job_seeker';
      jobSeekerId: string;
      candidateName: string;
      phone: string;
      preferredLanguage: string;
      currentStep: 'consent' | 'selfie' | 'id_check' | 'payment' | 'complete';
      otpRequired: false;
      /** Accepted an older version of the terms / consent notice: the blocking re-consent screen first. */
      reconsent: LegalStatus | null;
      pageGate?: PageGateBody;
    }
  | {
      valid: true;
      subjectType: 'job_seeker';
      otpRequired: true;
      maskedPhone: string;
      preferredLanguage: string;
    }
  | {
      valid: true;
      subjectType: 'referral';
      otpRequired: true;
      maskedPhone: string;
      preferredLanguage: AgreementLanguage;
    }
  | {
      valid: true;
      subjectType: 'referral';
      otpRequired: false;
      referralId: string;
      partnerName: string;
      maskedPhone: string;
      preferredLanguage: AgreementLanguage;
      termsHtml: string;
      summaryHtml: string | null;
      bodyHtml: string | null;
      version: string;
      referralPayoutPaise: number;
      reconsent: LegalStatus | null;
      pageGate?: PageGateBody;
    }
  | {
      /**
       * NO_CODE_PROOF only: the page is closed (no proof of the number yet, or two phones already hold it). Nothing about the
       * person is shown, only the masked number the link went to and what the browser should do (`pageGate.state`).
       */
      valid: true;
      subjectType: 'business' | 'job_seeker' | 'referral';
      otpRequired: false;
      pageClosed: true;
      pageGate: PageGateBody;
      maskedPhone: string;
      preferredLanguage: string;
    };

/** How a link goes out: SMS (default) or WhatsApp with SMS as fallback (21 Nov, rev 202). */
export type LinkSendChannel = 'sms' | 'whatsapp';

/**
 * Extra options for a link sent on WhatsApp (21 Nov review): the number the
 * person wrote from (a WhatsApp conversation) and the agent who pressed the
 * button, kept on the message (relatedType 'sent_by_staff') so a later delivery
 * failure can tell them and send the link by SMS instead.
 */
export interface LinkSendExtras {
  recipientPhone?: string;
  sentByStaffId?: string;
  /**
   * false: the SMS is not the message leg of a no-pickup hit (the fallback for a
   * WhatsApp link that failed later). The WhatsApp branch never counts.
   */
  contactAttempt?: boolean;
  /** false: the caller writes the line in the person's chat itself (the chat's own "send link" button). */
  chatNote?: boolean;
}

/** What a sent link is called in the chat (the link itself is never stored: it opens the person's page). */
export const LINK_CHAT_LABEL: Record<string, string> = {
  consent_link: 'Registration link',
  js_consent_link: 'Registration link',
  js_pay_first: 'Payment link',
  js_pay_full: 'Payment link',
  first_payment_link: 'Payment link',
  agreement_link: 'Agreement link',
  referral_terms_link: 'Partner terms link',
};

/** MessageLog.relatedType of a link an agent sent on WhatsApp: relatedId is the agent. */
export const LINK_SENT_BY_STAFF = 'sent_by_staff';
/** metadata.issuedTo of a link made with "Copy link" it is sent to nobody, so it never uses up the sending limit. */
export const COPIED_LINK = 'copied';

import { agreementAsksFirstHirePayment } from '../first-hire/first-hire.rules';
import { firstHireChoice } from '../first-hire/first-hire-choice';
import type { BusinessPlanKey } from '../legal/content/two-part-terms.en';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { firstPaymentPaiseOf } from './first-payment';
import { assertOwnNumber } from '../pay-links/own-number';
import { templateApproved } from '../message/template-approval';
import { linkTakesPayment } from '../job-seeker/registration-journey';
@Injectable()
export class ConsentLinkService {
  private readonly logger = new Logger(ConsentLinkService.name);
  private readonly processingTokens = new Set<string>();
  private ttlMs = 24 * 60 * 60 * 1000; // 24 hours
  /** Set only by setTtlMs (tests); otherwise Settings → registrationLinkValidHours decides. */
  private registrationTtlOverrideMs: number | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly publicLinks: PublicLinkStoreService,
    private readonly clock: ConsentClock,
    private readonly consentService: ConsentService,
    private readonly messagingService: MessagingService,
    private readonly otpService: OtpService,
    private readonly pricingService: PricingService,
    private readonly auditService: AuditService,
    private readonly businessVerificationService: BusinessVerificationService,
    @Inject(AGREEMENT_DOCUMENT_STORAGE) private readonly agreementStorage: AgreementDocumentStorage,
    private readonly otpLimiter: PublicOtpLimiter,
    private readonly legal: LegalDocumentService,
    @Optional() private readonly ownerPhotos?: BusinessOwnerPhotoService,
    @Optional() private readonly ownerChecks?: BusinessOwnerCheckService,
    @Optional() private readonly pageGate?: PageGateService,
    /** Owner, 21 Dec 2026: the call centre's agreement link needs no owner photos while the selfie/ID switch is off. */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
  ) {}

  /** Does THIS agreement link still ask for the owner's selfie and shop photo before signing? */
  private async ownerPhotosRequired(record: { onboardingOnly?: boolean; businessId: string; issuedTo?: string | null }): Promise<boolean> {
    // Owner, 27 Dec 2026: in the app the agreement is read and signed at the sign-up. The shop check, with its live photo, still comes before the first payment.
    if (await this.signsInApp(record)) return false;
    // 26 Dec 2026: the shop check in the Laboura app (its own live photo, or staff's call) comes before the agreement there.
    const business = await this.prisma.business.findUnique({ where: { id: record.businessId }, select: { appCheckStatus: true } });
    if (business?.appCheckStatus) return false;
    return this.registrationSteps ? this.registrationSteps.requiredForAgreementLink(record.onboardingOnly ? { onboardingOnly: true } : {}) : true;
  }

  /** The owner signs inside the Laboura app while its paid interviews are on: the app's own wording and its own shop check. */
  private async signsInApp(record: { issuedTo?: string | null }): Promise<boolean> {
    return isAppIssuedLink({ issuedTo: record.issuedTo }) && (await this.legal.appInterviewsOn());
  }

  setTtlMs(ttlMs: number) {
    this.ttlMs = ttlMs;
    this.registrationTtlOverrideMs = ttlMs;
  }

  /** C-Pricing "Registration link valid" (PricingPolicy.registrationLinkValidHours, 48 by default). */
  private async registrationTtl(allowOverride = true): Promise<number> {
    if (allowOverride && this.registrationTtlOverrideMs !== null) return this.registrationTtlOverrideMs;
    const policy = await this.pricingService.current();
    const hours = Number.isInteger(policy.registrationLinkValidHours) && policy.registrationLinkValidHours > 0 ? policy.registrationLinkValidHours : 48;
    return hours * 60 * 60 * 1000;
  }

  createInterviewActionToken(
    interviewId: string,
    purpose: InterviewLinkPurpose,
    phone: string,
    expiresAt: Date,
  ): Promise<string> {
    const linkPurpose: Record<InterviewLinkPurpose, PublicLinkPurpose> = {
      candidate_reply: 'offer_reply',
      candidate_check: 'interview_candidate_result',
      owner_result: 'interview_owner_result',
    };
    return this.publicLinks.create({
      purpose: linkPurpose[purpose], subjectType: 'interview', subjectId: interviewId,
      phone, expiresAt, metadata: { interviewPurpose: purpose },
    }).then(({ token }) => token);
  }

  async validateInterviewActionToken(token: string, purpose: InterviewLinkPurpose): Promise<InterviewActionLinkRecord> {
    const record = await this.validateToken(token);
    if (record.subjectType !== 'interview' || record.purpose !== purpose) {
      throw new BadRequestException('Invalid interview link token');
    }
    return record;
  }

  /**
   * 5 Dec (PR 270 review): an interview link that was already used, for READING only (never for a
   * new reply). Revoked or expired links, other purposes and links without a phone open nothing.
   * The caller decides whether the used link may show anything (e.g. a late "yes" waiting for a
   * new time).
   */
  async readUsedInterviewActionToken(token: string, purpose: InterviewLinkPurpose): Promise<{ interviewId: string }> {
    let row: Awaited<ReturnType<PublicLinkStoreService['findByTokenAllowingUsed']>>;
    try {
      row = await this.publicLinks.findByTokenAllowingUsed(token, this.clock.now());
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException('Invalid consent link token');
      if (error instanceof BadRequestException && error.message === 'Public link has expired') throw new BadRequestException('Consent link has expired');
      throw error;
    }
    const linkPurpose: Record<InterviewLinkPurpose, string> = {
      candidate_reply: 'offer_reply',
      candidate_check: 'interview_candidate_result',
      owner_result: 'interview_owner_result',
    };
    if (row.subjectType !== 'interview' || row.purpose !== linkPurpose[purpose] || !row.phone) {
      throw new BadRequestException('Invalid interview link token');
    }
    return { interviewId: row.subjectId };
  }

  async consumeInterviewActionToken(token: string, purpose: InterviewLinkPurpose): Promise<InterviewActionLinkRecord> {
    const record = await this.validateInterviewActionToken(token, purpose);
    await this.publicLinks.markUsed(token, this.clock.now());
    return record;
  }

  async verifyInterviewOwnerOtp(token: string, requestId: string, code: string): Promise<InterviewActionLinkRecord> {
    const record = await this.validateInterviewActionToken(token, 'owner_result');
    const validCode = await this.otpService.verifyOtp(requestId, code);
    // AC-3: only a code sent from this link's own page, used up by this result.
    const belongsToOwner = validCode && await this.otpService.consumeVerifiedForPage(requestId, record.phone, token);
    if (!belongsToOwner) throw new BadRequestException('Valid owner OTP is required to record an interview result');
    return record;
  }

  /**
   * `options.sms: false` (customer app): the link is opened by the signed-in
   * person inside the app, so no SMS is sent; everything else is the same.
   */
  /**
   * 21 Nov fixes (call results): no link goes by SMS to someone marked "do not call" or to a
   * number marked wrong (src/modules/call/contact-block.ts). A link opened inside the person's
   * own app is not a send.
   */
  private async refuseBlocked(subjectType: 'job_seeker' | 'business' | 'referral', subjectId: string): Promise<void> {
    const blocks = await blocksFor(this.prisma, { subjectType, subjectId });
    if (blocks.has('do_not_call')) {
      throw new ConflictException({ message: 'They asked not to be contacted (do not call): no link is sent. A Team Lead can lift it if they ask again.', reason: 'do_not_call' });
    }
    if (blocks.has('wrong_number')) {
      throw new ConflictException({ message: 'This number was marked as a wrong number: no link is sent until the number is corrected.', reason: 'wrong_number' });
    }
  }

  /**
   * registrationOnly (owner, 20 Dec 2026): the free registration link from the call centre — consent, selfie and
   * ID check, no payment. Without it the link keeps the payment inside (field agents, the customer app, and the
   * payment link an agent sends by hand: createPaymentLink).
   */
  async createLink(jobSeekerId: string, options: { sms?: boolean; issuedTo?: string; revokeOthers?: boolean; channel?: LinkSendChannel; registrationOnly?: boolean; firstPayment?: boolean } & LinkSendExtras = {}) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    }
    // A banned person gets no consent or payment link, sent or copied.
    if (isBanned(seeker)) throw new ForbiddenException(BANNED_MESSAGE);
    // 21 Nov fixes (call results): nothing is sent to someone marked "do not call" or to a number
    // marked wrong (src/modules/call/contact-block.ts). A link opened inside his own app is not a send.
    if (options.sms !== false) await this.refuseBlocked('job_seeker', seeker.id);

    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + (await this.registrationTtl()));
    // A link opened inside the app (revokeOthers: false) leaves the agent's SMS link working.
    // A link sent on WhatsApp leaves the earlier one working too (WhatsApp may fail it later).
    if (options.revokeOthers !== false && options.channel !== 'whatsapp') await this.publicLinks.revokeActive('registration', 'job_seeker', seeker.id, now);
    const dest = await this.linkDestination('job_seeker', seeker.id, seeker.phone, options);
    // Owner, 28 Dec 2026: a link that asks for money keeps the amount it was sent with.
    const payKind = options.firstPayment ? 'first' as const : options.registrationOnly ? null : 'full' as const;
    const amountPaise = payKind
      ? await this.pricingService.current().then((p) => (payKind === 'first' ? p.firstPaymentPaise : p.activationFeePaise))
      : null;
    // The first payment and the full fee have their own messages; a free link stays the registration link.
    const template = payKind === 'first' ? 'js_pay_first'
      : payKind === 'full' && options.issuedTo === 'payment_link' ? 'js_pay_full'
      : templateApproved('js_consent_link') ? 'js_consent_link' : 'consent_link';
    const { token, id } = await this.publicLinks.create({
      purpose: 'registration', subjectType: 'job_seeker', subjectId: seeker.id,
      phone: dest.phone, createdByStaffId: options.sentByStaffId, expiresAt, metadata: { resumable: true, ...(options.issuedTo ? { issuedTo: options.issuedTo } : {}), ...(options.registrationOnly ? { registrationOnly: true } : {}), ...(payKind ? { payKind, amountPaise } : {}), ...(payKind === 'first' ? { firstPaymentPaise: amountPaise } : {}) },
    });

    // Send single-use link via SMS ("Send on WhatsApp", rev 202: WhatsApp first, SMS as fallback)
    const { sentBy, ...notSent } = options.sms === false ? { sentBy: null } : await this.sendLinkMessage(options.channel, {
      template,
      subjectType: 'job_seeker',
      subjectId: seeker.id,
      // Only what the message's own text names: the approved consent_link has the link and nothing else.
      variables: {
        ...(template === 'consent_link' ? {} : { firstName: seeker.name.trim().split(/\s+/)[0] ?? seeker.name }),
        ...(template !== 'consent_link' && amountPaise ? { amount: String(amountPaise / 100) } : {}),
        token,
        link: publicPageLink('registration', token),
      },
    }, dest.extras);

    // NOTE: Job seeker's phone number must NEVER appear in this response. The token
    // is for the customer app (opened in-app); staff routes strip it (AC-3).
    return {
      success: true,
      token,
      linkId: id,
      expiresAt,
      sentBy,
      ...notSent,
      ...(dest.goesTo ? { linkGoesTo: dest.goesTo } : {}),
    };
  }

  /**
   * Owner, 20 Dec 2026: a link the software sends by itself (a reminder, a nudge, a fresh link after another ID was
   * asked for) is of the same kind as the person's latest registration link: a field agent's link keeps the payment
   * inside, the call centre's stays free. No earlier link: free.
   */
  async latestLinkIsRegistrationOnly(jobSeekerId: string): Promise<boolean> {
    const latest = await this.prisma.publicLink.findFirst({
      where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: jobSeekerId },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true },
    });
    return latest ? !linkTakesPayment(latest.metadata) : true;
  }

  /**
   * 23 Dec 2026: a reminder or fresh link keeps the kind of the person's latest link, the Rs 99 payment link included
   * (it used to come back as the Rs 499 link with the selfie and ID steps). No earlier link: the free registration link.
   */
  async latestLinkKind(jobSeekerId: string): Promise<{ registrationOnly: boolean; firstPayment: boolean }> {
    const latest = await this.prisma.publicLink.findFirst({
      where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: jobSeekerId },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true },
    });
    if (!latest) return { registrationOnly: true, firstPayment: false };
    return { registrationOnly: !linkTakesPayment(latest.metadata), firstPayment: firstPaymentPaiseOf(latest.metadata) !== null };
  }

  /** Owner, 20 Dec 2026: the kind of a business's latest agreement link (onboarding only, or with the payment inside). */
  async latestAgreementLinkIsOnboardingOnly(businessId: string): Promise<boolean> {
    const latest = await this.prisma.publicLink.findFirst({
      where: { purpose: 'business_agreement', subjectType: 'business', subjectId: businessId },
      orderBy: { createdAt: 'desc' },
      select: { metadata: true },
    });
    return isOnboardingOnlyLink(latest?.metadata);
  }

  /**
   * Owner, 20 Dec 2026: "Send payment link" — the agent sends it by hand. It is the registration link with the
   * payment inside. Owner, 21 Dec 2026 ("two links will be shown at the same time"): it can go from the start,
   * beside the registration link. Consent always comes before any payment or data use, so a payment link sent
   * before consent and the selfie are done opens at consent, then the selfie, then the ₹499 (terms, tick, UPI);
   * with both done it opens straight at the ₹499. An ID check still to do comes after the payment, as before.
   * Refused once he has paid, while his trade has no salary floor, and for someone under 18.
   */
  async createPaymentLink(jobSeekerId: string, options: { sms?: boolean; channel?: LinkSendChannel; revokeOthers?: boolean; firstPayment?: boolean } & LinkSendExtras = {}) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: jobSeekerId },
      select: { id: true, paymentReceivedAt: true, guaranteeFloorPaise: true, dateOfBirth: true },
    });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    if (seeker.paymentReceivedAt) throw new ConflictException({ message: 'He has already paid: no payment link is needed.', reason: 'already_paid' });
    if (seeker.guaranteeFloorPaise === null) {
      throw new ConflictException({ message: 'His trade is new and has no salary floor yet: the payment link can go once the trade is added to the list.', reason: 'waiting_for_trade' });
    }
    const policy = await this.pricingService.current();
    if (seeker.dateOfBirth && calculateAge(seeker.dateOfBirth, this.clock.now()) < policy.adultMinimumAge) {
      throw new ConflictException({ message: 'He is under 18: registration stops before any payment.', reason: 'under_18' });
    }
    return this.createLink(seeker.id, { ...options, issuedTo: 'payment_link' });
  }

  /**
   * Owner, 22 Dec 2026: Meta caps the template messages, so an agent can copy the person's link and paste it into the chat
   * (after asking the person to send "Hi" on WhatsApp). Makes a fresh link, sends nothing, and returns the text to paste.
   * kind 'registration' = the consent link; 'first_payment' and 'payment' = the first-payment and full-fee links (same rules as sending
   * them). Owner, 28 Dec 2026: the link is bound to his record; `recipientPhone` can only be a number saved on it. A person marked "do not
   * call" or a wrong number gets none. Audited. The earlier links keep working.
   */
  async copyableLink(jobSeekerId: string, kind: 'registration' | 'payment' | 'first_payment', staff: { id: string; role: string }, recipientPhone?: string) {
    await this.refuseBlocked('job_seeker', jobSeekerId);
    const extras = { sms: false, channel: 'whatsapp' as const, sentByStaffId: staff.id, ...(recipientPhone ? { recipientPhone } : {}) };
    const created = kind === 'first_payment'
      ? await this.createPaymentLink(jobSeekerId, { ...extras, firstPayment: true })
      : kind === 'payment'
      ? await this.createPaymentLink(jobSeekerId, extras)
      : await this.createLink(jobSeekerId, { ...extras, registrationOnly: staff.role !== 'field_agent' });
    const link = publicPageLink('registration', created.token);
    await this.auditService.log({
      actorId: staff.id,
      action: 'job_seeker.link_copied',
      entityType: 'job_seeker',
      entityCode: jobSeekerId,
      after: { kind },
      reason: 'Copy link to paste in the chat',
    });
    // Owner, 22 Dec 2026: the payment copy must not read like the consent copy. The payment link opens at consent, then the
    // selfie, then ends with the payment; the registration link stops after consent. Each gets its own words.
    const text = kind === 'first_payment'
      ? renderTemplate('first_payment_link', { link })
      : kind === 'payment'
      ? `Your Laboura payment link: ${link} It continues from the step you stopped at and ends with the payment.`
      : renderTemplate('consent_link', { link });
    return { link, text, expiresAt: created.expiresAt };
  }

  /**
   * Owner, 22 Dec 2026: "Copy link" for a business too. The owner's one link (sign, ID and proofs, vacancies; the same kind as
   * his latest link), made fresh and sent to nobody: the text is pasted in his WhatsApp chat. Refused for a "do not call" or
   * a wrong number. Audited. Links already sent keep working.
   */
  async copyableAgreementLink(businessId: string, staff: { id: string; role: string }) {
    await this.refuseBlocked('business', businessId);
    const earlier = await this.prisma.publicLink.count({ where: { purpose: 'business_agreement', subjectType: 'business', subjectId: businessId } });
    const onboardingOnly = earlier > 0 ? await this.latestAgreementLinkIsOnboardingOnly(businessId) : staff.role !== 'field_agent';
    const created = await this.createAgreementLink(businessId, staff.id, undefined, { sms: false, issuedTo: COPIED_LINK, sentByStaffId: staff.id, onboardingOnly });
    const link = publicPageLink('businessAgreement', created.token);
    await this.auditService.log({
      actorId: staff.id, action: 'business.link_copied', entityType: 'business', entityCode: businessId,
      after: { kind: 'agreement' }, reason: 'Copy link to paste in the chat',
    });
    return { link, text: renderTemplate('agreement_link', { link }), expiresAt: created.expiresAt };
  }

  /**
   * 23 Dec 2026: "Copy link" beside "Send terms link" on a referral partner: a fresh terms link, sent to nobody, to paste in the
   * partner's WhatsApp chat. Refused for a "do not call" or a wrong number. Audited. Links already sent keep working.
   */
  async copyableReferralTermsLink(referralId: string, staff: { id: string; role: string }) {
    await this.refuseBlocked('referral', referralId);
    const created = await this.createReferralTermsLink(referralId, staff.id, undefined, { sms: false, revokeOthers: false, issuedTo: COPIED_LINK, sentByStaffId: staff.id });
    const link = publicPageLink('referralRegistration', created.token);
    const referral = await this.prisma.referral.findUnique({ where: { id: referralId }, select: { code: true } });
    await this.auditService.log({
      actorId: staff.id, action: 'referral.link_copied', entityType: 'referral', entityCode: referral?.code ?? referralId,
      after: { kind: 'referral_terms' }, reason: 'Copy link to paste in the chat',
    });
    return { link, text: renderTemplate('referral_terms_link', { link, referralCode: referral?.code ?? '' }), expiresAt: created.expiresAt };
  }

  /**
   * 4 Dec 2026 (live test): a Team Lead (own team), a Manager (own tree) or the CEO may send the
   * terms link to someone on older terms — the same link and route as the agents' "Send terms link"
   * (POST /consent/links), audited. Rev 211 still holds for every other link: only agents send
   * registration links, so anyone already on the current terms (or who never did the first consent
   * step) is refused here.
   */
  async sendTermsLinkAsSenior(jobSeekerId: string, actor: { id: string; role: string }, channel?: LinkSendChannel, recipientPhone?: string) {
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { id: true, code: true, city: true } });
    if (!seeker) throw new NotFoundException(`Job seeker '${jobSeekerId}' not found`);
    const status = await this.legal.status('job_seeker', seeker.id);
    if (!status.needsReconsent) {
      throw new ForbiddenException('Team Leads, Managers and the CEO send only the terms link, to someone who accepted older terms. Other links are sent by the agents.');
    }
    const sent = await this.createLink(seeker.id, { channel, sentByStaffId: actor.id, registrationOnly: true, ...(recipientPhone ? { recipientPhone } : {}) });
    await this.auditService.log({
      actorId: actor.id,
      action: 'job_seeker.terms_link_sent',
      entityType: 'job_seeker',
      entityCode: seeker.code,
      city: seeker.city,
      after: { channel: channel ?? 'whatsapp', sentBy: sent.sentBy, acceptedVersion: status.acceptedVersion, currentVersion: status.currentVersion, byRole: actor.role },
      reason: 'Send terms link (updated terms)',
    });
    return sent;
  }

  /**
   * Where a link goes (owner NEW RULE, 13 Dec 2026). NO_CODE_PROOF=off: today's behaviour exactly, the record's main phone
   * (never the WhatsApp number). NO_CODE_PROOF=on: the number the person wrote from (a conversation), else the WhatsApp number
   * when one is set, else the main phone (`linkTargetPhone`); the link row holds that number, because the proof of the number
   * (their "Hi", or a recorded call) is checked for it. `goesTo` is what the agent's screen shows (masked, plain warning).
   */
  private async linkDestination(
    subjectType: ProofSubjectType,
    subjectId: string,
    mainPhone: string,
    extras: LinkSendExtras,
  ): Promise<{ phone: string; extras: LinkSendExtras; goesTo: { maskedPhone: string; separateNumber: boolean; warning: string | null } | null }> {
    // Owner, 28 Dec 2026: a job seeker's or business's link goes only to a number saved on their record.
    if (extras.recipientPhone && (subjectType === 'job_seeker' || subjectType === 'business')) await assertOwnNumber(this.prisma, subjectType, subjectId, extras.recipientPhone);
    if (!noCodeProofOn()) return { phone: mainPhone, extras, goesTo: null };
    const target = await linkTargetPhone(this.prisma, subjectType, subjectId);
    const named = extras.recipientPhone ? normaliseIndianMobile(extras.recipientPhone) : null;
    const phone = named ?? target?.phone ?? normaliseIndianMobile(mainPhone) ?? mainPhone;
    const separate = target ? phone !== target.mainPhone : false;
    return {
      phone,
      extras: { ...extras, recipientPhone: phone },
      goesTo: {
        maskedPhone: maskedNumber(phone),
        separateNumber: separate,
        warning: separate ? separateNumberWarning(phone) : null,
      },
    };
  }

  /**
   * Sends a link message (rev 211): WhatsApp first with SMS as backup
   * (MessagingService.sendPreferWhatsApp), or by SMS only with `channel: 'sms'`
   * ("Send by SMS", and the fallback for a WhatsApp that failed before the
   * backup existed). Returns the channel that carried it (null when nothing went out) and, then, why.
   */
  private async sendLinkMessage(
    channel: LinkSendChannel | undefined,
    message: { template: string; subjectType: string; subjectId: string; variables: Record<string, string> },
    extras: LinkSendExtras = {},
  ): Promise<{ sentBy: 'sms' | 'whatsapp' | null } & NotSent> {
    if (channel !== 'sms') {
      const result = await this.messagingService.sendPreferWhatsApp({
        ...message,
        contactAttempt: false,
        ...(extras.recipientPhone ? { recipientPhone: extras.recipientPhone } : {}),
        ...(extras.sentByStaffId ? { relatedType: LINK_SENT_BY_STAFF, relatedId: extras.sentByStaffId } : {}),
      });
      if (extras.sentByStaffId && extras.chatNote !== false) await this.noteLinkInChat(message, extras, result.whatsappMessageId ?? null, result.channel);
      return { sentBy: result.channel, ...whyNotSent(result) };
    }
    const row = await this.messagingService.send({
      channel: 'sms',
      ...message,
      ...(extras.contactAttempt === false ? { contactAttempt: false } : {}),
      ...(extras.recipientPhone ? { recipientPhone: extras.recipientPhone } : {}),
    });
    // A test double may answer nothing (treated as sent); failed or blocked (wrong number / do not call) is not sent.
    if (!row) return { sentBy: 'sms' };
    if (row.status === 'blocked') return { sentBy: null, notSentReason: 'blocked' };
    return { sentBy: row.status === 'failed' ? null : 'sms' };
  }

  /**
   * Owner, 22 Dec 2026: a link sent with a button on a profile left no trace in the person's chat, so nobody could see it
   * went or whether it arrived. One line in the chat, with the sender and Meta's id, so it gets its ticks. Only when the
   * person already has a chat. A problem here never undoes the send.
   */
  private async noteLinkInChat(message: { template: string; subjectType: string; subjectId: string }, extras: LinkSendExtras, messageLogId: string | null, channel: 'sms' | 'whatsapp' | null): Promise<void> {
    const label = LINK_CHAT_LABEL[message.template];
    if (!label) return;
    try {
      const chat = await this.prisma.whatsAppConversation.findFirst({
        where: extras.recipientPhone ? { phone: extras.recipientPhone } : { subjectType: message.subjectType, subjectId: message.subjectId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true },
      });
      if (!chat) return;
      const log = messageLogId ? await this.prisma.messageLog.findUnique({ where: { id: messageLogId }, select: { providerMessageId: true, errorCode: true } }) : null;
      const now = this.clock.now();
      const body = channel === 'whatsapp' ? `${label} sent` : channel === 'sms' ? `${label} sent by SMS (WhatsApp did not take it)` : `${label} did not go`;
      await this.prisma.whatsAppMessage.create({
        data: {
          conversationId: chat.id, direction: 'out', kind: 'template', body, templateName: message.template, status: channel ? 'sent' : 'failed',
          providerMessageId: channel === 'whatsapp' ? log?.providerMessageId ?? null : null, errorCode: channel ? null : log?.errorCode ?? null, sentByStaffId: extras.sentByStaffId ?? null, createdAt: now,
        },
      });
      await this.prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { lastMessageAt: now, lastMessagePreview: body } });
    } catch (error) {
      this.logger.warn(`The chat line for a sent link was not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The agreement link, in English (rev 193; a language an older client sends is ignored). */
  /**
   * onboardingOnly (owner, 20 Dec 2026): the call centre's business link is onboarding only — sign, ID and proofs,
   * confirm vacancies — with no payment; the agent sends the payment link separately. A field agent's link (and the
   * customer app's) keeps the ₹499 inside, as before.
   */
  async createAgreementLink(businessId: string, staffId: string | null, _requestedLanguage?: string, options: { sms?: boolean; issuedTo?: string; channel?: LinkSendChannel; onboardingOnly?: boolean } & LinkSendExtras = {}) {
    const language = productLanguage(_requestedLanguage);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    if (options.sms !== false) await this.refuseBlocked('business', business.id);

    const policy = await this.pricingService.current();
    const numbers = {
      noBypassMonths: policy.noBypassMonths,
      noBypassPenaltyPercent: policy.noBypassPenaltyPercent,
      feePercent: policy.placementFeePercent,
      gstPercent: policy.gstPercent,
    };
    const agreementLanguage: AgreementLanguage = language;
    // Switch terms_two_part (on): the "Your plan" section is built from the plan the agent set; off: no plan, the text is as before.
    // Signed inside the app with paid interviews on: the app's own wording, which has both plans in it.
    const app = isAppIssuedLink({ issuedTo: options.issuedTo }) && (await this.legal.appInterviewsOn());
    const planKey: BusinessPlanKey | undefined = !app && (await this.legal.twoPartOn()) ? (await firstHireChoice(this.prisma, policy, business.id))?.plan : undefined;
    // The FULL v1.1 agreement (S1), with the numbers frozen as of today.
    const rendered = await this.legal.render('business_agreement', agreementLanguage, {
      placementFeePercent: numbers.feePercent,
      gstPercent: numbers.gstPercent,
      noBypassMonths: numbers.noBypassMonths,
      noBypassPenaltyPercent: numbers.noBypassPenaltyPercent,
    }, policy, app ? { app } : planKey ? { plan: planKey } : {});
    const termsHtml = rendered.html;
    const termsHash = rendered.hash;
    const now = this.clock.now();
    const sendsSms = options.sms !== false;
    if (sendsSms) await this.assertAgreementLinkAllowed(business.id, now);
    const expiresAt = new Date(now.getTime() + this.ttlMs);
    const dest = await this.linkDestination('business', business.id, business.phone, options);
    const { token, id: linkId } = await this.publicLinks.create({
      purpose: 'business_agreement', subjectType: 'business', subjectId: business.id,
      phone: dest.phone, language, createdByStaffId: staffId ?? undefined, expiresAt,
      metadata: { ...(options.issuedTo ? { issuedTo: options.issuedTo } : {}), ...(options.onboardingOnly ? { onboardingOnly: true } : {}), agreement: {
        ...numbers,
        version: rendered.version,
        language: agreementLanguage,
        termsHtml,
        termsHash,
        summaryHtml: rendered.summaryHtml,
        bodyHtml: rendered.bodyHtml,
        // The first-hire figures the rendered text shows, so the page's cards never differ from it.
        firstHireFeePaise: policy.firstHireFeePaise,
        firstHireRefundDays: policy.firstHireRefundDays,
        ...(planKey ? { planKey } : {}),
        ...(rendered.box ? { planBox: rendered.box } : {}),
      } },
    });

    // One-link onboarding (16 Dec 2026): the first link makes the journey start (never moved back by a resend).
    await this.prisma.business.updateMany({ where: { id: business.id, journeyStartedAt: null }, data: { journeyStartedAt: now } });

    // Rev 188: the answer says whether the SMS went, so no screen has to swallow a failure.
    const { sentBy, ...notSent } = !sendsSms ? { sentBy: null } : await this.sendLinkMessage(options.channel, {
      template: 'agreement_link',
      subjectType: 'business',
      subjectId: business.id,
      variables: { token, link: publicPageLink('businessAgreement', token) },
    }, dest.extras);
    // smsSent keeps its name for the screens: "the link reached the owner" (by SMS or WhatsApp).
    const smsSent = sendsSms ? sentBy !== null : null;
    if (smsSent === false) {
      // Nothing reached the owner (staff never get the token): the link is withdrawn, so it
      // never counts towards the limit and the previous link stays the live one.
      await this.prisma.publicLink.updateMany({ where: { id: linkId, usedAt: null }, data: { revokedAt: now } });
    }
    return { success: true, token, expiresAt, linkId, smsSent, sentBy, ...notSent, ...(dest.goesTo ? { linkGoesTo: dest.goesTo } : {}) };
  }

  /**
   * Switch terms_two_part: the agreement text is frozen when the link is made, but its "Your plan" section must match the plan
   * the agent has set NOW. A link built with a plan (planKey) whose plan was changed afterwards is rebuilt once, with the
   * numbers it was frozen with, before the owner reads or signs it. A link without a planKey (made while the switch was
   * off) and a switch that is off leave the frozen text exactly as it is.
   */
  private async agreementFollowingPlan(linkId: string, metadata: Record<string, unknown>, businessId: string): Promise<Extract<ConsentLinkTokenRecord, { subjectType: 'business' }>['agreement']> {
    const frozen = metadata.agreement as Extract<ConsentLinkTokenRecord, { subjectType: 'business' }>['agreement'];
    if (!frozen?.planKey || !(await this.legal.twoPartOn())) return frozen;
    const policy = await this.pricingService.current();
    const now = (await firstHireChoice(this.prisma, policy, businessId))?.plan;
    if (!now || now === frozen.planKey) return frozen;
    const numbers: Record<string, number> = {
      placementFeePercent: frozen.feePercent,
      gstPercent: frozen.gstPercent,
      noBypassMonths: frozen.noBypassMonths,
      noBypassPenaltyPercent: frozen.noBypassPenaltyPercent,
    };
    if (frozen.firstHireFeePaise !== undefined) numbers.firstHireFeePaise = frozen.firstHireFeePaise;
    if (frozen.firstHireRefundDays !== undefined) numbers.firstHireRefundDays = frozen.firstHireRefundDays;
    const rendered = await this.legal.render('business_agreement', frozen.language, numbers, policy, { plan: now });
    const rebuilt = { ...frozen, termsHtml: rendered.html, termsHash: rendered.hash, summaryHtml: rendered.summaryHtml, bodyHtml: rendered.bodyHtml, planKey: now, ...(rendered.box ? { planBox: rendered.box } : {}) };
    const nextMetadata = Object.assign({}, metadata, { agreement: rebuilt });
    await this.prisma.publicLink.update({ where: { id: linkId }, data: { metadata: nextMetadata as never } });
    return rebuilt;
  }

  /** The business's agreement links that count towards the limit (newest first). */
  async recentAgreementLinks(businessId: string, now: Date): Promise<Date[]> {
    const rows = await this.prisma.publicLink.findMany({
      where: {
        purpose: 'business_agreement',
        subjectType: 'business',
        subjectId: businessId,
        revokedAt: null,
        createdAt: { gt: new Date(now.getTime() - AGREEMENT_LINK_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, metadata: true },
    });
    return rows.filter((r) => (r.metadata as { issuedTo?: string } | null)?.issuedTo !== COPIED_LINK).map((r) => r.createdAt);
  }

  /** Rev 192 fix S2: the shared per-business limit, checked before any agreement link is sent by SMS. */
  async assertAgreementLinkAllowed(businessId: string, now: Date = this.clock.now()): Promise<void> {
    const window = agreementLinkWindow(await this.recentAgreementLinks(businessId, now), now);
    if (window.allowedNow) return;
    throw codedError(
      HttpStatus.TOO_MANY_REQUESTS,
      window.limit === 'gap' ? 'AGREEMENT_RESEND_TOO_SOON' : 'AGREEMENT_RESEND_LIMIT',
      window.limit === 'gap'
        ? 'A link was just sent. Wait a minute before sending another.'
        : `At most ${AGREEMENT_LINK_MAX_PER_DAY} agreement links a day for one business.`,
      { retryAt: window.retryAt?.toISOString() ?? null },
    );
  }

  /** The referral partner terms link, in English (rev 193; a language an older client sends is ignored). */
  async createReferralTermsLink(referralId: string, staffId: string | null, _requestedLanguage?: string, options: { sms?: boolean; issuedTo?: string; revokeOthers?: boolean; channel?: LinkSendChannel } & LinkSendExtras = {}) {
    const language = productLanguage(_requestedLanguage);
    const referral = await this.prisma.referral.findUnique({ where: { id: referralId } });
    if (!referral) throw new NotFoundException(`Referral '${referralId}' not found`);
    if (options.sms !== false) await this.refuseBlocked('referral', referral.id);

    const policy = await this.pricingService.current();
    const referralPayoutPaise = policy.referralPayoutPaise;
    const agreementLanguage: AgreementLanguage = language;
    // Referral Partner Terms v1.0, the full text (rev 176), with today's reward.
    const rendered = await this.legal.render('referral_terms', agreementLanguage, { referralPayoutPaise }, policy);
    const termsHtml = rendered.html;
    const termsHash = rendered.hash;
    const now = this.clock.now();
    if (options.revokeOthers !== false && options.channel !== 'whatsapp') await this.publicLinks.revokeActive('referral_registration', 'referral', referral.id, now);
    const expiresAt = new Date(now.getTime() + (await this.registrationTtl(false)));
    const dest = await this.linkDestination('referral', referral.id, referral.phone, options);
    const { token } = await this.publicLinks.create({
      purpose: 'referral_registration', subjectType: 'referral', subjectId: referral.id,
      phone: dest.phone, language, createdByStaffId: staffId ?? undefined, expiresAt,
      metadata: { partnerName: referral.name, ownerName: referral.name, resumable: true, ...(options.issuedTo ? { issuedTo: options.issuedTo } : {}), terms: {
        referralPayoutPaise,
        version: rendered.version,
        language: agreementLanguage,
        termsHtml,
        termsHash,
        summaryHtml: rendered.summaryHtml,
        bodyHtml: rendered.bodyHtml,
      } },
    });

    const { sentBy, ...notSent } = options.sms === false ? { sentBy: null } : await this.sendLinkMessage(options.channel, {
      template: 'referral_terms_link',
      subjectType: 'referral',
      subjectId: referral.id,
      // The one link that resumes (P-Partner…): terms and call-recording consent → selfie → ID check → UPI.
      variables: { token, link: publicPageLink('referralRegistration', token), referralCode: referral.code },
    }, dest.extras);

    return { success: true, token, expiresAt, sentBy, ...notSent, ...(dest.goesTo ? { linkGoesTo: dest.goesTo } : {}) };
  }

  async getSignedAgreementDocument(businessId: string) {
    const agreement = await this.prisma.businessAgreement.findFirst({
      where: { businessId }, orderBy: { signedAt: 'desc' },
      select: { documentStoragePath: true, termsHash: true },
    });
    if (!agreement) throw new NotFoundException('No signed agreement exists for this business');
    const body = await this.agreementStorage.get(agreement.documentStoragePath);
    if (!body) throw new NotFoundException('The signed agreement document is unavailable');
    return { body, termsHash: agreement.termsHash };
  }

  /**
   * Which new public page an old /consent/:token link opens in a browser:
   * the registration link (P00…), the business agreement (P04) or the
   * referral partner's link (P-Partner…).
   */
  async publicPageForToken(token: string): Promise<PublicPage | null> {
    let row: { purpose: string } | null;
    try {
      row = await this.prisma.publicLink.findUnique({
        where: { tokenHash: this.publicLinks.hashToken(token) },
        select: { purpose: true },
      });
    } catch {
      return null; // can't tell: keep the old behaviour for this request
    }
    if (!row) return 'registration';
    if (row.purpose === 'registration') return 'registration';
    if (row.purpose === 'business_agreement') return 'businessAgreement';
    if (row.purpose === 'referral_registration') return 'referralRegistration';
    return null;
  }

  /**
   * After the owner signs, the agreement link is used up. For the rest of its
   * life it still shows that it was signed (P04b) and gives the signed copy.
   */
  async signedAgreementForLink(token: string) {
    const row = await this.prisma.publicLink.findUnique({ where: { tokenHash: this.publicLinks.hashToken(token) } });
    if (!row || row.purpose !== 'business_agreement' || row.revokedAt || !row.usedAt) {
      throw new NotFoundException('No signed agreement for this link');
    }
    if (row.expiresAt.getTime() <= this.clock.now().getTime()) {
      throw new BadRequestException('Consent link has expired');
    }
    const documentStoragePath = `business-agreements/${row.subjectId}/${row.tokenHash}.html`;
    const [agreement, business] = await Promise.all([
      this.prisma.businessAgreement.findFirst({
        where: { businessId: row.subjectId, documentStoragePath },
        select: { signedAt: true, signedName: true, documentStoragePath: true },
      }),
      this.prisma.business.findUnique({ where: { id: row.subjectId }, select: { name: true } }),
    ]);
    if (!agreement || !business) throw new NotFoundException('No signed agreement for this link');
    const metadata = (row.metadata ?? {}) as { agreement?: { language?: string } };
    return {
      signedAt: agreement.signedAt,
      signedName: agreement.signedName,
      businessName: business.name,
      preferredLanguage: metadata.agreement?.language ?? row.language ?? 'en',
      documentStoragePath: agreement.documentStoragePath,
    };
  }

  async signedAgreementDocumentForLink(token: string) {
    const signed = await this.signedAgreementForLink(token);
    const body = await this.agreementStorage.get(signed.documentStoragePath);
    if (!body) throw new NotFoundException('The signed agreement document is unavailable');
    return { body, businessName: signed.businessName };
  }

  async validateToken(token: string): Promise<ConsentLinkTokenRecord> {
    let row: Awaited<ReturnType<PublicLinkStoreService['findByToken']>>;
    try {
      row = await this.publicLinks.findByToken(token, this.clock.now());
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw new BadRequestException('Invalid consent link token');
      if (error instanceof BadRequestException) {
        if (error.message === 'Public link has already been used') throw new BadRequestException('Consent link has already been used');
        if (error.message === 'Public link has expired') throw new BadRequestException('Consent link has expired');
      }
      throw error;
    }
    const metadata = (row.metadata ?? {}) as unknown as Record<string, unknown>;
    const base = {
      token, expiresAt: row.expiresAt, usedAt: row.usedAt, createdAt: row.createdAt,
      issuedTo: typeof metadata.issuedTo === 'string' ? metadata.issuedTo : null,
      linkId: row.id,
      linkPhone: row.phone ?? null,
    };
    if (row.subjectType === 'interview') {
      const purposeByLink: Record<string, InterviewLinkPurpose> = {
        offer_reply: 'candidate_reply',
        interview_candidate_result: 'candidate_check',
        interview_owner_result: 'owner_result',
      };
      const purpose = purposeByLink[row.purpose];
      if (!purpose || !row.phone) throw new BadRequestException('Invalid interview link token');
      return { ...base, subjectType: 'interview', interviewId: row.subjectId, purpose, phone: row.phone };
    }
    // A link is bound to the number it was sent to: one without a phone opens nothing.
    if ((row.purpose === 'business_agreement' || row.purpose === 'referral_registration') && !row.phone) {
      throw new BadRequestException('Invalid link token');
    }
    if (row.purpose === 'business_agreement') {
      const agreement = await this.agreementFollowingPlan(row.id, metadata, row.subjectId);
      return { ...base, subjectType: 'business', subjectId: row.subjectId, businessId: row.subjectId,
        businessPhone: row.phone!, createdByStaffId: row.createdByStaffId ?? '',
        onboardingOnly: isOnboardingOnlyLink(metadata),
        agreement };
    }
    if (row.purpose === 'referral_registration') {
      return { ...base, subjectType: 'referral', subjectId: row.subjectId, referralId: row.subjectId,
        partnerPhone: row.phone!, partnerName: String(metadata.partnerName ?? ''),
        createdByStaffId: row.createdByStaffId ?? '',
        terms: metadata.terms as Extract<ConsentLinkTokenRecord, { subjectType: 'referral' }>['terms'] };
    }
    if (row.purpose === 'registration') {
      return {
        ...base,
        subjectType: 'job_seeker',
        subjectId: row.subjectId,
        jobSeekerId: row.subjectId,
        resumable: metadata.resumable === true,
      };
    }
    throw new BadRequestException('Invalid consent link token');
  }

  /** The page gate's view of a link: which gate decides it, and the link row's id, number and subject. */
  private gateOf(record: Exclude<ConsentLinkTokenRecord, { subjectType: 'interview' }>): { kind: PageGateKind; link: PageGateLink } {
    const subjectType: ProofSubjectType = record.subjectType;
    const kind: PageGateKind = record.subjectType === 'business' ? 'agreement' : record.subjectType === 'referral' ? 'partner' : 'link_page';
    return { kind, link: { id: record.linkId ?? '', phone: record.linkPhone ?? null, subjectType, subjectId: record.subjectId } };
  }

  async getTokenDetails(token: string, requestId?: string, ctx: PageRequestContext = {}): Promise<ConsentLinkDetails> {
    const record = await this.validateToken(token);
    if (record.subjectType === 'interview') {
      throw new BadRequestException('This token is not a consent or agreement link');
    }
    // NO_CODE_PROOF: the page gate decides instead of the code. Closed: nothing about the person, only what to do next.
    const gated = this.pageGate && this.pageGate.on(this.gateOf(record).kind)
      ? await this.pageGate.admit(this.gateOf(record).link, this.gateOf(record).kind, ctx)
      : null;
    if (gated && !gated.open) {
      return {
        valid: true,
        subjectType: record.subjectType,
        otpRequired: false,
        pageClosed: true,
        pageGate: pageGateAnswerBody(gated),
        maskedPhone: maskAgreementPhone(record.linkPhone ?? ''),
        preferredLanguage: PRODUCT_LANGUAGE,
      };
    }
    const gateBody: { pageGate?: PageGateBody } = gated ? { pageGate: pageGateAnswerBody(gated) } : {};
    if (record.subjectType === 'business') {
      const business = await this.prisma.business.findUnique({ where: { id: record.businessId } });
      if (!business) throw new NotFoundException('Business not found');
      const policy = await this.pricingService.current();
      const previous = await this.prisma.businessAgreement.findFirst({
        where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { version: true },
      });
      return {
        valid: true,
        subjectType: 'business',
        businessId: business.id,
        businessName: business.name,
        maskedPhone: maskAgreementPhone(record.businessPhone),
        preferredLanguage: record.agreement.language,
        agreementTermsHtml: record.agreement.termsHtml,
        agreementSummaryHtml: record.agreement.summaryHtml ?? null,
        agreementBodyHtml: record.agreement.bodyHtml ?? null,
        ...(record.agreement.planBox ? { yourPlan: record.agreement.planBox } : {}),
        version: record.agreement.version,
        previousVersion: previous?.version ?? null,
        // 22 Nov (owner testing): the contact person (who the link was sent to) — registration keeps
        // the name the agent typed there; the owner's name only when no contact person is on file.
        ownerName: business.additionalContactName?.trim() || business.ownerName?.trim() || null,
        terms: {
          feePercent: record.agreement.feePercent,
          gstPercent: record.agreement.gstPercent,
          noBypassMonths: record.agreement.noBypassMonths,
          noBypassPenaltyPercent: record.agreement.noBypassPenaltyPercent,
        },
        guarantee: {
          replacementWindowDays: policy.replacementWindowDays,
          maxFreeReplacements: policy.maxFreeReplacements,
          replacementSearchDays: policy.replacementSearchDays,
        },
        firstHire: agreementAsksFirstHirePayment(record.agreement.version)
          ? {
              feePaise: record.agreement.firstHireFeePaise ?? policy.firstHireFeePaise,
              refundDays: record.agreement.firstHireRefundDays ?? policy.firstHireRefundDays,
            }
          : null,
        ownerPhotos: !(await this.ownerPhotosRequired(record))
          ? null
          : this.ownerPhotos
            ? await this.ownerPhotos.state(business.id)
            : { selfie: true, shop: true, shopKind: business.runsFromHome ? 'fssai_with_owner' : 'shop_board', shopKinds: [], smallBusiness: false, fromFieldVisit: false },
        ownerPhotosRequired: await this.ownerPhotosRequired(record),
        ...gateBody,
      };
    }

    if (record.subjectType === 'referral') {
      // As for job seekers: nothing about the partner (name, ID, terms, amount)
      // until a code sent to their own number is verified.
      if (!gated && !(await this.otpService.isVerifiedForPage(requestId, record.partnerPhone, token))) {
        return {
          valid: true,
          subjectType: 'referral',
          otpRequired: true,
          maskedPhone: maskAgreementPhone(record.partnerPhone),
          preferredLanguage: record.terms.language,
        };
      }
      const referral = await this.prisma.referral.findUnique({ where: { id: record.referralId } });
      if (!referral) throw new NotFoundException('Referral partner not found');
      return {
        valid: true,
        subjectType: 'referral',
        otpRequired: false,
        referralId: referral.id,
        partnerName: referral.name,
        maskedPhone: maskAgreementPhone(record.partnerPhone),
        preferredLanguage: record.terms.language,
        termsHtml: record.terms.termsHtml,
        summaryHtml: record.terms.summaryHtml ?? null,
        bodyHtml: record.terms.bodyHtml ?? null,
        version: record.terms.version,
        referralPayoutPaise: record.terms.referralPayoutPaise,
        reconsent: await this.reconsentFor('referral', referral.id),
        ...gateBody,
      };
    }

    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: record.jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException('Job seeker not found');
    }

    // English only (rev 193): the page and the terms are in English.
    const preferredLanguage = PRODUCT_LANGUAGE;
    if (!gated && !(await this.otpService.isVerifiedForPage(requestId, seeker.phone, token))) {
      return {
        valid: true,
        subjectType: 'job_seeker',
        otpRequired: true,
        maskedPhone: maskAgreementPhone(seeker.phone),
        preferredLanguage,
      };
    }
    const [consents, verification, payment] = await Promise.all([
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, granted: true, withdrawnAt: null },
        select: { purpose: true },
      }),
      this.prisma.identityVerification.findFirst({
        where: { jobSeekerId: seeker.id },
        orderBy: { createdAt: 'desc' },
        select: { status: true, nameMatches: true, isAdult: true },
      }),
      this.prisma.payment.findFirst({
        where: { jobSeekerId: seeker.id, type: 'activation', status: { in: ['succeeded', 'completed'] } },
        select: { id: true },
      }),
    ]);
    const hasAllConsent = JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) =>
      consents.some((consent) => consent.purpose === purpose),
    );
    const currentStep = !hasAllConsent
      ? 'consent'
      : !seeker.photoStoragePath
        ? 'selfie'
        : !verification || verification.status !== 'verified' || verification.nameMatches === false || verification.isAdult === false
          ? 'id_check'
          : !payment
            ? 'payment'
            : 'complete';

    return {
      valid: true,
      subjectType: 'job_seeker',
      jobSeekerId: seeker.id,
      candidateName: '',
      phone: maskAgreementPhone(seeker.phone),
      preferredLanguage,
      currentStep,
      otpRequired: false,
      reconsent: currentStep === 'consent' ? null : await this.reconsentFor('job_seeker', seeker.id),
      ...gateBody,
    };
  }

  /** The re-consent check, or null when the current version is accepted. */
  private async reconsentFor(subjectType: 'job_seeker' | 'referral', subjectId: string): Promise<LegalStatus | null> {
    const status = await this.legal.status(subjectType, subjectId);
    return status.needsReconsent ? status : null;
  }

  async sendOtp(token: string, channel?: 'whatsapp' | 'sms') {
    const record = await this.validateToken(token);
    let phone: string;
    if (record.subjectType === 'interview') {
      if (record.purpose !== 'owner_result') {
        throw new BadRequestException('This interview link does not require OTP');
      }
      phone = record.phone;
    } else if (record.subjectType === 'business') {
      phone = record.businessPhone;
    } else if (record.subjectType === 'referral') {
      phone = record.partnerPhone;
    } else {
      const seeker = await this.prisma.jobSeeker.findUnique({
        where: { id: record.jobSeekerId },
      });
      if (!seeker) {
        throw new NotFoundException('Job seeker not found');
      }
      phone = seeker.phone;
    }
    // Every public "Send code" costs an SMS: limited per link and per phone on the server.
    await this.otpLimiter.claimSend(this.publicLinks.hashToken(token), phone, this.clock.now());
    // AC-3: a code bound to this link; staff-sent codes are never accepted on it.
    const otp = await this.otpService.sendPublicPageOtp(phone, token, channel);
    return { success: true, requestId: otp.requestId, phone: maskAgreementPhone(phone), ...testModeFields(otp) };
  }

  async submitConsent(dto: SubmitConsentDto, ctx: PageRequestContext = {}) {
    const record = await this.validateToken(dto.token);
    if (record.subjectType === 'interview') {
      throw new BadRequestException('This token is not a consent or agreement link');
    }
    if (this.processingTokens.has(record.token)) {
      throw new BadRequestException('Consent link submission is already processing');
    }
    this.processingTokens.add(record.token);
    try {
      if (record.subjectType === 'business') {
        return await this.submitBusinessAgreement(record, dto, ctx);
      }
      if (record.subjectType === 'referral') {
        return await this.submitReferralTerms(record, dto, ctx);
      }
      return await this.submitJobSeekerConsent(record, dto, ctx);
    } finally {
      this.processingTokens.delete(record.token);
    }
  }

  /**
   * NO_CODE_PROOF: the proof saved with a tick (method, message or call id, link, last 4 of the number, hashed IP, device).
   * Null with the gate off (the code path runs as before). Refuses (403 NUMBER_NOT_PROVED) when the gate is on and closed.
   */
  private async tickProof(record: Exclude<ConsentLinkTokenRecord, { subjectType: 'interview' }>, ctx: PageRequestContext): Promise<TickProof | null> {
    if (!this.pageGate) return null;
    const { kind, link } = this.gateOf(record);
    return this.pageGate.proofForTick(link, kind, ctx);
  }

  private async submitJobSeekerConsent(
    record: Extract<ConsentLinkTokenRecord, { subjectType: 'job_seeker' }>,
    dto: SubmitConsentDto,
    ctx: PageRequestContext = {},
  ) {
    const seeker = await this.prisma.jobSeeker.findUnique({
      where: { id: record.jobSeekerId },
    });
    if (!seeker) {
      throw new NotFoundException('Job seeker not found');
    }

    if (record.resumable && await this.consentService.hasAllRequired('job_seeker', seeker.id)) {
      throw new BadRequestException('Consent link has already been used');
    }

    // NO_CODE_PROOF: his own page tick on his own link, with the proof of his number on file (no code asked).
    const proof = await this.tickProof(record, ctx);
    // Verify OTP: either through otpCode or if already verified — always a code sent to his own phone.
    // AC-3: only a code sent from this link's own page counts (never one an agent asked for).
    if (proof) {
      // Number proof is on file and the gate is open: nothing to type.
    } else if (dto.otpCode) {
      const ok = await this.otpService.verifyOtp(dto.otpRequestId, dto.otpCode);
      if (!ok || !(await this.otpService.isVerifiedForPage(dto.otpRequestId, seeker.phone, record.token))) {
        throw new BadRequestException('Invalid or expired OTP');
      }
    } else {
      const verified = await this.otpService.isVerifiedForPage(dto.otpRequestId, seeker.phone, record.token);
      if (!verified) {
        throw new BadRequestException('OTP verification is required before submission');
      }
    }

    // English only (rev 193): what he accepted is the English text, whatever an older page sends.
    const language = productLanguage(dto.language);
    const purposes = Array.isArray(dto.purposes) ? dto.purposes : [];
    const legalLanguage: AgreementLanguage = language;
    const rendered = await this.legal.render('job_seeker_terms', legalLanguage, {}, undefined, { app: isAppIssuedLink({ issuedTo: record.issuedTo }) });
    // The exact text he read: the page sends the hash of the terms it showed (required).
    if (!dto.textHash) throw new BadRequestException('textHash is required: send the hash of the terms text the page showed');
    if (dto.textHash !== rendered.hash) throw new BadRequestException(TERMS_TEXT_CHANGED_MESSAGE);
    // A one-time link is finished by this submit, so its code is used up here. A resumable
    // registration link keeps the page's code for the next steps (selfie, ID, terms) until
    // it expires, 5 minutes after it was sent.
    if (!proof && !record.resumable && !(await this.otpService.consumeVerifiedForPage(dto.otpRequestId, seeker.phone, record.token))) {
      throw new BadRequestException('This code has already been used. Ask for a new code.');
    }

    // Grant each selected purpose: one already given (and not withdrawn) is not stored again (17 Nov).
    for (const purpose of purposes) {
      await this.consentService.grant({
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        purpose,
        noticeVersion: DEFAULT_NOTICE_VERSION,
        language,
        method: consentMethodFor(record),
        otpRequestId: proof ? null : dto.otpRequestId,
        proof,
      });
    }

    // Mark token as used
    if (!record.resumable) await this.publicLinks.markUsed(record.token, this.clock.now());

    // Move a lead forward after first consent, or reactivate a paused seeker once all required purposes are restored.
    const hasAll = await this.consentService.hasAllRequired('job_seeker', seeker.id);
    if (hasAll) {
      // The terms and notice version, language, OTP and exact text he accepted (P01, rev 176), with every
      // item he has given under THIS notice version — also those given earlier and not asked again on this
      // page (17 Nov). An item given only under an older notice is not listed: the page asks it again.
      const given = await this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: seeker.id, noticeVersion: { in: [...STILL_GOOD_NOTICE_VERSIONS] }, granted: true, grantedAt: { not: null }, withdrawnAt: null },
        select: { purpose: true },
      });
      const allGiven = JOB_SEEKER_CONSENT_PURPOSES.filter((p) => purposes.includes(p) || given.some((g) => g.purpose === p));
      await this.legal.recordAcceptance({
        subjectType: 'job_seeker', subjectId: seeker.id,
        rendered,
        context: 'registration', method: consentMethodFor(record), otpRequestId: proof ? null : dto.otpRequestId,
        proof,
        noticeVersion: DEFAULT_NOTICE_VERSION, purposes: allGiven, acceptedAt: this.clock.now(),
      });
    }
    let finalStatus = seeker.status;

    if (hasAll && (seeker.status === 'lead' || seeker.status === 'paused')) {
      const nextStatus = seeker.status === 'lead' ? 'consented' : 'active';
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.jobSeeker.update({
          where: { id: seeker.id },
          data: { status: nextStatus, ...(nextStatus === 'active' ? { pausedAt: null } : {}) },
        });
        await recordStatusChange(tx, {
          subjectType: 'job_seeker',
          subjectId: seeker.id,
          fromStatus: seeker.status,
          toStatus: nextStatus,
          changedByStaffId: null,
          reason: consentStatusReason(nextStatus),
        });
        finalStatus = updated.status;
      });
      // Owner, 29 Dec 2026: "your registration is done" goes at once on the free link (job-seeker-flow.service.ts).
      if (seeker.status === 'lead') await this.flowEvents?.consentGiven({ jobSeekerId: seeker.id, now: this.clock.now() });
    }

    return {
      success: true,
      status: finalStatus,
      grantedPurposes: purposes,
    };
  }

  private async submitBusinessAgreement(
    record: Extract<ConsentLinkTokenRecord, { subjectType: 'business' }>,
    dto: SubmitConsentDto,
    ctx: PageRequestContext = {},
  ) {
    // Business agreement v1.1, "Signing by OTP": three ticks — terms, authority, call recording.
    // agreement_terms and call_recording are consent purposes; the authority tick is kept on the acceptance.
    const requiredPurposes = ['agreement_terms', 'call_recording'];
    const signedTicks = ['agreement_terms', 'agreement_authority', 'call_recording'];
    const purposes = Array.isArray(dto.purposes) ? dto.purposes : [];
    if (purposes.length !== signedTicks.length || signedTicks.some((purpose) => !purposes.includes(purpose))) {
      throw new BadRequestException('Agreement terms, authority to sign and call recording consent are all required');
    }
    const signedName = dto.signedName?.trim();
    if (!signedName) throw new BadRequestException('signedName is required');
    // The app shows the text at the sign-up, before this link exists, and sends its hash: another text is never signed.
    if (dto.textHash && dto.textHash !== record.agreement.termsHash) throw new BadRequestException(TERMS_TEXT_CHANGED_MESSAGE);
    // 25 Nov (rev 211, B1): both owner photos first — before the code is used up.
    // Owner, 21 Dec 2026: not on a call-centre agreement link while the selfie/ID switch is off.
    if (await this.ownerPhotosRequired(record)) await this.assertOwnerPhotosTaken(record.businessId);
    // NO_CODE_PROOF: the number proof on file and the open page gate replace the code (no code typed, none recorded).
    const proof = await this.tickProof(record, ctx);
    if (!proof) {
      const otpValid = dto.otpCode
        ? await this.otpService.verifyOtp(dto.otpRequestId, dto.otpCode)
        : false;
      // AC-3: a code sent from this link's page, used up by the signature (one per agreement).
      const otpBelongsToOwner = otpValid
        ? await this.otpService.consumeVerifiedForPage(dto.otpRequestId, record.businessPhone, record.token)
        : false;
      if (!otpBelongsToOwner) {
        throw new BadRequestException('Valid owner OTP is required to sign the agreement');
      }
    }
    const business = await this.prisma.business.findUnique({ where: { id: record.businessId } });
    if (!business) throw new NotFoundException('Business not found');

    const documentStoragePath = `business-agreements/${record.businessId}/${this.publicLinks.hashToken(record.token)}.html`;
    // The terms on the link are exactly the ones shown (hash frozen when the link was sent).
    const shownHash = createHash('sha256').update(record.agreement.termsHtml, 'utf8').digest('hex');
    if (shownHash !== record.agreement.termsHash) {
      throw new BadRequestException('Agreement document does not match the shown terms');
    }
    const signedAt = this.clock.now();
    const previous = await this.prisma.businessAgreement.findFirst({ where: { businessId: business.id }, orderBy: { signedAt: 'desc' }, select: { id: true } });
    const onboardedBy = record.createdByStaffId
      ? (await this.prisma.staff.findUnique({ where: { id: record.createdByStaffId }, select: { code: true } }).catch(() => null))?.code ?? null
      : null;
    // The stored signed copy: the FULL agreement text the owner accepted, then the acceptance record.
    const document = renderSignedAgreementDocument(record.agreement.termsHtml, {
      businessName: business.legalName || business.name,
      businessCode: business.code,
      signedName,
      signedRole: business.contactRole ?? 'owner',
      maskedPhone: maskAgreementPhone(record.businessPhone),
      otpRequestId: proof ? null : dto.otpRequestId,
      proofMethod: proof?.method ?? null,
      signedAtIst: formatIstDateTime(signedAt),
      version: record.agreement.version,
      language: record.agreement.language,
      ticks: signedTicks,
      onboardedBy,
      billingEmail: business.billingEmail ?? null,
      planLabel: record.agreement.planKey ? PLAN_RECORD_LABELS[record.agreement.planKey] ?? null : null,
    });
    const documentBytes = Buffer.from(document, 'utf8');
    await this.agreementStorage.put(documentStoragePath, documentBytes, 'text/html; charset=utf-8');

    const agreement = await this.prisma.$transaction(async (tx) => {
      const created = await tx.businessAgreement.create({
        data: {
          businessId: business.id,
          version: record.agreement.version,
          termsHash: record.agreement.termsHash,
          noBypassMonths: record.agreement.noBypassMonths,
          noBypassPenaltyPercent: record.agreement.noBypassPenaltyPercent,
          feePercent: record.agreement.feePercent,
          gstPercent: record.agreement.gstPercent,
          signedName,
          signedPhone: maskAgreementPhone(record.businessPhone),
          signedRole: business.contactRole ?? 'owner',
          otpRequestId: proof ? null : dto.otpRequestId,
          proofMethod: proof?.method ?? null,
          proofRef: proof?.ref ?? null,
          proofLinkId: proof?.linkId ?? null,
          proofPhoneLast4: proof?.phoneLast4 ?? null,
          proofIpHash: proof?.ipHash ?? null,
          proofDevice: proof?.device ?? null,
          signedAt,
          documentStoragePath,
        },
      });
      // 1 Dec 2026: from agreement v1.3 the ₹499 first-hire payment comes before any candidate.
      if (agreementAsksFirstHirePayment(record.agreement.version)) {
        // The ₹499 is the amount the signed text shows (frozen with the link), not a later setting.
        const policyNow = record.agreement.firstHireFeePaise === undefined ? await this.pricingService.current(tx) : null;
        await tx.business.update({
          where: { id: business.id },
          data: { firstHireRequired: true, firstHireFeePaise: record.agreement.firstHireFeePaise ?? policyNow!.firstHireFeePaise },
        });
      }
      for (const purpose of requiredPurposes) {
        await this.consentService.grant(
          {
            subjectType: 'business',
            subjectId: business.id,
            purpose,
            noticeVersion: record.agreement.version,
            language: record.agreement.language,
            method: consentMethodFor(record),
            otpRequestId: proof ? null : dto.otpRequestId,
            proof,
          },
          tx,
        );
      }
      await this.legal.recordAcceptance({
        subjectType: 'business', subjectId: business.id,
        rendered: { hash: record.agreement.termsHash, key: 'business_agreement', version: record.agreement.version, language: record.agreement.language, html: record.agreement.termsHtml },
        context: previous ? 'reconsent' : 'agreement', method: consentMethodFor(record), otpRequestId: proof ? null : dto.otpRequestId,
        proof,
        purposes: signedTicks, acceptedAt: signedAt,
      }, tx);
      return created;
    });

    await this.publicLinks.markUsed(record.token, signedAt);
    // Signed at the sign-up in the app, before the shop check: the business is checked when that is done (AppShopCheckService),
    // so no field agent is sent out for every sign-up.
    if (business.appCheckStatus === 'passed' || !(await this.signsInApp(record))) await this.businessVerificationService.advanceToPendingTlCheckIfReady(business.id);
    // Honest names: "by OTP" only when a code was typed. With no code the row says the owner signed on his link and how
    // his number was proved (ids and field names only; the receipt below says whether it went).
    const receipt = await this.sendAgreementReceipt(business.id, record.businessPhone, { signedName, businessName: business.name, code: business.code, signedAtIst: formatIstDateTime(signedAt) });
    await this.auditService.log(proof
      ? {
        actorId: record.createdByStaffId,
        action: 'business_agreement.signed_by_owner_on_link',
        entityType: 'business_agreement',
        entityCode: agreement.id,
        after: {
          businessId: business.id,
          version: agreement.version,
          termsHash: agreement.termsHash,
          proofMethod: proof.method,
          proofRef: proof.ref,
          linkId: proof.linkId,
          signedRole: agreement.signedRole,
          receipt,
        },
        changedFields: ['version', 'termsHash', 'proofMethod', 'proofRef', 'signedAt', 'signedRole'],
        reason: `Business owner signed on his link; number proved: ${PROOF_LABELS[proof.method]}`,
        city: business.city,
      }
      : {
        actorId: record.createdByStaffId,
        action: 'business_agreement.signed_by_owner_otp',
        entityType: 'business_agreement',
        entityCode: agreement.id,
        after: {
          businessId: business.id,
          version: agreement.version,
          termsHash: agreement.termsHash,
          otpRequestId: agreement.otpRequestId,
          signedRole: agreement.signedRole,
          receipt,
        },
        changedFields: ['version', 'termsHash', 'otpRequestId', 'signedAt', 'signedRole'],
        reason: 'Business owner signed on the SMS link after OTP verification',
        city: business.city,
      });
    return {
      success: true,
      agreementId: agreement.id,
      signedAt,
      grantedPurposes: requiredPurposes,
      // One-link onboarding: his number is proved for this session, so the vacancy step asks for no second code.
      journeyProof: record.linkId ? issueJourneyProof(record.linkId, signedAt) : undefined,
    };
  }

  /**
   * "You have signed, this is what happens next, reply NO if this was not you", to the number the link went to (owner,
   * 29 Dec 2026: every signing, with a code or without). As a chat message in the open 24-hour window; outside it only once
   * Meta has approved the template. Never stops or undoes the signing. Returns what happened, for the audit row.
   */
  private async sendAgreementReceipt(
    businessId: string,
    phone: string,
    input: { signedName: string; businessName: string; code: string; signedAtIst: string },
  ): Promise<'sent' | 'not_sent' | 'failed'> {
    try {
      const result = await this.messagingService.sendChatFirst({
        template: AGREEMENT_RECEIPT_TEMPLATE,
        subjectType: 'business',
        subjectId: businessId,
        recipientPhone: phone,
        variables: agreementReceiptText(input),
      });
      return result.status === 'sent' ? 'sent' : 'not_sent';
    } catch {
      return 'failed';
    }
  }

  /**
   * 25 Nov (rev 211, B1): signing is refused until the owner's live selfie and the shop photo
   * (name board; for a home business the owner holding the FSSAI licence) exist — taken on
   * this page or by the field agent in Laboura Field (FA07b). Checked before the code is used up.
   */
  private async assertOwnerPhotosTaken(businessId: string): Promise<void> {
    if (!this.ownerPhotos) return;
    const state = await this.ownerPhotos.state(businessId);
    if (state.selfie && state.shop) return;
    const missing = [
      state.selfie ? null : 'your live selfie',
      state.shop ? null : state.smallBusiness || state.shopKinds.includes('workspace') ? 'a live photo of the place you work from' : "a live photo of the shop's name board",
    ].filter(Boolean).join(' and ');
    throw codedError(HttpStatus.BAD_REQUEST, 'OWNER_PHOTOS_REQUIRED', `Take ${missing} before signing`, { ownerPhotos: state });
  }

  /** 25 Nov (rev 211, B1): a live photo on the agreement link, before signing (the token proves the owner). */
  async saveAgreementOwnerPhoto(token: string, input: { slot: 'selfie' | 'shop'; shopVariant?: string | null; photo: Buffer; captureSource: string | undefined; location: { latitude?: number | null; longitude?: number | null; accuracyMeters?: number | null; status?: string | null } }) {
    const record = await this.validateToken(token);
    if (record.subjectType !== 'business') throw new BadRequestException('A valid business agreement link is required');
    if (!this.ownerPhotos) throw new BadRequestException('Owner photos are not available');
    const saved = await this.ownerPhotos.save(record.businessId, {
      slot: input.slot,
      shopVariant: input.shopVariant ?? null,
      photo: input.photo,
      captureSource: input.captureSource,
      location: input.location,
      takenVia: 'agreement_link',
      takenByStaffId: null,
      auditActorId: record.createdByStaffId || 'system',
    });
    // A photo added after signing (an older agreement) may complete the automatic check.
    await this.businessVerificationService.advanceToPendingTlCheckIfReady(record.businessId);
    return { ...saved, ownerPhotos: await this.ownerPhotos.state(record.businessId) };
  }

  /**
   * 25 Nov (rev 212, B9): the business an agreement link belongs to, for the small-business steps
   * (owner's ID, address proof, business proof). Works before and after signing until the link
   * expires; a revoked link or one without the owner's phone opens nothing.
   */
  async agreementBusinessForSmallBusinessSteps(token: string): Promise<{ businessId: string; createdByStaffId: string | null }> {
    let row: Awaited<ReturnType<PublicLinkStoreService['findByTokenAllowingUsed']>>;
    try {
      row = await this.publicLinks.findByTokenAllowingUsed(token, this.clock.now());
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException('Invalid consent link token');
      throw error;
    }
    if (row.purpose !== 'business_agreement' || !row.phone) throw new BadRequestException('A valid business agreement link is required');
    return { businessId: row.subjectId, createdByStaffId: row.createdByStaffId ?? null };
  }

  private requireOwnerChecks(): BusinessOwnerCheckService {
    if (!this.ownerChecks) throw new BadRequestException('Small-business checks are not available');
    return this.ownerChecks;
  }

  async smallBusinessState(token: string) {
    const { businessId } = await this.agreementBusinessForSmallBusinessSteps(token);
    return this.requireOwnerChecks().state(businessId);
  }

  async smallBusinessAadhaar(token: string, qrText: unknown) {
    const { businessId, createdByStaffId } = await this.agreementBusinessForSmallBusinessSteps(token);
    const result = await this.requireOwnerChecks().submitAadhaar(businessId, qrText, createdByStaffId || 'system');
    return { ...result, state: await this.requireOwnerChecks().state(businessId) };
  }

  async smallBusinessOtherId(token: string, input: { idType: unknown; idNumber: unknown; nameOnId: unknown; photo: Buffer; captureSource: string | undefined }) {
    const { businessId, createdByStaffId } = await this.agreementBusinessForSmallBusinessSteps(token);
    await this.requireOwnerChecks().submitOtherId(businessId, input, createdByStaffId || 'system');
    return this.requireOwnerChecks().state(businessId);
  }

  async smallBusinessAddressProof(token: string, input: { docType: unknown; photo: Buffer; captureSource: string | undefined }) {
    const { businessId, createdByStaffId } = await this.agreementBusinessForSmallBusinessSteps(token);
    await this.requireOwnerChecks().submitAddressProof(businessId, input, createdByStaffId || 'system');
    return this.requireOwnerChecks().state(businessId);
  }

  async smallBusinessProof(token: string, input: { kind: unknown; value: unknown }) {
    const { businessId, createdByStaffId } = await this.agreementBusinessForSmallBusinessSteps(token);
    await this.requireOwnerChecks().setBusinessProof(businessId, input, createdByStaffId || 'system');
    return this.requireOwnerChecks().state(businessId);
  }

  private async submitReferralTerms(
    record: Extract<ConsentLinkTokenRecord, { subjectType: 'referral' }>,
    dto: SubmitConsentDto,
    ctx: PageRequestContext = {},
  ) {
    // Referral Partner Terms v1.0, "Your consent": terms, call recording and (S2) the separate ID-check consent.
    const requiredPurposes = ['agreement_terms', 'call_recording', 'aadhaar_verification'];
    const purposes = Array.isArray(dto.purposes) ? dto.purposes : [];
    if (
      purposes.length !== requiredPurposes.length ||
      requiredPurposes.some((p) => !purposes.includes(p))
    ) {
      throw new BadRequestException('The terms, call recording consent and ID-check consent are all required');
    }

    // NO_CODE_PROOF: the number proof on file and the open page gate replace the code (the payout details keep theirs).
    const proof = await this.tickProof(record, ctx);
    if (!proof) {
      // A fresh code, or (as on the job seeker's link) the code the partner verified
      // when opening this resumable link, still within its lifetime.
      const otpValid = dto.otpCode
        ? await this.otpService.verifyOtp(dto.otpRequestId, dto.otpCode)
        : Boolean(dto.otpRequestId);
      // AC-3: a code sent from this link's own page. The partner's link is resumable (ID check
      // and payout details follow), so the code is used up when the payout details are saved.
      const otpBelongsToPartner = otpValid
        ? await this.otpService.isVerifiedForPage(dto.otpRequestId, record.partnerPhone, record.token)
        : false;
      if (!otpBelongsToPartner) {
        throw new BadRequestException('Valid owner OTP is required to sign referral terms');
      }
    }

    const referral = await this.prisma.referral.findUnique({ where: { id: record.referralId } });
    if (!referral) throw new NotFoundException('Referral partner not found');

    const signedAt = this.clock.now();
    const previousAcceptance = await this.legal.status('referral', referral.id);
    await this.prisma.$transaction(async (tx) => {
      // The signed copy: the exact terms text shown on this link, with version, language and OTP.
      await this.legal.recordAcceptance({
        subjectType: 'referral', subjectId: referral.id,
        rendered: { hash: record.terms.termsHash, key: 'referral_terms', version: record.terms.version, language: record.terms.language, html: record.terms.termsHtml },
        context: previousAcceptance.needsReconsent ? 'reconsent' : 'partner_terms', method: consentMethodFor(record), otpRequestId: proof ? null : dto.otpRequestId,
        proof,
        purposes: requiredPurposes, acceptedAt: signedAt,
      }, tx);
      for (const purpose of requiredPurposes) {
        await this.consentService.grant(
          {
            subjectType: 'referral',
            subjectId: referral.id,
            purpose,
            noticeVersion: record.terms.version,
            language: record.terms.language,
            method: consentMethodFor(record),
            otpRequestId: proof ? null : dto.otpRequestId,
            proof,
          },
          tx,
        );
      }
    });

    await this.auditService.log({
      actorId: record.createdByStaffId,
      action: 'referral_terms_signed',
      entityType: 'referral',
      entityCode: referral.code,
      before: { termsSigned: false },
      after: proof
        ? { termsSigned: true, purposes: requiredPurposes, proofMethod: proof.method, proofRef: proof.ref, linkId: proof.linkId, version: record.terms.version }
        : {
          termsSigned: true,
          purposes: requiredPurposes,
          otpRequestId: dto.otpRequestId,
          version: record.terms.version,
        },
      changedFields: ['consents'],
      reason: proof
        ? `Referral partner signed terms and call recording consent on their link; number proved: ${PROOF_LABELS[proof.method]}`
        : 'Referral partner signed terms and call recording consent via SMS link OTP',
    });

    return {
      success: true,
      signedAt,
      grantedPurposes: requiredPurposes,
    };
  }

  /**
   * Re-consent (rev 176): someone who accepted an older version opens their
   * link and accepts the current one — "In short", "Read the full terms",
   * the itemised ticks and the OTP they verified on opening the link. The
   * acceptance is recorded with version, language, OTP and the exact text. A
   * running job seeker guarantee keeps the terms version it was paid under
   * (JobSeeker.termsAcceptedVersion is not touched; terms 17.2, was 18.2 before 1.4).
   */
  async submitReconsent(dto: SubmitConsentDto, ctx: PageRequestContext = {}) {
    const record = await this.validateToken(dto.token);
    if (record.subjectType !== 'job_seeker' && record.subjectType !== 'referral') {
      throw new BadRequestException('Re-consent is on the job seeker\'s or the partner\'s link (a business signs the new agreement on P04)');
    }
    const phone = record.subjectType === 'referral'
      ? record.partnerPhone
      : (await this.prisma.jobSeeker.findUnique({ where: { id: record.jobSeekerId }, select: { phone: true } }))?.phone;
    if (!phone) throw new NotFoundException('Not found');
    // NO_CODE_PROOF: the open page gate and the number proof on file replace the code.
    const proof = await this.tickProof(record, ctx);
    if (!proof) {
      // AC-3: a code sent from this link's own page (never a staff-sent one).
      const otpOk = dto.otpCode
        ? (await this.otpService.verifyOtp(dto.otpRequestId, dto.otpCode)) && (await this.otpService.isVerifiedForPage(dto.otpRequestId, phone, record.token))
        : await this.otpService.isVerifiedForPage(dto.otpRequestId, phone, record.token);
      if (!otpOk) throw new BadRequestException('OTP verification is required before submission');
    }
    const language: AgreementLanguage = productLanguage(dto.language);
    const subjectId = record.subjectType === 'referral' ? record.referralId : record.jobSeekerId;
    return this.recordReconsent(record.subjectType, subjectId, {
      purposes: Array.isArray(dto.purposes) ? dto.purposes : [],
      language,
      method: consentMethodFor(record),
      otpRequestId: proof ? null : dto.otpRequestId,
      textHash: dto.textHash,
      proof,
    });
  }

  /**
   * Shared by the link (above) and the customer app (OTP proved by its step-up).
   * Only for someone who did the first consent step and must now accept the
   * current version: it never grants the consents from nothing.
   */
  async recordReconsent(
    subjectType: 'job_seeker' | 'referral',
    subjectId: string,
    input: { purposes: string[]; language: AgreementLanguage; method: string; otpRequestId: string | null; textHash?: string | null; proof?: TickProof | null },
  ) {
    const required = subjectType === 'job_seeker' ? [...JOB_SEEKER_REQUIRED_CONSENT_PURPOSES] : ['agreement_terms', 'call_recording', 'aadhaar_verification'];
    const allowed = subjectType === 'job_seeker' ? [...required, 'promotions'] : required;
    const purposes = [...new Set(input.purposes)];
    if (required.some((p) => !purposes.includes(p)) || purposes.some((p) => !allowed.includes(p))) {
      throw new BadRequestException('Tick every required permission to accept the updated terms');
    }
    const status = await this.legal.status(subjectType, subjectId);
    if (!status.needsReconsent) {
      // Already on the current version (a second tap): nothing to record.
      if (status.acceptedVersion) return { success: true, version: status.currentVersion, acceptedAt: status.acceptedAt, alreadyAccepted: true };
      throw new BadRequestException('Give your consent on the first step of your registration link first');
    }
    const key = subjectType === 'job_seeker' ? 'job_seeker_terms' : 'referral_terms';
    const rendered = await this.legal.render(key, input.language);
    if (!input.textHash) throw new BadRequestException('textHash is required: send the hash of the terms text the page showed');
    if (input.textHash !== rendered.hash) throw new BadRequestException(TERMS_TEXT_CHANGED_MESSAGE);
    const noticeVersion = subjectType === 'job_seeker' ? DEFAULT_NOTICE_VERSION : rendered.version;
    const acceptedAt = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      for (const purpose of purposes) {
        await this.consentService.grant({
          subjectType, subjectId, purpose, noticeVersion, language: input.language, method: input.method, otpRequestId: input.otpRequestId,
          proof: input.proof ?? null,
        }, tx);
      }
      // Promotions left unticked on the new version: an earlier "yes" to promotions is withdrawn.
      if (subjectType === 'job_seeker' && !purposes.includes('promotions')) {
        await tx.consent.updateMany({
          where: { subjectType, subjectId, purpose: 'promotions', granted: true, withdrawnAt: null },
          data: { granted: false, withdrawnAt: acceptedAt, withdrawnMethod: input.method },
        });
      }
      await this.legal.recordAcceptance({
        subjectType, subjectId, rendered, context: 'reconsent', method: input.method, otpRequestId: input.otpRequestId,
        proof: input.proof ?? null,
        noticeVersion: subjectType === 'job_seeker' ? DEFAULT_NOTICE_VERSION : null, purposes, acceptedAt,
      }, tx);
    });
    await this.auditService.log({
      actorId: 'system',
      action: 'legal.reconsent_accepted',
      entityType: subjectType,
      entityCode: subjectId,
      before: { version: status.acceptedVersion, noticeVersion: status.noticeVersion },
      after: input.proof
        ? { version: rendered.version, noticeVersion: subjectType === 'job_seeker' ? DEFAULT_NOTICE_VERSION : null, language: input.language, textHash: rendered.hash, proofMethod: input.proof.method, proofRef: input.proof.ref, linkId: input.proof.linkId }
        : { version: rendered.version, noticeVersion: subjectType === 'job_seeker' ? DEFAULT_NOTICE_VERSION : null, language: input.language, textHash: rendered.hash, otpRequestId: input.otpRequestId },
      changedFields: ['legalAcceptance'],
      reason: input.proof ? `Accepted the updated terms on their link; number proved: ${PROOF_LABELS[input.proof.method]}` : 'Accepted the updated terms by OTP',
    });
    return { success: true, version: rendered.version, acceptedAt };
  }
}

/** Owner, 20 Dec 2026: a business agreement link sent by the call centre carries no payment step. */
export function isOnboardingOnlyLink(metadata: unknown): boolean {
  return Boolean(metadata && typeof metadata === 'object' && (metadata as { onboardingOnly?: unknown }).onboardingOnly === true);
}
