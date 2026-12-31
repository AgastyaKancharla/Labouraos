import type { FirstHireChoice } from './FirstHirePlanSummary';
import type { LegalStatusView } from './legal';
import { api } from '../../../lib/api/client';
import { ApiError, apiErrorFromBody } from '../../../lib/api/errors';
import { notePageGate, pagePassHeaders, type PageGate } from './pageGate';
import { tabMemory } from './ui';

/**
 * The public phone pages (P00…P06) call the token endpoints without a staff
 * login. Every response type here mirrors the Nest controller it names.
 */
const PUBLIC = { auth: false } as const;
/** A link page's calls carry its page pass (NO_CODE_PROOF; empty, so no header, until one is issued). */
const pub = (token: string) => ({ auth: false as const, headers: pagePassHeaders(token) });
const enc = encodeURIComponent;

/** English only (Master Guide rev 193). */
export type PublicLanguage = 'en';

// ---- Registration link (RegistrationController, ConsentController) ----

/** Rev 211 (25 Nov): Consent → Selfie → Payment → ID check. */
export type RegistrationStep = 'consent' | 'selfie' | 'payment' | 'id_check' | 'complete';
export type RegistrationPaymentState = 'not_started' | 'pending' | 'confirming' | 'failed' | 'confirmed';

export interface RegistrationLocked {
  otpRequired: true;
  /** NO_CODE_PROOF (13 Dec 2026): the page gate that replaces the code box. Absent or `not_used`: the code box. */
  pageGate?: PageGate;
  maskedPhone: string;
  language: PublicLanguage | null;
  registrationComplete: boolean;
  /** Bank-confirmed ₹499 (may still be waiting for the ID check). Optional for older servers. */
  paymentConfirmed?: boolean;
  /** Refunded or banned: the page shows a neutral "closed" note. Optional for older servers. */
  registrationClosed?: boolean;
  /** 3 Dec: he agreed to older terms; "updated terms" shows before the code. Optional for older servers. */
  termsUpdateDue?: boolean;
  /** 7 Dec: which steps are done, shown before the code (nothing else about him). Optional for older servers. */
  progress?: { consent: boolean; selfie: boolean; payment: boolean; idCheck: boolean };
  /** false: the free registration link (owner, 20 Dec 2026) — three steps, no payment. Absent from older servers: true. */
  paymentOnLink?: boolean;
  /** false: a consent-only call-centre link (owner, 21 Dec 2026): no selfie, no ID check. Absent from older servers: true. */
  selfieIdRequired?: boolean;
  /** Consent, selfie and ID check are done (paid or not). */
  registered?: boolean;
  /** 23 Dec 2026: set only on the Rs 99 payment link: the amount its payment step asks (the opening page names it). */
  firstPaymentPaise?: number;
}

/** The numbers of the consent page's short box. The two parts are null while the terms say the fee is paid once. */
export interface ConsentInShort {
  kind: 'first_part' | 'full' | 'consent_only';
  feePaise: number;
  firstPartPaise: number | null;
  secondPartPaise: number | null;
  guaranteeDays: number;
  offerReplyHours: number;
}

export interface RegistrationOpen {
  otpRequired: false;
  /** Switch terms_two_part: the "Your payment" box of this link (absent while the switch is off). */
  yourPayment?: { title: string; lines: string[] };
  /** 30 Dec 2026: the numbers of the short box on the consent step, from Settings (older servers leave it out: no box). */
  inShort?: ConsentInShort;
  pageGate?: PageGate;
  /** 23 Dec 2026: true when this is the payment link an agent sent: the consent page says so in one line. */
  paymentLink?: boolean;
  maskedPhone: string;
  language: PublicLanguage | null;
  firstName: string;
  jobSeekerCode: string;
  currentStep: RegistrationStep;
  steps: { consent: boolean; selfie: boolean; idCheck: boolean; payment: boolean };
  /** false: the free registration link (owner, 20 Dec 2026) — consent, selfie, ID check, no payment. */
  paymentOnLink?: boolean;
  /** false: a consent-only call-centre link (owner, 21 Dec 2026): no selfie, no ID check. Absent from older servers: true. */
  selfieIdRequired?: boolean;
  /** Consent, selfie and ID check are done (paid or not). */
  registered?: boolean;
  /** Consent items already given and not withdrawn: not asked again (17 Nov). */
  consentGiven?: string[];
  /**
   * Another ID waits for the Team Lead's check (rev 154); the 30 days start when it is approved (rev 211).
   * 4 Dec 2026: partlyVerified — his Aadhaar is genuine but the name is written differently (a Team
   * Lead checks it; the Aadhaar name is never sent here); anotherIdRequested — the Team Lead asked
   * him for another ID meanwhile.
   */
  idCheck: { waitingForTeamLead: boolean; lastResult: IdLastResult; partlyVerified?: boolean; anotherIdRequested?: boolean };
  stopped: 'under_18' | null;
  /** Rev 211: paid, and no ID check has passed yet (older servers leave it out). */
  paidWaitingForId?: boolean;
  waitingForTrade: boolean;
  termsAcceptedAt: string | null;
  /** Accepted an older version of the terms (rev 176): the blocking re-consent page first. */
  reconsent?: LegalStatusView | null;
  payment: {
    state: RegistrationPaymentState;
    amountPaise: number;
    upiReference: string | null;
    confirmedAt: string | null;
    /** Rev 211: when the 30 days started (paid and ID passed); null until then. */
    guaranteeStartsAt?: string | null;
    guaranteeEndsAt: string | null;
    paymentId: string | null;
  };
  receiptToken: string | null;
  /** Item 12 (3 Dec 2026): his signed terms as a printable page (signed link, 7 days), once agreed. */
  termsCopyUrl?: string | null;
  /** Opens his ₹499 pay page while it waits for money (INF-1); the UPI reference no longer does. */
  payPageToken?: string | null;
}

