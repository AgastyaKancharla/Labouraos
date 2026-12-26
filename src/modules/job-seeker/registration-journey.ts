import { ProductLanguage, productLanguage } from '../../common/language/english-only';
import { ID_PHOTO_EXPIRED_REASON } from '../aadhaar-qr/id-check-photo.service';
import { refundGuaranteeDeadline } from '../../common/money/money';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { payerSaysPaid } from '../payment/payer-says-paid';

/**
 * What the registration link (web pages P00 → P02b) shows a job seeker: which
 * of the four steps are done, where he carries on, and the state of his ₹499.
 * The order (Master Guide rev 211, 25 Nov): Consent → Selfie → Payment ₹499 →
 * ID check. Payment needs consent and the selfie (and the terms, a trade floor,
 * no under-18 stop); it no longer waits for the ID check. An ID check done
 * before payment (a field agent scanning in person) still counts: the page
 * then goes from the payment straight to done.
 * Each step is saved to the person, not to the link, so a fresh link resumes
 * at the first unfinished step (Master Guide, "Registration, in order").
 *
 * Before the OTP to his own number is verified the link shows nothing about
 * him: only the masked number the code goes to and his language.
 */
export type RegistrationStep = 'consent' | 'selfie' | 'payment' | 'id_check' | 'complete';

/**
 * Owner, 20 Dec 2026: two links instead of one. A registration link sent from the call centre
 * (`registrationOnly` on the link) is free: consent → selfie → ID check, then "registration
 * successful". The ₹499 is asked only when the agent sends the payment link by hand (a link without
 * the flag: the same pages, opening at the payment). Links without the flag (field agents, the
 * customer app, every link sent before this change) keep the old order with the payment inside.
 * Owner, 21 Dec 2026: the payment link may go before consent and the selfie are done (both links side
 * by side); it then opens at consent, then the selfie, then the ₹499 — consent always comes first.
 */
/** 23 Dec 2026: a link an agent sent as "payment link" (issuedTo payment_link, the Rs 99 one too): the page says so. */
export function isPaymentLink(metadata: unknown): boolean {
  return Boolean(metadata && typeof metadata === 'object' && (metadata as { issuedTo?: unknown }).issuedTo === 'payment_link');
}

export function linkTakesPayment(metadata: unknown): boolean {
  return !(metadata && typeof metadata === 'object' && (metadata as { registrationOnly?: unknown }).registrationOnly === true);
}

/**
 * Owner, 21 Dec 2026: a link sent from the call centre is the free registration link
 * (`registrationOnly`) or the payment link sent by hand (`issuedTo: 'payment_link'`). Only these
 * become consent-only while the switch `registration_selfie_id` is off. Field agents' "full" links,
 * customer-app links and every older link are not call-centre links and keep the old steps.
 */
export function isCallCentreLink(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== 'object') return false;
  const m = metadata as { registrationOnly?: unknown; issuedTo?: unknown };
  return m.registrationOnly === true || m.issuedTo === 'payment_link';
}

/**
 * not_started – terms not accepted yet; pending – UPI request made, no money;
 * confirming – he says he paid (UPI reference hint) but the bank has not shown
 * it yet (a screenshot is never proof); failed – the last try failed;
 * confirmed – the money is in Laboura's bank. The 30 days start when the ID
 * check has passed too (guaranteeStartsAt; rev 211): until then he is "paid,
 * waiting for ID".
 */
export type RegistrationPaymentState = 'not_started' | 'pending' | 'confirming' | 'failed' | 'confirmed';

/** English only (Master Guide rev 193). */
export type PublicLanguage = ProductLanguage;

/** The language of the public pages: always English, whatever an old record says (rev 193). */
export function publicLanguage(value?: string | null): PublicLanguage {
  return productLanguage(value);
}

export function maskPublicPhone(phone: string): string {
  return `******${phone.replace(/\D/g, '').slice(-4)}`;
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}

