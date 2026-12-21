import type {
  AppConfig,
  AuthResult,
  BusinessShift,
  BusinessForm,
  CallbackRequest,
  CustomerAccount,
  DeletionInfo,
  DeletionResult,
  FormOptions,
  JobSeekerForm,
  Language,
  OtpProof,
  OtpSent,
  PinStartState,
  PhoneVerified,
  ProfileHome,
  ProfileKind,
  ReferralForm,
  RegisterResult,
  SheetLink,
  SheetPurpose,
  StepUpPurpose,
  VacancyDraft,
  VacancySummary,
  LegalDocumentView, Journey, OfferReply, PaymentsView, CallbackRequestItem, ProfileDetails, DetailsValue, PhoneChangeRequest, WorkersAnswer, LeadKind, ReferralLeadsAnswer, FirstHirePlan, FirstHireStatus, ReusableDetails, SignedCopy, TimeChangeRequestResult, ChatStep, ChatView, PayoutChangeCancelled,
} from './types';
import type { BusinessPartnerApi } from './v3b';

/**
 * Everything the screens can ask the server. Two implementations:
 * `liveCustomerApi` (the contract in docs/customer-app-api.md, src/api/live.ts)
 * and `mockCustomerApi` (pretend data, src/api/mock.ts), chosen by
 * EXPO_PUBLIC_API_MODE. Token refresh and the installation header happen in
 * the HTTP client, never in screens.
 */
export interface CustomerApi extends BusinessPartnerApi {
  /** GET /config: is Google on, its client ids, OTP test mode. */
  config(): Promise<AppConfig>;

  // Sign-in (no token yet)
  /** `resendOf` = the previous requestId, for "Resend code". */
  sendSignInOtp(phone: string, resendOf?: string): Promise<OtpSent>;
  verifySignInOtp(input: { phone: string; requestId: string; code: string; contactConsent: boolean }): Promise<AuthResult>;
  signInWithGoogle(idToken: string): Promise<AuthResult>;
  /** PIN sign-in (config signInMode "pin"): what to show for this number. */
  pinStart(phone: string): Promise<{ state: PinStartState; lockedUntil: string | null }>;
  /** A new number (or after Laboura's check) sets its 4-digit PIN and is signed in. */
  pinSet(input: { phone: string; pin: string; pinAgain: string; contactConsent: boolean }): Promise<AuthResult>;
  /** Number + PIN. */
  pinSignIn(input: { phone: string; pin: string }): Promise<AuthResult>;
  /** Field names as the server reads them (contract 3.2): idToken, nonce (raw), name. */
  signInWithApple(input: { idToken: string; nonce: string; name: string | null }): Promise<AuthResult>;
  signOut(): Promise<void>;

  // The signed-in account
  me(): Promise<CustomerAccount>;
  updateMe(input: { language?: Language; contactMe?: boolean }): Promise<CustomerAccount>;
  setLastProfile(profileId: string): Promise<void>;
  /** Google / Apple accounts give no phone: verify one before any profile. */
  sendPhoneOtp(input: { phone: string; contactConsent: boolean; resendOf?: string }): Promise<OtpSent>;
  verifyPhoneOtp(input: { phone: string; requestId: string; code: string }): Promise<PhoneVerified>;
  /** A fresh OTP to the verified mobile for a sensitive action (or a registration). */
  sendStepUp(purpose: StepUpPurpose, resendOf?: string): Promise<OtpSent>;
  /** Checks a step-up code on this session (POST /auth/step-up/verify); the protected call follows. */
  verifyStepUp(purpose: StepUpPurpose, otp: OtpProof): Promise<void>;