export type RegistrationStatus = RegistrationLocked | RegistrationOpen;

export interface RegistrationTerms {
  jobSeekerCode: string;
  trade: string | null;
  travelDistanceKm: number | null;
  locality: string | null;
  shiftPreference: string | null;
  jobType: string | null;
  guaranteeFloorPaise: number;
  guaranteeDays: number;
  amountPaise: number;
  termsAcceptedAt: string | null;
  /** The job seeker terms version shown with these numbers (rev 176). */
  termsVersion?: string;
  /** Switch terms_two_part: the "Your payment" box of this link (absent while the switch is off). */
  yourPayment?: { title: string; lines: string[] };
}

/** photo_expired: the photo of another ID card expired before a Team Lead checked it — take a new one (rev 169). */
export type IdLastResult = 'none' | 'verified' | 'pending' | 'name_mismatch' | 'under_18' | 'photo_expired' | 'failed';

/** Another ID sent (POST …/other-id): always pending — a Team Lead checks the card photo by eye. */
export interface OtherIdResult {
  verificationId: string;
  method: 'pan' | 'driving_licence' | 'voter_id';
  status: 'pending';
  idNumberLast4: string;
}

/** The Aadhaar Secure QR answer (POST …/aadhaar-qr): the result, never the QR's raw data. */
export interface AadhaarQrResult {
  verificationId: string | null;
  method: 'aadhaar_qr';
  status: 'verified' | 'failed';
  result: 'verified' | 'name_mismatch' | 'under_18' | 'bad_signature' | 'cert_missing' | 'old_qr' | 'unreadable';
  verifiedByUidai: boolean;
  nameMatches: boolean | null;
  isAdult: boolean | null;
  phoneLinked: 'linked' | 'not_linked' | 'unknown' | null;
  /** XXXX-XXXX-1234 */
  maskedReference: string | null;
  /** Read from his own card, shown back to him on the green result. */
  person: { name: string; dateOfBirth: string; gender: 'M' | 'F' | 'T' | null } | null;
  failureReason: string | null;
  /** Under 18 only because the date of birth on the card could not be read (a Manager can review it). */
  dateOfBirthUnreadable?: boolean;
  offerOtherId: boolean;
}

export interface OtpSent {
  requestId: string;
  phone: string;
}