/** "Kavya R." — first name and the initial of the last name, for the payment-only page. */
export function shortNameOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.`;
}

export interface JourneyInput {
  seeker: {
    name: string;
    code: string;
    phone: string;
    messageLanguage: string | null;
    photoStoragePath: string | null;
    paymentReceivedAt: Date | null;
    /** Rev 211: when his 30 days started (paid and ID passed); null while waiting for the ID. */
    guaranteeStartsAt?: Date | null;
    termsAcceptedAt: Date | null;
    guaranteeFloorPaise: number | null;
    isUnder18ByDateOfBirth: boolean;
    /**
     * Deactivated after 3 hits (21 Dec 2026): his earlier ₹499 is spent, so the payment step opens
     * again ("pay ₹499 again", §6) and only a new reactivation payment counts as paid.
     */
    payAgain?: boolean;
  };
  grantedPurposes: string[];
  /** Items given (not withdrawn) under the CURRENT consent notice version: only these count as "already given". */
  grantedUnderCurrentNotice?: string[];
  latestVerification: {
    status: string;
    nameMatches: boolean | null;
    isAdult: boolean | null;
    failureReason: string | null;
    /** uidai_secure_qr for the Aadhaar QR (4 Dec: a pending one is "partly verified"). */
    vendor?: string | null;
    /** 4 Dec: the Team Lead asked him for another ID while his Aadhaar waits. */
    anotherIdRequestedAt?: Date | null;
  } | null;
  latestPayment: {
    id: string;
    status: string;
    upiReference: string | null;
    expectedAmountPaise: number | null;
    payerUtrHint: string | null;
    /** His "I have paid" tap (21 Dec 2026): "confirming" for 24 hours (payer-says-paid.ts). Never proof. */
    payerSaidPaidAt?: Date | null;
    confirmedAt: Date | null;
    /** A "pay ₹499 again" request (the staff reactivate route, or his own link after 3 hits). */
    reactivation?: boolean;
    createdAt?: Date;
  } | null;
  activationFeePaise: number;
  guaranteeDays: number;
  /** A signed Aadhaar QR showed under 18 and no Manager / CEO has lifted the stop (sticky, rev 154). */
  under18Stop: boolean;
  /** Any verified ID check (not only the latest): a later failed or waiting check doesn't undo it (L-5). */
  anyVerifiedCheck?: boolean;
  /** false: a registration-only link (owner, 20 Dec 2026): no payment step. Default true. */
  paymentOnLink?: boolean;
  /** Now, for the 24 hours of an "I have paid" tap (21 Dec 2026). Without it only a typed UPI reference counts. */
  now?: Date;
  /**
   * false: a call-centre link while the CEO switch registration_selfie_id is off (owner, 21 Dec 2026): consent only —
   * no selfie, no ID check. Default true (field agents' links, the customer app, every older link).
   */
  selfieIdRequired?: boolean;
}

export interface JourneyStatus {
  otpRequired: false;
  maskedPhone: string;
  language: PublicLanguage | null;
  firstName: string;
  jobSeekerCode: string;
  currentStep: RegistrationStep;
  steps: { consent: boolean; selfie: boolean; idCheck: boolean; payment: boolean };
  /** false on a registration-only link: the page shows three steps and no payment (owner, 20 Dec 2026). */
  paymentOnLink: boolean;
  /** false: this link asks only for consent (and the ₹499 on a payment link); no selfie, no ID check. */
  selfieIdRequired: boolean;
  /** Consent, selfie and ID check are done: registered, paid or not. (Consent only: consent is done.) */
  registered: boolean;
  /** Consent items already given under the current notice version and not withdrawn: the consent page does not ask them again (17 Nov). An item given under an older notice is asked again. */
  consentGiven: string[];
  idCheck: {
    /** Another ID is waiting for the Team Lead's check (rev 154); the 30 days start when it is approved (rev 211). */
    waitingForTeamLead: boolean;
    /** photo_expired: the photo of another ID card expired before anyone checked it — take a new photo (rev 169). */
    lastResult: 'none' | 'verified' | 'pending' | 'name_mismatch' | 'under_18' | 'photo_expired' | 'failed';
    /**
     * 4 Dec 2026 (design §3): his Aadhaar is genuine but its name is written differently, and a Team
     * Lead is checking it. The page says so in his words; the name on the Aadhaar is never sent here.
     */
    partlyVerified: boolean;
    /** The Team Lead asked him for another ID (PAN, driving licence or voter ID) meanwhile. */
    anotherIdRequested: boolean;
  };
  /** Registration stops when he is under 18: before payment by his typed date of birth, or at the ID check. */
  stopped: 'under_18' | null;
  /** Rev 211: paid, and no ID check has passed yet — not active, the 30 days have not started. */
  paidWaitingForId: boolean;
  /** His only trade is a new "Other" not yet on the list, so there is no salary floor to agree to. */
  waitingForTrade: boolean;
  termsAcceptedAt: Date | null;
  payment: {
    state: RegistrationPaymentState;
    amountPaise: number;
    upiReference: string | null;
    confirmedAt: Date | null;
    /** Rev 211: when the 30 days started (null until the ID check has passed too). */
    guaranteeStartsAt: Date | null;
    guaranteeEndsAt: Date | null;
    paymentId: string | null;
  };
}

const SUCCEEDED = ['succeeded', 'completed'];

/**
 * After 3 hits only a reactivation request of this round counts: one still open, or one made after his
 * last ₹499 was received (a reactivation paid in an earlier round, before a later deactivation, is spent).
 */
function payAgainRequest(payment: JourneyInput['latestPayment'], lastReceivedAt: Date | null): JourneyInput['latestPayment'] {
  if (!payment || payment.reactivation !== true) return null;
  if (payment.status === 'pending') return payment;
  if (!lastReceivedAt || !payment.createdAt) return payment;
  return payment.createdAt.getTime() > lastReceivedAt.getTime() ? payment : null;
}

export function buildJourneyStatus(input: JourneyInput): JourneyStatus {
  const { seeker, latestVerification: verification } = input;
  // Paying again after 3 hits (§6): the first ₹499 no longer counts; only a reactivation request does.
  const payAgain = seeker.payAgain === true;
  const payment = payAgain ? payAgainRequest(input.latestPayment, seeker.paymentReceivedAt) : input.latestPayment;
  const consent = JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) => input.grantedPurposes.includes(purpose));
  const selfie = Boolean(seeker.photoStoragePath);
  const idCheck = Boolean(
    !input.under18Stop &&
      (input.anyVerifiedCheck || (verification && verification.status === 'verified' && verification.nameMatches === true && verification.isAdult === true)),
  );
  const paid = (!payAgain && Boolean(seeker.paymentReceivedAt)) || Boolean(payment && SUCCEEDED.includes(payment.status));

  const paymentOnLink = input.paymentOnLink !== false;
  const selfieIdRequired = input.selfieIdRequired !== false;
  // Rev 211: Consent → Selfie → Payment → ID check. A registration-only link (20 Dec 2026): Consent → Selfie → ID check.
  // Consent only (21 Dec 2026): Consent → (₹499 on a payment link) → done.
  const currentStep: RegistrationStep = !consent
    ? 'consent'
    : !selfieIdRequired
      ? paymentOnLink && !paid
        ? 'payment'
        : 'complete'
      : !selfie
        ? 'selfie'
        : paymentOnLink && !paid
          ? 'payment'
          : !idCheck
            ? 'id_check'
            : 'complete';

  // A lifted under-18 stop (isAdult false, no longer standing) needs a new ID check: 'failed'.
  const lastResult: JourneyStatus['idCheck']['lastResult'] = input.under18Stop
    ? 'under_18'
    : !verification
      ? 'none'
      : verification.status === 'pending'
        ? 'pending'
        : verification.nameMatches === false
          ? 'name_mismatch'
          : verification.status === 'verified' && verification.isAdult === true
            ? 'verified'
            : verification.failureReason === ID_PHOTO_EXPIRED_REASON
              ? 'photo_expired'
              : 'failed';

  const partlyVerified = lastResult === 'pending' && !idCheck && verification?.vendor === 'uidai_secure_qr';

  let paymentState: RegistrationPaymentState = 'not_started';
  if (paid) paymentState = 'confirmed';
  else if (payment?.status === 'failed') paymentState = 'failed';
  // A typed UPI reference, or his "I have paid" tap in the last 24 hours (21 Dec 2026): "confirming", never "paid".
  else if (payment?.status === 'pending') paymentState = (input.now ? payerSaysPaid(payment, input.now) : Boolean(payment.payerUtrHint)) ? 'confirming' : 'pending';

  const confirmedAt = (payAgain ? null : seeker.paymentReceivedAt) ?? payment?.confirmedAt ?? null;
  // The 30 days run from guaranteeStartsAt only (paid AND ID passed), never from the payment alone.
  // Consent only: no ID check, so the 30 days run from the payment (set when it was confirmed).
  const guaranteeStartsAt = paid && (idCheck || !selfieIdRequired) ? seeker.guaranteeStartsAt ?? null : null;
  return {
    otpRequired: false,
    maskedPhone: maskPublicPhone(seeker.phone),
    language: publicLanguage(seeker.messageLanguage),
    firstName: firstNameOf(seeker.name),
    jobSeekerCode: seeker.code,
    currentStep,
    steps: { consent, selfie, idCheck, payment: paid },
    paymentOnLink,
    selfieIdRequired,
    registered: selfieIdRequired ? consent && selfie && idCheck : consent,
    consentGiven: [...new Set(input.grantedUnderCurrentNotice ?? input.grantedPurposes)],
    idCheck: {
      waitingForTeamLead: lastResult === 'pending',
      lastResult,
      partlyVerified: partlyVerified,
      anotherIdRequested: partlyVerified && Boolean(verification?.anotherIdRequestedAt),
    },
    stopped: seeker.isUnder18ByDateOfBirth || input.under18Stop ? 'under_18' : null,
    paidWaitingForId: selfieIdRequired && paid && !idCheck,
    waitingForTrade: seeker.guaranteeFloorPaise === null,
    termsAcceptedAt: seeker.termsAcceptedAt,
    payment: {
      state: paymentState,
      amountPaise: payment?.expectedAmountPaise ?? input.activationFeePaise,
      upiReference: payment && payment.status === 'pending' ? payment.upiReference : null,
      confirmedAt: paid ? confirmedAt : null,
      guaranteeStartsAt,
      guaranteeEndsAt: guaranteeStartsAt ? refundGuaranteeDeadline(guaranteeStartsAt, input.guaranteeDays) : null,
      paymentId: paid ? payment?.id ?? null : null,
    },
  };
}