  // My details and my mobile number (6 Dec 2026)
  /** The profile's own details, with what is locked and why. */
  profileDetails(profileId: string): Promise<ProfileDetails>;
  /** Only the changed details; answers the details after the save. */
  updateProfileDetails(profileId: string, changes: Record<string, DetailsValue>): Promise<ProfileDetails>;
  /** A code to the NEW number; needs a fresh step-up change_phone (code to the current number) first. */
  sendPhoneChangeOtp(newPhone: string, resendOf?: string): Promise<OtpSent>;
  /** The new number's code: the account (and my own records) move to the new number. */
  verifyPhoneChange(input: { newPhone: string; requestId: string; code: string }): Promise<CustomerAccount>;
  /** Old SIM lost: a code to the NEW number, no step-up (POST /me/phone-change/lost-old/send). */
  sendLostOldPhoneOtp(newPhone: string, resendOf?: string): Promise<OtpSent>;
  /** Old SIM lost: the new number's code; nothing changes yet, an agent calls the new number. */
  requestLostOldPhoneChange(input: { newPhone: string; requestId: string; code: string }): Promise<PhoneChangeRequest>;

  // Registration
  /**
   * The role picker: starts a sign-up (tracker stage A). Answers the existing profile id when I already have that kind.
   * `alreadyRegistered` (21 Dec 2026): the number is on a record our team made that this account cannot open; the
   * server asked a call-back for the person, and the app says so instead of opening the form.
   */
  startSignup(kind: ProfileKind): Promise<{ existingProfileId: string | null; alreadyRegistered?: boolean }>;
  formOptions(): Promise<FormOptions>;
  /** Under 18 → false. Nothing is stored. */
  ageCheck(dateOfBirth: string): Promise<{ adult: boolean }>;
  registerJobSeeker(form: JobSeekerForm, otp: OtpProof): Promise<RegisterResult>;
  registerBusiness(form: BusinessForm, otp: OtpProof): Promise<RegisterResult>;
  registerReferralPartner(form: ReferralForm, otp: OtpProof): Promise<RegisterResult>;
  /** A fresh link page for the signed-in person, opened in the secure sheet. */
  sheetLink(profileId: string, purpose: SheetPurpose, documentId?: string): Promise<SheetLink>;
  /**
   * 3 Dec 2026: my own payout-details link (job seeker; business owner; partner), opened in the app's Payout screen.
   * Partner test (21 Dec 2026): only after a fresh step-up `payout_details` (the PIN in PIN sign-in, a code otherwise).
   */
  payoutLink(profileId: string, otp: OtpProof): Promise<SheetLink>;
  /** Partner test (21 Dec 2026): cancel a change of my UPI ID / bank account during its 48-hour wait (step-up `payout_details`). */
  cancelPayoutChange(profileId: string, otp: OtpProof): Promise<PayoutChangeCancelled>;
  /** 3 Dec 2026 (item 12): my signed terms or agreement, each with a printable copy link. */
  signedCopies(profileId: string): Promise<SignedCopy[]>;
  /** 26 Nov: the owner's result link (P05) for one of his interviews, once the result opens. */
  interviewResultLink(profileId: string, interviewId: string): Promise<SheetLink>;
  /** 4 Dec 2026: "Ask to change the time" on my own upcoming interview — a request to my agent (text optional, 300 characters). */
  askInterviewTimeChange(profileId: string, interviewId: string, text?: string): Promise<TimeChangeRequestResult>;

  // Home
  home(profileId: string): Promise<ProfileHome>;

  // Legal documents (rev 176): the current terms and re-consent by a fresh OTP
  legalDocument(profileId: string, language: string): Promise<LegalDocumentView>;
  acceptTerms(profileId: string, input: { purposes: string[]; language: string; otp: OtpProof; textHash?: string }): Promise<{ version: string }>;

  // The business's own shifts (17 Nov): a vacancy picks one
  shifts(profileId: string): Promise<BusinessShift[]>;
  addShift(profileId: string, input: { name: string; startTime: string; endTime: string }): Promise<BusinessShift>;
  removeShift(profileId: string, shiftId: string): Promise<void>;