export const registrationApi = {
  status: (token: string, requestId?: string | null) =>
    api.get<RegistrationStatus>(`/registration/${enc(token)}/status`, { ...pub(token), query: { requestId: requestId ?? undefined } }).then((d) => notePageGate(token, d)),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>('/consent/send-otp', { token, ...(channel ? { channel } : {}) }, pub(token)),
  verifyOtp: (token: string, requestId: string, code: string) =>
    api.post<RegistrationOpen>(`/registration/${enc(token)}/verify-otp`, { requestId, code }, pub(token)),
  /** textHash: the hash of the terms text the page showed (the server refuses a text that changed meanwhile). */
  consent: (token: string, requestId: string, purposes: string[], language: PublicLanguage, textHash?: string) =>
    api.post<{ success: boolean }>('/consent/submit', { token, otpRequestId: requestId, purposes, language, textHash }, pub(token)),
  /** Only the QR's text: the card's picture and the e-Aadhaar PDF stay on the phone. */
  aadhaarQr: (token: string, requestId: string, qrText: string) =>
    api.post<AadhaarQrResult>(`/registration/${enc(token)}/aadhaar-qr`, { requestId, qrText }, pub(token)),
  /** The camera for the ID card opened: a one-time token for that photo (2 minutes, one upload). */
  captureNonce: (token: string, requestId: string) =>
    api.post<{ captureNonce: string; expiresInSeconds: number }>(`/registration/${enc(token)}/other-id/capture-nonce`, { requestId }, pub(token)),
  /** Another government ID: a live camera photo of the card and its number (pending until a Team Lead checks it). */
  otherId: (token: string, requestId: string, idType: string, idNumber: string, photo: Blob, captureNonce: string) =>
    postLiveSelfie(`/registration/${enc(token)}/other-id`, { requestId, idType, idNumber, captureNonce }, photo, pagePassHeaders(token), 'id-card.jpg') as Promise<OtherIdResult>,
  terms: (token: string, requestId: string) =>
    api.get<RegistrationTerms>(`/registration/${enc(token)}/terms`, { ...pub(token), query: { requestId } }),
  /** The language goes with it: the terms version, language and exact text are recorded (rev 176). */
  acceptTerms: (token: string, requestId: string, language: PublicLanguage) =>
    api.post<{ payment: { upiReference: string; amountPaise: number } }>(
      `/registration/${enc(token)}/terms-and-payment`,
      { requestId, acceptTerms: true, language },
      pub(token),
    ),
  sendPaymentOnlyLink: (token: string, requestId: string, phone: string) =>
    api.post<{ expiresAt: string }>(`/registration/${enc(token)}/payment-only-link`, { requestId, phone }, pub(token)),
  /** Live camera frame only (the API refuses anything without captureSource=live_camera). */
  selfie: (token: string, requestId: string, photo: Blob) => postLiveSelfie(`/registration/${enc(token)}/selfie`, { requestId }, photo, pagePassHeaders(token)),
};

/**
 * Sends a live camera frame as multipart (`photo`, `captureSource=live_camera`
 * and the given fields). Used by the selfie steps of the public links and the
 * staff photo; `headers` carries the staff login where one is needed.
 */
export async function postLiveSelfie(path: string, fields: Record<string, string>, photo: Blob, headers: Record<string, string> = {}, filename = 'selfie.jpg'): Promise<unknown> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('captureSource', 'live_camera');
  form.append('photo', photo, filename);
  let response: Response;
  try {
    response = await fetch(path, { method: 'POST', body: form, headers: { Accept: 'application/json', ...headers } });
  } catch {
    throw new ApiError({ status: 0, messages: ['Could not reach Laboura. Check the internet connection and try again.'], isNetworkError: true });
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (!response.ok) throw apiErrorFromBody(response.status, body);
  return body;
}

// ---- Referral partner's link (ReferralRegistrationController, ConsentController) ----

export type PartnerStep = 'terms' | 'selfie' | 'id_check' | 'upi' | 'complete';
type PartnerStepState = 'done' | 'in_progress' | 'not_started' | 'stuck';

export interface PartnerLocked {
  otpRequired: true;
  pageGate?: PageGate;
  maskedPhone: string;
  language: PublicLanguage | null;
  registrationComplete: boolean;
}

export interface PartnerOpen {
  otpRequired: false;
  pageGate?: PageGate;
  maskedPhone: string;
  language: PublicLanguage | null;
  firstName: string;
  referralCode: string;
  partnerType: 'individual' | 'business';
  currentStep: PartnerStep;
  /** Accepted an older version of the terms (rev 176): the blocking re-consent page first. */
  reconsent?: LegalStatusView | null;
  steps: {
    terms: { state: PartnerStepState };
    selfie: { state: PartnerStepState };
    id: { state: PartnerStepState };
    upi: { state: PartnerStepState };
  };
  idCheck: { waitingForTeamLead: boolean; lastResult: IdLastResult };
  stopped: 'under_18' | null;
  /** Masked only (part of the UPI ID, or the last 4 digits of the account). */
  payout: { method: 'upi' | 'bank'; maskedValue: string; status: string; nameMatches: boolean | null } | null;
  /** Item 12 (3 Dec 2026): the signed terms as a printable page (signed link, 7 days), once agreed. */
  termsCopyUrl?: string | null;
}

export type PartnerStatus = PartnerLocked | PartnerOpen;

export interface PartnerTerms {
  referralPayoutPaise: number;
  version: string | null;
  language: PublicLanguage | null;
  termsHtml: string;
  /** v1.0 (rev 176): "In short" and the full text. */
  summaryHtml?: string | null;
  bodyHtml?: string | null;
  payoutDetailsCoolingHours: number;
  activationFeePaise: number;
}

export type PartnerPayout = { method: 'upi'; upiId: string } | { method: 'bank'; accountNumber: string; ifsc: string };

