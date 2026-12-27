import { File } from 'expo-file-system';
import { createApiClient, type ApiClient } from '@/api/client';
import { isApiError } from '@/api/errors';
import type {
  AadhaarQrResult,
  AgreementDetails,
  InterviewResultDetails,
  InterviewResultInput,
  OwnerPhotoState,
  PageGate,
  PhotoPlace,
  ShopPhotoKind,
  LegalDocument,
  OtherIdResult,
  OtherIdType,
  OtpSent,
  PartnerOpen,
  PartnerPayout,
  PartnerStatus,
  PartnerTerms,
  PaymentSummary,
  PayoutLinkDetails,
  PhotoFile,
  RegistrationOpen,
  RegistrationStatus,
  RegistrationTerms,
} from './types';

/**
 * The native verification steps (consent, selfie, ID check, terms and ₹499,
 * the referral partner's steps, the business agreement) call the SAME
 * endpoints as the SMS link pages, with the person's own link token — the
 * app gets it from POST /me/profiles/:id/links for the signed-in person.
 * So every server check stays exactly as it is: the code sent to the
 * person's own number for that link (AC-3), the live-camera rules, the
 * Aadhaar QR check, the terms text hash, the payment rules. Nothing new on
 * the server.
 */
export interface StepsApi {
  // Job seeker registration (/registration/:token/…)
  registrationStatus(token: string, requestId?: string | null): Promise<RegistrationStatus>;
  sendLinkOtp(token: string): Promise<OtpSent>;
  verifyRegistrationOtp(token: string, requestId: string, code: string): Promise<RegistrationOpen>;
  /** `lang`: the app's language. The server answers in English for a language it has no text in. */
  legalDocument(key: 'job_seeker_terms' | 'business_agreement' | 'referral_terms', lang?: string): Promise<LegalDocument>;
  submitConsent(token: string, requestId: string, purposes: string[], textHash?: string): Promise<{ success: boolean }>;
  registrationSelfie(token: string, requestId: string, photo: PhotoFile): Promise<unknown>;
  registrationAadhaarQr(token: string, requestId: string, qrText: string): Promise<AadhaarQrResult>;
  registrationCaptureNonce(token: string, requestId: string): Promise<{ captureNonce: string; expiresInSeconds: number }>;
  registrationOtherId(token: string, requestId: string, idType: OtherIdType, idNumber: string, photo: PhotoFile, captureNonce: string): Promise<OtherIdResult>;
  registrationTerms(token: string, requestId: string): Promise<RegistrationTerms>;
  acceptRegistrationTerms(token: string, requestId: string): Promise<{ payment: { upiReference: string; amountPaise: number } }>;
  sendPaymentOnlyLink(token: string, requestId: string, phone: string): Promise<{ expiresAt: string }>;
  paymentSummary(payPageToken: string): Promise<PaymentSummary>;
  utrHint(payPageToken: string, utr: string): Promise<{ saved: boolean }>;

  // Referral partner (/referral-registration/:token/…)
  partnerStatus(token: string, requestId?: string | null): Promise<PartnerStatus>;
  verifyPartnerOtp(token: string, requestId: string, code: string): Promise<PartnerOpen>;
  partnerTerms(token: string, requestId: string): Promise<PartnerTerms>;
  acceptPartnerTerms(token: string, requestId: string): Promise<{ success: boolean }>;
  partnerSelfie(token: string, requestId: string, photo: PhotoFile): Promise<unknown>;
  partnerAadhaarQr(token: string, requestId: string, qrText: string): Promise<AadhaarQrResult & { nextStep?: string }>;
  partnerCaptureNonce(token: string, requestId: string): Promise<{ captureNonce: string; expiresInSeconds: number }>;
  partnerOtherId(token: string, requestId: string, idType: OtherIdType, idNumber: string, photo: PhotoFile, captureNonce: string): Promise<OtherIdResult & { nextStep?: string }>;
  partnerPayout(token: string, requestId: string, details: PartnerPayout): Promise<{ id: string; maskedValue: string; status: string }>;

