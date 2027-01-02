import type {
  AppConfig,
  AuthResult,
  BusinessShift,
  ChatPage,
  ChatSend,
  BusinessForm,
  CallbackRequest,
  CustomerAccount,
  DeletionInfo,
  DeletionNowResult,
  DeletionResult,
  FormOptions,
  JobSeekerForm,
  Language,
  OtpProof,
  FoundProfile, FoundShop, Pin, Place, ShopHit,
  OtpSent,
  PinStart,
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
  LegalDocumentView, Journey, OfferReply, PaymentsView, CallbackRequestItem, ProfileDetails, DetailsValue, PhoneChangeRequest, WorkersAnswer, LeadKind, ReferralLeadsAnswer, FirstHirePlan, FirstHireStatus, ReusableDetails, MyPermission, SignedCopy, TimeChangeRequestResult,
} from './types';
import type { BlueApi } from './blue';
import type { InterestApi } from './interest';
import type { MeetingsApi } from './meetings';
import type { ShopCheckApi } from './shopCheck';
import type { BusinessPartnerApi } from './v3b';

/**
 * Everything the screens can ask the server. Two implementations:
 * `liveCustomerApi` (the contract in docs/customer-app-api.md, src/api/live.ts)
 * and `mockCustomerApi` (pretend data, src/api/mock.ts), chosen by
 * EXPO_PUBLIC_API_MODE. Token refresh and the installation header happen in
 * the HTTP client, never in screens.
 */
export interface CustomerApi extends BusinessPartnerApi, BlueApi, InterestApi, MeetingsApi, ShopCheckApi {
  /** GET /config: is Google on, its client ids, OTP test mode. */
  config(): Promise<AppConfig>;

  // Sign-in (no token yet)
  /** `resendOf` = the previous requestId, for "Resend code". */
  sendSignInOtp(phone: string, resendOf?: string): Promise<OtpSent>;
  verifySignInOtp(input: { phone: string; requestId: string; code: string; contactConsent: boolean }): Promise<AuthResult>;
  signInWithGoogle(idToken: string): Promise<AuthResult>;
  /** PIN sign-in (config signInMode "pin"): what to show for this number. */
  pinStart(phone: string): Promise<PinStart>;
  /** The WhatsApp code before a PIN is made (contract 3.1c); `resendOf` = the previous requestId. */
  sendPinCode(phone: string, resendOf?: string): Promise<OtpSent>;
  /** Right code: nobody is signed in yet, this phone may now make the PIN with that requestId (5 minutes). */
  /** `found`: the profiles this number opens, [] for none; null when the server did not say. */
  checkPinCode(input: { phone: string; requestId: string; code: string }): Promise<{ found: FoundProfile[] | null }>;
  /** A new number (or after Laboura's check) sets its 4-digit PIN and is signed in. */
  pinSet(input: { phone: string; pin: string; pinAgain: string; contactConsent: boolean; otpRequestId?: string }): Promise<AuthResult>;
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
  /** The role picker: starts a sign-up (tracker stage A). Answers the existing profile id when I already have that kind. */
  /** `withTeam`: Laboura's team already registered this number for this kind (only a newer server says so). */
  startSignup(kind: ProfileKind): Promise<{ existingProfileId: string | null; withTeam?: boolean }>;
  formOptions(): Promise<FormOptions>;
  /** Areas by name; the point only puts the near ones first. [] from a server without the list. */
  places(query: string, near: Pin | null): Promise<Place[]>;
  /** The known areas around a point, nearest first (up to 20 km). [] from a server without the list. */
  placesAround(point: Pin): Promise<{ name: string; km: number }[]>;
  /** Shops on Google by name, near ones first. Null: the search is not working now. */
  findShops(text: string, sessionToken: string, near: Pin | null): Promise<ShopHit[] | null>;
  pickShop(placeId: string, sessionToken: string): Promise<FoundShop>;
  /** The Contact page's chat (contract 28): always my own. */
  chat(): Promise<ChatPage>;
  chatUnread(): Promise<number>;
  /** The assistant answers in the same call (it can take some seconds). */
  sendChat(message: ChatSend): Promise<ChatPage>;
  chatPerson(): Promise<ChatPage>;
  chatRead(): Promise<void>;
  chatClose(): Promise<ChatPage>;
  reportAnswer(messageId: string): Promise<ChatPage>;
  /** Under 18 → false. Nothing is stored. */
  ageCheck(dateOfBirth: string): Promise<{ adult: boolean }>;
  registerJobSeeker(form: JobSeekerForm, otp: OtpProof): Promise<RegisterResult>;
  registerBusiness(form: BusinessForm, otp: OtpProof): Promise<RegisterResult>;
  registerReferralPartner(form: ReferralForm, otp: OtpProof): Promise<RegisterResult>;
  /** A fresh link page for the signed-in person, opened in the secure sheet. */
  sheetLink(profileId: string, purpose: SheetPurpose, documentId?: string): Promise<SheetLink>;
  /** 3 Dec 2026: my own payout-details link (job seeker; business owner), opened in the app's Payout screen. */
  payoutLink(profileId: string): Promise<SheetLink>;
  /** 3 Dec 2026 (item 12): my signed terms or agreement, each with a printable copy link. */
  signedCopies(profileId: string): Promise<SignedCopy[]>;
  /** The job seeker's six permissions; null from a server that does not have the page yet. */
  myPermissions(profileId: string): Promise<MyPermission[] | null>;
  /** Take one back or give it again; the PIN is the proof. Answers the list as it is afterwards. */
  setPermission(profileId: string, purpose: string, given: boolean, otp: OtpProof): Promise<MyPermission[]>;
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

  // Help and privacy
  requestCallback(request: CallbackRequest): Promise<{ id: string }>;
  deletionInfo(): Promise<DeletionInfo>;
  /** Erased at once, when `canDeleteNow`. 409 DELETE_BLOCKED (`blockers`) or GUARANTEE_WARNING_REQUIRED do not use up the proof. */
  deleteNow(input: { otp: OtpProof | null; acceptGuaranteeLoss: boolean }): Promise<DeletionNowResult>;
  requestDeletion(input: { otp: OtpProof; acceptGuaranteeLoss: boolean }): Promise<DeletionResult>;
  /** "Keep my account": takes the request back, while Laboura's team has not started on it (409 after that). */
  cancelDeletion(): Promise<void>;
}