export const partnerApi = {
  status: (token: string, requestId?: string | null) =>
    api.get<PartnerStatus>(`/referral-registration/${enc(token)}/status`, { ...pub(token), query: { requestId: requestId ?? undefined } }).then((d) => notePageGate(token, d)),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>('/consent/send-otp', { token, ...(channel ? { channel } : {}) }, pub(token)),
  verifyOtp: (token: string, requestId: string, code: string) =>
    api.post<PartnerOpen>(`/referral-registration/${enc(token)}/verify-otp`, { requestId, code }, pub(token)),
  terms: (token: string, requestId: string) => api.get<PartnerTerms>(`/referral-registration/${enc(token)}/terms`, { ...pub(token), query: { requestId } }),
  /** Referral terms and call-recording consent, both ticked by the partner. */
  /** Referral Partner Terms v1.0: the terms, call recording and the separate ID-check consent (S2), each ticked by the partner. */
  acceptTerms: (token: string, requestId: string, language: PublicLanguage) =>
    api.post<{ success: boolean }>('/consent/submit', { token, otpRequestId: requestId, purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'], language }, pub(token)),
  selfie: (token: string, requestId: string, photo: Blob) => postLiveSelfie(`/referral-registration/${enc(token)}/selfie`, { requestId }, photo, pagePassHeaders(token)),
  aadhaarQr: (token: string, requestId: string, qrText: string) =>
    api.post<AadhaarQrResult & { nextStep: string }>(`/referral-registration/${enc(token)}/aadhaar-qr`, { requestId, qrText }, pub(token)),
  captureNonce: (token: string, requestId: string) =>
    api.post<{ captureNonce: string; expiresInSeconds: number }>(`/referral-registration/${enc(token)}/other-id/capture-nonce`, { requestId }, pub(token)),
  otherId: (token: string, requestId: string, idType: string, idNumber: string, photo: Blob, captureNonce: string) =>
    postLiveSelfie(`/referral-registration/${enc(token)}/other-id`, { requestId, idType, idNumber, captureNonce }, photo, pagePassHeaders(token), 'id-card.jpg') as Promise<OtherIdResult & { nextStep: string }>,
  payout: (token: string, requestId: string, details: PartnerPayout) =>
    api.post<{ id: string; maskedValue: string; status: string }>(`/referral-registration/${enc(token)}/upi`, { otpRequestId: requestId, ...details }, pub(token)),
};

// ---- Payment request by its pay page token (PaymentController; INF-1) ----

export interface PaymentPage {
  amountPaise: number;
  payeeName: string;
  upiReference: string;
  upiUri: string;
  qrSvg: string;
  /** 21 Nov (rev 204): card / netbanking only when a bank API offers them (empty today). */
  extraMethods?: { kind: 'card' | 'netbanking'; label: string; startUrl: string }[];
  /** The bank confirms payments automatically (a bank API is connected; false today). */
  confirmsAutomatically?: boolean;
}

export interface PaymentSummary {
  /** Whose link this is (28 Dec 2026): a first name or shop name and the last 4 digits. Absent from an older server. */
  forPerson?: { firstName: string; phoneLast4: string } | null;
  /** How long a payment-only link for someone else works (Settings). */
  paymentOnlyLinkMinutes?: number | null;
  type: 'activation' | 'placement_fee';
  /** 1 Dec 2026: a business's ₹499 first hire, or a ₹499 first hire adding the guarantee (no placement breakdown). */
  forWhat?: 'first_hire' | 'guarantee_upgrade' | 'position' | null;
  businessName?: string | null;
  /** Owner, 18 Dec 2026: on the ₹499 link the business picks ₹499 or 15% with the guarantee, before paying. */
  firstHire?: FirstHireChoice | null;
  state: 'pending' | 'confirming' | 'received' | 'closed';
  /** The ID gate closed this ₹499 (under-18 stop, or no verified ID): show only "can't go ahead". */
  stopped?: boolean;
  /** Rev 181 (H2): his details are being checked (a possible match with a banned person): no way to pay until then. */
  underReview?: boolean;
  amountPaise: number;
  upiReference: string;
  confirmedAt: string | null;
  language: PublicLanguage | null;
  jobSeeker: { firstName: string | null; code: string } | null;
  placement: {
    candidateFirstName: string | null;
    /** D17: only once the fee is in the bank — the full name and joining date, never the phone. */
    candidateFullName?: string | null;
    joiningDate?: string | null;
    businessName: string;
    agreedSalaryPaise: number;
    feePercent: number | null;
    placementFeePaise: number;
    gstPercent: number | null;
    gstPaise: number;
    /** The ₹499 first-hire payment counted toward a 15% first hire. */
    firstHireCreditPaise?: number;
    paymentDueAt: string | null;
  } | null;
  pay: PaymentPage | null;
  /**
   * 4 Dec 2026: a first hire fully covered by the business's ₹499 (a ₹0 request): the ₹499 and when it
   * was paid. Not a new payment — no "confirmed by the bank", no receipt or invoice of its own.
   */
  coveredByFirstHire?: { amountPaise: number; paidAt: string | null } | null;
  /** Once paid: what went to the payer by SMS / WhatsApp (INF-1: the page itself carries no receipt or invoice link). */
  sentBySms?: 'receipt' | 'receipt_and_invoice' | null;
}

export const paymentApi = {
  summary: (payPageToken: string) => api.get<PaymentSummary>(`/payments/request/${enc(payPageToken)}/summary`, PUBLIC),
  utrHint: (payPageToken: string, utr: string) => api.post<{ saved: boolean }>(`/payments/request/${enc(payPageToken)}/utr-hint`, { utr }, PUBLIC),
};

export function receiptHref(receipt: { paymentId: string; token: string }): string {
  return `/payments/${enc(receipt.paymentId)}/receipt?token=${enc(receipt.token)}`;
}

// ---- Payment-only link (someone else pays) ----

export interface PaymentOnlyInfo {
  maskedPhone: string;
  language: PublicLanguage | null;
  expiresAt: string;
}

export interface PaymentOnlyDetails {
  firstName: string;
  displayName: string;
  jobSeekerCode: string;
  amountPaise: number;
  linkExpiresAt: string;
  language: PublicLanguage | null;
  payment: PaymentPage;
}

export const paymentOnlyApi = {
  info: (token: string) => api.get<PaymentOnlyInfo>(`/registration/payment/${enc(token)}/info`, PUBLIC),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>(`/registration/payment/${enc(token)}/send-otp`, channel ? { channel } : {}, PUBLIC),
  verify: (token: string, requestId: string, code: string) =>
    api.post<PaymentOnlyDetails>(`/registration/payment/${enc(token)}/verify-otp`, { requestId, code }, PUBLIC),
  details: (token: string, requestId: string) =>
    api.get<PaymentOnlyDetails>(`/registration/payment/${enc(token)}`, { ...PUBLIC, query: { requestId } }),
};

// ---- Interviews (InterviewController) ----

export interface OfferDetails {
  firstName: string;
  job: string;
  area: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string;
  shift: string | null;
  slotStartsAt: string;
  slotEndsAt: string;
  replyDueAt: string;
  /** 4 Dec: the hours this offer gave him to reply (PricingPolicy.offerReplyHours, 48). */
  replyHours?: number;
  awaitingReply: boolean;
  /** 4 Dec 2026: he said yes after the interview time had passed; his agent calls with a new time. */
  needsNewTime?: boolean;
  belowGuaranteeFloor: boolean;
  /** 25 Nov (rev 212, B9f): the workplace is the owner's home; how this interview happens. */
  workplaceIsHome?: boolean;
  interviewType?: string | null;
  language: string | null;
}

export interface BookedDetails {
  businessName: string;
  address: string;
  area: string;
  slotStartsAt: string;
  slotEndsAt: string;
  contactPerson: string;
}

export interface OwnerResultDetails {
  candidateFirstName: string;
  businessName: string;
  job: string;
  slotStartsAt: string;
  slotEndsAt: string;
  resultDueAt: string;
  /** No longer shown (12 Dec 2026: no answer-by time is shown to the owner); the server may still send it. */
  answerBy?: string | null;
  /** No longer shown (12 Dec 2026). */
  resultOverdue?: boolean;
  vacancySalaryMinPaise: number | null;
  maskedPhone: string;
  awaitingResult: boolean;
  reasons: string[];
  language: string | null;
}

export type OwnerResult = 'selected' | 'not_selected' | 'candidate_no_show';

export interface OwnerResultResponse {
  status: string;
  result: OwnerResult;
  placement: { payment: { upiReference: string | null; payPageToken?: string | null } | null } | null;
}

export interface OfferCheckDetails {
  firstName: string;
  businessName: string;
  slotStartsAt: string;
  answered: boolean;
  /** 25 Nov (rev 211, B6): also ask "Was the shop real, at this address, and was the job as described?" */
  askShopCheck?: boolean;
  language: string | null;
}

export const interviewApi = {
  offer: (token: string) => api.get<OfferDetails>(`/interviews/reply/${enc(token)}`, PUBLIC),
  reply: (token: string, answer: 'yes' | 'no') =>
    api.post<{ status: string; booked?: BookedDetails; timePassed?: boolean }>(`/interviews/reply/${enc(token)}`, { answer }, PUBLIC),
  ownerResult: (token: string) => api.get<OwnerResultDetails>(`/interviews/result/${enc(token)}`, PUBLIC),
  sendOwnerOtp: (token: string, channel?: 'sms') => api.post<OtpSent>(`/interviews/result/${enc(token)}/otp`, channel ? { channel } : {}, PUBLIC),
  submitOwnerResult: (
    token: string,
    body: { otpRequestId: string; otpCode: string; result: OwnerResult; resultReason?: string; selectedSalaryPaise?: number; selectedJoiningDate?: string },
  ) => api.post<OwnerResultResponse>(`/interviews/result/${enc(token)}`, body, PUBLIC),
  offerCheck: (token: string) => api.get<OfferCheckDetails>(`/interviews/check/${enc(token)}`, PUBLIC),
  answerOfferCheck: (token: string, answer: 'yes' | 'no', shopAnswer?: 'yes' | 'no') =>
    api.post<{ candidateCheckAnswer: string }>(`/interviews/check/${enc(token)}`, shopAnswer ? { answer, shopAnswer } : { answer }, PUBLIC),
};

// ---- Business agreement (ConsentController) ----

export interface AgreementDetails {
  /** NO_CODE_PROOF: when the gate is closed (send_hi, too_many_browsers) only this and maskedPhone are filled in. */
  pageGate?: PageGate;
  subjectType: 'business';
  businessName: string;
  maskedPhone: string;
  preferredLanguage: string;
  agreementTermsHtml: string;
  /** Business Hiring Agreement v1.1 (rev 176): "In short" and the full text. */
  agreementSummaryHtml?: string | null;
  agreementBodyHtml?: string | null;
  /** Switch terms_two_part: the "Your plan" box of the plan this link was built for (absent while the switch is off). */
  yourPlan?: { title: string; lines: string[] };
  version?: string;
  previousVersion?: string | null;
  ownerName: string | null;
  terms: { feePercent: number; gstPercent: number; noBypassMonths: number; noBypassPenaltyPercent: number };
  guarantee: { replacementWindowDays: number; maxFreeReplacements: number; replacementSearchDays: number };
  /** 1 Dec 2026: the ₹499 first hire (agreement 1.3 and later); null on earlier versions. */
  firstHire?: { feePaise: number; refundDays: number } | null;
  /** 25 Nov (rev 211–212): the owner's live photos taken so far; signing waits for both. */
  /** null: a call-centre agreement link while the selfie/ID switch is off (owner, 21 Dec 2026): no owner photos before signing. */
  ownerPhotos?: OwnerPhotoState | null;
  ownerPhotosRequired?: boolean;
}

export type ShopPhotoKind = 'shop_board' | 'fssai_with_owner' | 'workspace';
export interface OwnerPhotoState {
  selfie: boolean;
  shop: boolean;
  shopKind: ShopPhotoKind;
  shopKinds: ShopPhotoKind[];
  smallBusiness: boolean;
}

/** 25 Nov (rev 212, B9): the small-business steps on the agreement link. */
export interface SmallBusinessState {
  required: boolean;
  ownerId: { method: string | null; type: string | null; result: string | null; last4: string | null; failureReason: string | null };
  businessProof: { given: boolean; kind: string | null; fromProofs: boolean };
  addressProof: { submitted: boolean; docType: string | null; result: string | null };
  videoCall: { done: boolean; at: string | null };
  photos: { selfie: boolean; workspace: boolean };
  missing: string[];
}

export interface PhotoLocation {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  locationStatus?: 'refused' | 'unavailable';
}

/** Multipart POST of a live camera frame with extra fields (owner photos, ID card, address proof). */
async function postPhoto<T>(path: string, fields: Record<string, string | number | undefined>, photo: Blob, token?: string): Promise<T> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) clean[k] = String(v);
  return (await postLiveSelfie(path, clean, photo, token ? pagePassHeaders(token) : {}, 'photo.jpg')) as T;
}