  // Business agreement (/consent/:token)
  agreementDetails(token: string): Promise<AgreementDetails>;
  agreementSigned(token: string): Promise<{ signedAt: string; signedName: string; businessName: string }>;
  signAgreement(token: string, otpRequestId: string, otpCode: string, signedName: string): Promise<{ signedAt: string }>;
  /** The same signature when the link opened without a code (the page gate is open). */
  signAgreementWithoutCode(token: string, signedName: string, textHash?: string): Promise<{ signedAt: string }>;
  /** Rev 211: the owner's live selfie, then the shop photo with the phone's place — before signing. */
  agreementOwnerPhoto(token: string, kind: 'selfie' | 'shop', photo: PhotoFile, place?: PhotoPlace, shopKind?: ShopPhotoKind): Promise<{ ownerPhotos: OwnerPhotoState }>;

  // Interview result (/interviews/result/:token — the P05 link; 26 Nov: also from the app)
  interviewResultDetails(token: string): Promise<InterviewResultDetails>;
  sendInterviewResultOtp(token: string): Promise<OtpSent>;
  submitInterviewResult(token: string, otpRequestId: string, otpCode: string, input: InterviewResultInput): Promise<unknown>;

  // Payout details of a job seeker or business (/payout-accounts/… — the P08 page's endpoints; 3 Dec 2026)
  payoutDetails(token: string): Promise<PayoutLinkDetails>;
  sendPayoutOtp(token: string): Promise<OtpSent>;
  submitPayout(token: string, otpRequestId: string, otpCode: string, details: PartnerPayout): Promise<{ maskedValue: string; status: string }>;
}

/** Sent where a step still names a code request: with the page gate open there is none, and the server ignores it. */
export const PAGE_PASS_REQUEST_ID = 'page-pass';

/** True when the server opened this link's steps without a code. */
export function openWithoutCode(data: { pageGate?: PageGate } | null | undefined): boolean {
  return data?.pageGate?.state === 'open';
}

const enc = encodeURIComponent;
/** The server's names for the second owner photo. */
const SHOP_VARIANT: Record<ShopPhotoKind, 'board' | 'fssai' | 'workspace'> = { shop_board: 'board', fssai_with_owner: 'fssai', workspace: 'workspace' };
const PUBLIC = { auth: false } as const;
/** Photo uploads on slow signal get longer than the usual 20 seconds. */
const UPLOAD_TIMEOUT_MS = 60_000;

function photoForm(fields: Record<string, string>, photo: PhotoFile): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  // The server refuses anything not marked as a live camera capture.
  form.append('captureSource', 'live_camera');
  // The app's fetch is expo/fetch (SDK 58), which cannot read React Native's { uri, name, type }
  // file part: it threw before sending anything and the screen said "No internet" (19 Dec 2026).
  // It does take an object with bytes(), name and type; the file is read only when the request is sent.
  form.append('photo', { name: photo.name, type: photo.type, bytes: () => new File(photo.uri).bytes() } as unknown as Blob);
  return form;
}