  // Business vacancies: a draft, then the contact person's fresh OTP
  createVacancy(profileId: string, draft: VacancyDraft): Promise<VacancySummary>;
  /** `otp` null = retry after the minimum-wage tick with the OTP already checked. */
  confirmVacancy(profileId: string, draftId: string, input: { otp: OtpProof | null; ownerToldMinimumWage: boolean }): Promise<VacancySummary>;

  /** "Welcome back": name and place from one of my own profiles, to start a new kind of profile (2 Dec). */
  reuseDetails(profileId: string): Promise<ReusableDetails>;

  // The ₹499 first hire (owner, 1–2 Dec 2026): the business's own plan, payment and guarantee
  firstHire(profileId: string): Promise<FirstHireStatus>;
  chooseFirstHirePlan(profileId: string, plan: FirstHirePlan): Promise<FirstHireStatus>;
  /** The UPI link and QR for the ₹499; a request still waiting is shown again, never doubled. */
  payFirstHire(profileId: string): Promise<FirstHireStatus>;
  /** Add the guarantee to a ₹499 first hire while the worker is still in the job (15% less the ₹499). */
  addFirstHireGuarantee(profileId: string): Promise<FirstHireStatus>;

  // "A worker left" (contract 8.2): the business tells us; the call team calls and files the claim
  workers(profileId: string): Promise<WorkersAnswer>;
  reportWorkerLeft(profileId: string, placementId: string, input: { workerLeftOn: string; reason: string; note: string | null }): Promise<{ reportId: string; status: string }>;

  // Referral partner: send a lead (contract 7.3b) — switched on by the server
  referralLeads(profileId: string): Promise<ReferralLeadsAnswer>;
  /** Name and mobile are enough; who they are and the area are optional (Agastya, 21 Nov). */
  sendReferralLead(profileId: string, input: { name: string; phone: string; personAgreed: boolean; kind?: LeadKind; area?: string }): Promise<{ leadId: string; stage: string }>;

  // App v3 (6 Dec 2026)
  /** A job seeker's whole journey: profile shared, offers, interviews, results, hits (GET …/journey). */
  journey(profileId: string): Promise<Journey>;
  /** Yes / No to an offer in the app (the link page's rules). "no" without confirmHit → 409 CONFIRM_HIT. Answers the journey after. */
  replyToOffer(profileId: string, interviewId: string, reply: OfferReply): Promise<Journey>;
  /** Money due, paid (receipts, invoices), refunds and the saved payout details (GET …/payments). */
  payments(profileId: string): Promise<PaymentsView>;
  /** My call-back requests, newest first (Help → My requests). */
  callbackRequests(): Promise<CallbackRequestItem[]>;

  // In-app chat (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): a button bot first, then our team.
  // `profileId` only picks among my own profiles; the server works out the rest from the sign-in.
  /** GET /me/chat: the open chat (or none), its last 100 messages and the team's hours. */
  chat(profileId: string): Promise<ChatView>;
  /** POST /me/chat/start: the open chat, or a new one with the bot's greeting and menu, in the app's language. */
  chatStart(profileId: string, language: string): Promise<ChatStep>;
  /** POST /me/chat/tap: a bot button was tapped (409 CHAT_BUTTON_STALE when it is not on the latest bot message). */
  chatTap(profileId: string, buttonId: string): Promise<ChatStep>;
  /** POST /me/chat/message: typed text, 1–1000 characters. */
  chatMessage(profileId: string, text: string): Promise<ChatStep>;
  /** GET /me/chat/updates: messages after `after` (a message id; null = all). */
  chatUpdates(profileId: string, after: string | null): Promise<ChatStep>;
  /** POST /me/chat/close: I end the chat. */
  chatClose(profileId: string): Promise<ChatStep>;

  // Help and privacy
  requestCallback(request: CallbackRequest): Promise<{ id: string }>;
  deletionInfo(): Promise<DeletionInfo>;
  requestDeletion(input: { otp: OtpProof; acceptGuaranteeLoss: boolean }): Promise<DeletionResult>;
}