export const ownerStepsApi = {
  photo: (token: string, kind: 'selfie' | 'shop', photo: Blob, location: PhotoLocation = {}, shopVariant?: 'board' | 'fssai' | 'workspace') =>
    postPhoto<{ ownerPhotos: OwnerPhotoState }>(`/consent/${enc(token)}/owner-photo`, { kind, shopVariant, ...location }, photo, token),
  smallBusiness: (token: string) => api.get<SmallBusinessState>(`/consent/${enc(token)}/small-business`, pub(token)),
  aadhaarQr: (token: string, qrText: string) =>
    api.post<{ result: AadhaarQrResult['result']; verified: boolean; failureReason: string | null; offerOtherId: boolean; state: SmallBusinessState }>(
      `/consent/${enc(token)}/small-business/aadhaar-qr`, { qrText }, pub(token)),
  otherId: (token: string, idType: string, idNumber: string, nameOnId: string, photo: Blob) =>
    postPhoto<SmallBusinessState>(`/consent/${enc(token)}/small-business/other-id`, { idType, idNumber, nameOnId }, photo, token),
  addressProof: (token: string, docType: string, photo: Blob) =>
    postPhoto<SmallBusinessState>(`/consent/${enc(token)}/small-business/address-proof`, { docType }, photo, token),
  businessProof: (token: string, kind: string, value: string) =>
    api.post<SmallBusinessState>(`/consent/${enc(token)}/small-business/business-proof`, { kind, value }, pub(token)),
};