/** The link endpoints at the API's root (no /customer-api prefix, no customer token). */
export function liveStepsApi(baseUrl: string, fetchImpl?: typeof fetch): StepsApi {
  const api: ApiClient = createApiClient({ baseUrl, getToken: () => null, onUnauthorized: () => undefined, fetchImpl });
  // The page pass of each link, for as long as the app runs: a link opens on a few phones only, so the
  // pass the server issued on the first call goes back with every later call for the same link.
  const passes = new Map<string, string>();
  const passHeaders = (token: string): Record<string, string> => {
    const pass = passes.get(token);
    return pass ? { 'x-page-pass': pass } : {};
  };
  // The language of each text the server showed: consent is recorded in the language the person really read.
  const shownIn = new Map<string, string>();
  const pub = (token: string) => ({ auth: false as const, headers: passHeaders(token) });
  const noted = async <T extends { pageGate?: PageGate }>(token: string, answer: Promise<T>): Promise<T> => {
    const data = await answer;
    if (data?.pageGate?.pass) passes.set(token, data.pageGate.pass);
    return data;
  };
  const upload = <T>(token: string, path: string, form: FormData) => api.request<T>(path, { method: 'POST', form, auth: false, headers: passHeaders(token), timeoutMs: UPLOAD_TIMEOUT_MS });
  return {
    registrationStatus: (token, requestId) => noted(token, api.get<RegistrationStatus>(`/registration/${enc(token)}/status`, { ...pub(token), query: { requestId: requestId ?? undefined } })),
    sendLinkOtp: (token) => api.post('/consent/send-otp', { token }, pub(token)),
    verifyRegistrationOtp: (token, requestId, code) => api.post(`/registration/${enc(token)}/verify-otp`, { requestId, code }, pub(token)),
    legalDocument: async (key, lang = 'en') => {
      const doc = await api.get<LegalDocument>(`/legal/documents/${key}`, { ...PUBLIC, query: { lang, in: 'app' } });
      shownIn.set(doc.hash, doc.language ?? 'en');
      return doc;
    },
    submitConsent: (token, requestId, purposes, textHash) =>
      api.post('/consent/submit', { token, otpRequestId: requestId, purposes, language: shownIn.get(textHash ?? '') ?? 'en', ...(textHash ? { textHash } : {}) }, pub(token)),
    registrationSelfie: (token, requestId, photo) => upload(token, `/registration/${enc(token)}/selfie`, photoForm({ requestId }, photo)),
    registrationAadhaarQr: (token, requestId, qrText) => api.post(`/registration/${enc(token)}/aadhaar-qr`, { requestId, qrText }, pub(token)),
    registrationCaptureNonce: (token, requestId) => api.post(`/registration/${enc(token)}/other-id/capture-nonce`, { requestId }, pub(token)),
    registrationOtherId: (token, requestId, idType, idNumber, photo, captureNonce) =>
      upload(token, `/registration/${enc(token)}/other-id`, photoForm({ requestId, idType, idNumber, captureNonce }, photo)),
    registrationTerms: (token, requestId) => api.get(`/registration/${enc(token)}/terms`, { ...pub(token), query: { requestId } }),
    acceptRegistrationTerms: (token, requestId) => api.post(`/registration/${enc(token)}/terms-and-payment`, { requestId, acceptTerms: true, language: 'en' }, pub(token)),
    sendPaymentOnlyLink: (token, requestId, phone) => api.post(`/registration/${enc(token)}/payment-only-link`, { requestId, phone }, pub(token)),
    paymentSummary: (payPageToken) => api.get(`/payments/request/${enc(payPageToken)}/summary`, PUBLIC),
    utrHint: (payPageToken, utr) => api.post(`/payments/request/${enc(payPageToken)}/utr-hint`, { utr }, PUBLIC),

    partnerStatus: (token, requestId) => noted(token, api.get<PartnerStatus>(`/referral-registration/${enc(token)}/status`, { ...pub(token), query: { requestId: requestId ?? undefined } })),
    verifyPartnerOtp: (token, requestId, code) => api.post(`/referral-registration/${enc(token)}/verify-otp`, { requestId, code }, pub(token)),
    partnerTerms: (token, requestId) => api.get(`/referral-registration/${enc(token)}/terms`, { ...pub(token), query: { requestId } }),
    // Referral Partner Terms v1.0: the terms, call recording and the separate ID-check consent (S2).
    acceptPartnerTerms: (token, requestId) =>
      api.post('/consent/submit', { token, otpRequestId: requestId, purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'], language: 'en' }, pub(token)),
    partnerSelfie: (token, requestId, photo) => upload(token, `/referral-registration/${enc(token)}/selfie`, photoForm({ requestId }, photo)),
    partnerAadhaarQr: (token, requestId, qrText) => api.post(`/referral-registration/${enc(token)}/aadhaar-qr`, { requestId, qrText }, pub(token)),
    partnerCaptureNonce: (token, requestId) => api.post(`/referral-registration/${enc(token)}/other-id/capture-nonce`, { requestId }, pub(token)),
    partnerOtherId: (token, requestId, idType, idNumber, photo, captureNonce) =>
      upload(token, `/referral-registration/${enc(token)}/other-id`, photoForm({ requestId, idType, idNumber, captureNonce }, photo)),
    partnerPayout: (token, requestId, details) => api.post(`/referral-registration/${enc(token)}/upi`, { otpRequestId: requestId, ...details }, pub(token)),

    agreementDetails: (token) => noted(token, api.get<AgreementDetails>(`/consent/${enc(token)}`, pub(token))),
    agreementSigned: (token) => api.get(`/consent/${enc(token)}/signed`, pub(token)),
    // v1.1 "Signing by OTP": terms, authority and call recording — three ticks.
    signAgreement: (token, otpRequestId, otpCode, signedName) =>
      api.post('/consent/submit', { token, otpRequestId, otpCode, signedName, purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] }, pub(token)),
    signAgreementWithoutCode: (token, signedName, textHash) =>
      // `textHash`: the text shown at the sign-up, before this link was made; the server signs no other text.
      api.post('/consent/submit', { token, signedName, purposes: ['agreement_terms', 'agreement_authority', 'call_recording'], ...(textHash ? { textHash } : {}) }, pub(token)),
    agreementOwnerPhoto: (token, kind, photo, place = {}, shopKind) => {
      const fields: Record<string, string> = { kind };
      if (shopKind) fields.shopVariant = SHOP_VARIANT[shopKind];
      for (const [k, v] of Object.entries(place)) if (v !== undefined) fields[k] = String(v);
      return upload(token, `/consent/${enc(token)}/owner-photo`, photoForm(fields, photo));
    },

    interviewResultDetails: (token) => api.get(`/interviews/result/${enc(token)}`, pub(token)),
    sendInterviewResultOtp: (token) => api.post(`/interviews/result/${enc(token)}/otp`, {}, pub(token)),
    submitInterviewResult: (token, otpRequestId, otpCode, input) => api.post(`/interviews/result/${enc(token)}`, { otpRequestId, otpCode, ...input }, pub(token)),

    payoutDetails: (token) => api.get(`/payout-accounts/link/${enc(token)}`, pub(token)),
    sendPayoutOtp: (token) => api.post('/payout-accounts/send-otp', { token }, pub(token)),
    submitPayout: (token, otpRequestId, otpCode, details) => api.post('/payout-accounts/submit', { token, otpRequestId, otpCode, ...details }, pub(token)),
  };
}

/** The token at the end of the link the server issued (…/p/register/<token>, …/p/partner/<token>, …/p/agreement/<token>). */
export function tokenFromLink(url: string): string | null {
  const path = url.split(/[?#]/)[0] ?? '';
  const last = path.split('/').filter(Boolean).pop();
  return last && /^[A-Za-z0-9_-]{16,}$/.test(last) ? decodeURIComponent(last) : null;
}

/** The code for this link ran out (or was never verified): back to the code step; finished steps stay finished. */
export function isCodeExpired(error: unknown): boolean {
  // Only the server's "no verified code for this link" answers (registration, partner and consent
  // controllers) — not any message that happens to say "code" (e.g. "A valid IFSC code is required").
  return isApiError(error) && error.status === 400 && CODE_EXPIRED.test(error.message);
}

const CODE_EXPIRED = /OTP to the registered mobile is required|OTP verification is required|Valid owner OTP is required|Invalid or expired OTP|Wrong or expired code/i;

/** The link was already used up (the agreement is signed, the partner's payout details saved). */
export function isLinkUsed(error: unknown): boolean {
  return isApiError(error) && /already been used/i.test(error.message);
}

/** Pages the person opens in the browser from a step: the signed agreement and the ₹499 receipt (link-page routes at the API root). */
export function agreementCopyUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, '')}/consent/${encodeURIComponent(token)}/signed/copy`;
}

export function receiptUrl(baseUrl: string, paymentId: string, receiptToken: string): string {
  return `${baseUrl.replace(/\/$/, '')}/payments/${encodeURIComponent(paymentId)}/receipt?token=${encodeURIComponent(receiptToken)}`;
}