/** The phone's location for the shop photo (browser geolocation); refused or unavailable is said so. */
export function currentLocation(timeoutMs = 10000): Promise<PhotoLocation> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ locationStatus: 'unavailable' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyMeters: Math.round(p.coords.accuracy) }),
      (e) => resolve({ locationStatus: e.code === 1 ? 'refused' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

export interface SignedAgreement {
  signedAt: string;
  signedName: string;
  businessName: string;
  preferredLanguage: string;
}

export const agreementApi = {
  details: (token: string) => api.get<AgreementDetails>(`/consent/${enc(token)}`, pub(token)).then((d) => notePageGate(token, d)),
  signed: (token: string) => api.get<SignedAgreement>(`/consent/${enc(token)}/signed`, pub(token)),
  copyHref: (token: string) => `/consent/${enc(token)}/signed/copy`,
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>('/consent/send-otp', { token, ...(channel ? { channel } : {}) }, pub(token)),
  sign: (token: string, otpRequestId: string, otpCode: string, signedName: string) =>
    api.post<{ signedAt: string; journeyProof?: string }>(
      '/consent/submit',
      // v1.1 "Signing by OTP": terms, authority and call recording — three ticks.
      { token, otpRequestId, otpCode, signedName, purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] },
      pub(token),
    ),
  /** NO_CODE_PROOF: signing with the page pass (the header) and no code: the three ticks and the typed name. */
  signWithoutCode: (token: string, signedName: string) =>
    api.post<{ signedAt: string; journeyProof?: string }>('/consent/submit', { token, signedName, purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] }, pub(token)),
};

// ---- One link for the whole business onboarding (BusinessJourneyPublicController, 16 Dec 2026) ----

export type JourneyStepKey = 'sign' | 'proofs' | 'vacancies' | 'pay';
export interface JourneyState {
  /** NO_CODE_PROOF with the page still closed: only maskedPhone and proof.pageGate are filled in. */
  pageClosed?: boolean;
  businessName: string;
  ownerName: string | null;
  maskedPhone: string;
  /** The step the owner is on, worked out from the business's records every time the page opens. */
  current: JourneyStepKey | 'done';
  index: number;
  total: number;
  steps: Array<{ key: JourneyStepKey; done: boolean }>;
  signedAt: string | null;
  signedName: string | null;
  /** code: the code that signs (or a fresh one) proves the number; number_proof: his WhatsApp "Hi". */
  proof: { mode: 'code' | 'number_proof'; ready: boolean; pageGate?: PageGate };
}
export interface JourneyVacancy {
  id: string;
  code: string;
  round: string;
  trade: string;
  roleTitle: string | null;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string;
  shift: string;
  startDate: string;
  belowLegalMinimum: boolean;
  legalMinimumPaise: number | null;
}
export interface JourneyPayment {
  paid: boolean;
  /** The first-hire plan the agent set (owner, 19 Dec 2026: shown, never chosen on the link). */
  choice?: FirstHireChoice | null;
  amountPaise?: number;
  upiUri?: string;
  qrSvg?: string;
  payeeName?: string;
  upiReference?: string;
  paymentCode?: string;
}

/** The journey proof of this browser session (kept for this tab only, like the page pass). */
const JOURNEY_PROOF_KEY = (token: string) => `lb-journey-proof:${token}`;
export const journeyProof = {
  get: (token: string): string | null => tabMemory.get(JOURNEY_PROOF_KEY(token)),
  set: (token: string, proof: string | undefined | null) => {
    if (proof) tabMemory.set(JOURNEY_PROOF_KEY(token), proof);
  },
};
const journeyHeaders = (token: string) => {
  const proof = journeyProof.get(token);
  return { auth: false as const, headers: { ...pagePassHeaders(token), ...(proof ? { 'x-journey-proof': proof } : {}) } };
};

export const journeyApi = {
  state: (token: string) => api.get<JourneyState>(`/consent/${enc(token)}/journey`, journeyHeaders(token)).then((d) => notePageGate<JourneyState & { pageGate?: PageGate }>(token, d.proof ? { ...d, pageGate: d.proof.pageGate } : d)),
  vacancies: (token: string) => api.get<{ vacancies: JourneyVacancy[] }>(`/consent/${enc(token)}/journey/vacancies`, journeyHeaders(token)),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>(`/consent/${enc(token)}/journey/send-otp`, channel ? { channel } : {}, journeyHeaders(token)),
  prove: (token: string, otpRequestId: string, code: string) =>
    api.post<{ journeyProof: string }>(`/consent/${enc(token)}/journey/proof`, { otpRequestId, code }, journeyHeaders(token)).then((r) => {
      journeyProof.set(token, r.journeyProof);
      return r;
    }),
  confirm: (token: string, vacancies: Array<{ id: string; round: string }>, acceptBelowMinimum: boolean) =>
    api.post<{ confirmed: number; vacancies: Array<{ id: string; code: string; confirmed: boolean; status: string; error?: string }> }>(
      `/consent/${enc(token)}/journey/vacancies/confirm`, { vacancies, acceptBelowMinimum }, journeyHeaders(token)),
  payment: (token: string) => api.post<JourneyPayment>(`/consent/${enc(token)}/journey/payment`, {}, journeyHeaders(token)),
};

// ---- Vacancy confirmation by the owner (VacancyConfirmController; rev 192 fix S3) ----

export interface VacancyConfirmDetails {
  /** NO_CODE_PROOF: when the gate is closed only this and maskedPhone are filled in. */
  pageGate?: PageGate;
  vacancyCode: string;
  /** awaiting_confirmation: the page asks to confirm; open: already confirmed; anything else: no longer waiting. */
  status: string;
  maskedPhone: string;
  sentToLast4: string;
  expiresAt: string;
  preferredLanguage: string | null;
  business: string;
  /** The trade (Cook, Electrician…); roleTitle when the owner named the job. */
  trade: string;
  roleTitle: string | null;
  headcountCount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string;
  shift: string;
  /** YYYY-MM-DD, or empty. */
  startDate: string;
  /** 29 Nov: the salary is below the legal minimum for this work (the agent told him and ticked it). */
  belowLegalMinimum?: boolean;
  /** The legal minimum a month, only when belowLegalMinimum. */
  legalMinimumPaise?: number | null;
}

export interface VacancyConfirmed {
  vacancyCode: string;
  status: string;
  confirmedAt: string;
}

/** P08-Payout (3 Dec 2026): the payout-details link (UPI or bank), confirmed by a code. */
export interface PayoutLinkDetails { valid: boolean; ownerType: string; ownerName: string; maskedPhone: string }
export interface PayoutSaved { maskedValue: string; status: string }
export const payoutApi = {
  details: (token: string) => api.get<PayoutLinkDetails>(`/payout-accounts/link/${enc(token)}`, PUBLIC),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>('/payout-accounts/send-otp', { token, ...(channel ? { channel } : {}) }, PUBLIC),
  submit: (token: string, otpRequestId: string, otpCode: string, details: { method: 'upi'; upiId: string } | { method: 'bank'; accountNumber: string; ifsc: string }) =>
    api.post<PayoutSaved>('/payout-accounts/submit', { token, otpRequestId, otpCode, ...details }, PUBLIC),
};

export const vacancyConfirmApi = {
  details: (token: string) => api.get<VacancyConfirmDetails>(`/vacancy-confirm/${enc(token)}`, pub(token)).then((d) => notePageGate(token, d)),
  sendOtp: (token: string, channel?: 'sms') => api.post<OtpSent>(`/vacancy-confirm/${enc(token)}/send-otp`, channel ? { channel } : {}, pub(token)),
  /** 1 Dec: `acceptBelowMinimum` — the owner's own tick when the salary is below the legal minimum. */
  confirm: (token: string, otpRequestId: string, code: string, acceptBelowMinimum?: boolean) =>
    api.post<VacancyConfirmed>(`/vacancy-confirm/${enc(token)}`, { otpRequestId, code, ...(acceptBelowMinimum ? { acceptBelowMinimum: true } : {}) }, pub(token)),
  /** NO_CODE_PROOF: confirming with the page pass (the header) and no code. */
  confirmWithoutCode: (token: string, acceptBelowMinimum?: boolean) =>
    api.post<VacancyConfirmed>(`/vacancy-confirm/${enc(token)}`, { ...(acceptBelowMinimum ? { acceptBelowMinimum: true } : {}) }, pub(token)),
  /** Item 19 (3 Dec 2026): "Details are wrong" tells the agent to call; nothing on the vacancy changes. */
  detailsWrong: (token: string, note: string) =>
    api.post<{ reported: boolean; agentTold: boolean }>(`/vacancy-confirm/${enc(token)}/details-wrong`, note.trim() ? { note: note.trim() } : {}, pub(token)),
};
