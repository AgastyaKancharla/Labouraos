/**
 * The app's own model of what the server tells it. Screens only ever see
 * these types. `live.ts` maps the API contract (docs/customer-app-api.md,
 * /customer-api/v1) to and from them, so a contract change touches one file.
 *
 * Rules these types encode (the server enforces them too; the app never
 * relies on hiding alone):
 * - A job seeker never gets a business name before an interview is booked:
 *   `JobSeekerHome.interview` only exists once it is booked.
 * - A business never gets a candidate's phone number: no candidate type here
 *   has a phone field at all.
 * - A referral partner sees referred people by first name and stage only.
 * - Customer requests never name another person's record: the server works
 *   out "me" from the sign-in. Profile ids here are the signed-in person's own.
 */

/** English only, everywhere (Master Guide rev 193, 17 Nov). */
/** The language the server uses for messages, terms and the agreement: English for now (the app's screens have their own, see i18n). */
export type Language = 'en';
export const MESSAGE_LANGUAGE: Language = 'en';
export type ProfileKind = 'job_seeker' | 'business' | 'referral_partner';
export type StepState = 'done' | 'in_progress' | 'not_started';
export type SalaryPeriod = 'monthly' | 'daily';
export type Shift = 'day' | 'night' | 'rotational' | 'any';
export type HeardFrom = 'missed_call' | 'ad' | 'referral_partner' | 'field_visit' | 'social_media' | 'walk_in' | 'laboura_app';

/** Legal minimum wage zone of a business (Karnataka notification of 22 May 2026). */
export type MinimumWageZone = 1 | 2 | 3;

// ---------------------------------------------------------------- account

export interface ProfileSummary {
  /** The signed-in person's link to this profile (not the record id). */
  id: string;
  kind: ProfileKind;
  /** JS-, BZ- or RF- code once the record exists. */
  code: string | null;
  /** Job seeker: first name. Business: board name. Partner: name. */
  displayName: string;
  /** Business only: what this person is at the business. */
  businessRole?: BusinessContactRole | null;
  /** Business only: a manager limited to one branch. */
  branchName?: string | null;
  /** Business only: its legal minimum wage zone (1 Greater Bengaluru, 2 other city / district HQ, 3 rest of Karnataka). */
  minimumWageZone?: MinimumWageZone | null;
  /** Where the sign-up stands, when the server says (proposal 4.1). */
  stage?: 'details' | 'verifying' | 'payment' | 'active' | 'paused' | 'closed';
}

export interface CustomerAccount {
  id: string;
  name: string | null;
  email: string | null;
  phoneVerified: boolean;
  /**
   * PIN sign-in (owner, 10 Dec 2026): the account has a 4-digit PIN. A PIN account's
   * number is not proven (phoneVerified false) but it may go on into the app.
   */
  pinSet?: boolean;
  /** Last 4 digits, for display ("number ending 4321"). */
  phoneLast4: string | null;
  /** The verified mobile, 10 digits — held in memory only, never shown in full, never stored on the phone. */
  phone?: string | null;
  language: Language | null;
  signInMethods: ('phone' | 'google' | 'apple')[];
  profiles: ProfileSummary[];
  /** The profile Home opened last time (server-side, PUT /me/last-profile). */
  lastProfileId?: string | null;
  /** The "Laboura may call me to help me finish" tick (C7). */
  contactMe?: boolean;
  status?: 'active' | 'deletion_requested';
  /** Shown on the privacy screen (grievance officer), from the server. */
  grievanceContact?: string | null;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken?: string | null;
}

export interface AuthResult extends SessionTokens {
  account: CustomerAccount;
  /** Records an agent already made with this mobile, linked just now. */
  linkedExisting?: { kind: ProfileKind; code: string | null }[];
}

/** GET /config (public). */
export interface AppConfig {
  googleSignIn: boolean;
  googleWebClientId: string | null;
  googleIosClientId: string | null;
  /** Not in the v1 contract yet: the Apple button stays hidden until the server says true. */
  appleSignIn: boolean;
  otpTestMode: boolean;
  /** "pin": number + 4-digit PIN, no codes (owner, 10 Dec 2026); "otp": codes. Missing = "otp". */
  signInMode?: 'otp' | 'pin';
  /** PIN sign-in: a WhatsApp code comes once before the PIN is made, and "Forgot PIN" works by a code (contract 3.1c). */
  pinNeedsCode?: boolean;
  /** Referral partners' "Send a lead" form is switched on (contract 7.3b). */
  referralLeads?: boolean;
  /** Businesses' "a worker left" report is switched on (contract 8.2). */
  workerLeftReports?: boolean;
  /**
   * 25 Dec 2026: looking through jobs and people, and "Interested", are switched on (src/api/interest.ts).
   * False or missing (an older server) = off: the app says it is coming soon.
   */
  jobsAndPeople?: boolean;
  /** Paid interviews are switched on (contract §26): free matching, the business pays first, then the job seeker. */
  appInterviews?: boolean;
  /**
   * 25 Dec 2026: paying by UPI in the app is switched on (the server's switch `app_upi_payment`). False or missing
   * (an older server) = off: the app makes no payment request and shows no UPI link or QR code.
   */
  appPayments?: boolean;
  /**
   * Codes may be asked for by SMS (`channel: 'sms'`). False while SMS is off on the
   * server (production: WhatsApp only); the server then refuses with SMS_NOT_AVAILABLE.
   * The app has no "Send by SMS" today, so nothing reads it yet.
   */
  smsCodes?: boolean;
  /**
   * 7 Dec 2026 (app redesign): how people reach Laboura (GET /config `support`). Either may be null
   * (not set on the server): the app then hides that way of contact.
   */
  support?: SupportContact | null;
  /** 27 Dec 2026: the Contact page has a chat (contract 28). False or missing = an older server: Help without a chat. */
  chat?: boolean;
  /** Where the map pictures come from ({z}/{x}/{y}) and the credit that must stand on the map. */
  map?: { tiles: string; credit: string; google?: boolean } | null;
  /** The business sign-up can look for the shop on Google. */
  shopSearch?: boolean;
  /**
   * 10 Dec 2026: the registered company and its Grievance Officer (GET /config `company`), for
   * Privacy, Help and receipts. Every field but legalName may be null (not set): the app hides it.
   */
  company?: CompanyDetails | null;
  // ---- The new app (contract §30). Every one is false or missing until the server's own switch is on.
  /** Mobile number and a WhatsApp code at every sign-in and for sensitive steps. Read before `signInMode`. */
  codeSignIn?: boolean;
  /** The fee and the ID check come before an application; the server keeps an application that waits. */
  payToApply?: boolean;
  /** People lists carry a blurred photo; the clear one comes after the business paid. */
  blurredPhotos?: boolean;
  /** Permissions are asked one by one, each at its own moment. */
  stagedPermissions?: boolean;
  /** The app's own data notice, job seeker terms and business agreement (2.0). */
  appTerms?: boolean;
  /** "Call through Laboura" on a fixed interview. */
  appCalls?: boolean;
  /** Complaints, money back and free times have their own routes. */
  appRequests?: boolean;
}

/** The registered company (public facts only). */
export interface CompanyDetails {
  legalName: string;
  cin: string | null;
  registeredOffice: string | null;
  gstin: string | null;
  grievanceOfficer: { name: string | null; phone: string | null; email: string | null };
}

/** One line of the Contact chat (contract 28). `name`: the first name of the person of our team. */
export interface ChatMessage {
  id: string;
  sender: 'customer' | 'assistant' | 'staff';
  text: string;
  at: string;
  /** The person reported this answer of the assistant. */
  reported: boolean;
  name: string | null;
}

/** GET /me/chat: my chat with Laboura, who answers now, and whether the assistant may be asked. */
export interface ChatPage {
  assistant: { on: boolean; agreed: boolean; company: string };
  team: { open: boolean; nextOpensAt: string | null };
  /** The team's answers not read yet. */
  unread: number;
  chat: { id: string; status: 'assistant' | 'waiting' | 'with_staff' | 'closed'; messages: ChatMessage[] } | null;
}

export interface ChatSend {
  text: string;
  profileId: string | null;
  language: string;
  /** The person said yes to the assistant (sent once). */
  assistantAgreed?: boolean;
  /** Straight to a person of the team. */
  toTeam?: boolean;
}

/** Laboura's own phone number and email for "Talk to Laboura" (null = not set, hide it). */
export interface SupportContact {
  phone: string | null;
  email: string | null;
}

/** Walk-in at the business, or a call on his phone (7 Dec 2026; null/absent = not said). */
export type InterviewType = 'in_person' | 'phone';

/** A fresh OTP the person typed, sent inside the request it protects. */
export interface OtpProof {
  requestId: string;
  code: string;
}

/**
 * PIN sign-in (owner, 10 Dec 2026): a step-up proof made from the PIN instead of a
 * code. `requestId` is this marker and `code` the 4-digit PIN; the API client sends
 * it to POST /auth/step-up/pin. A registration needs no proof in PIN mode.
 */
export const PIN_PROOF = 'pin';

/** The number lets the account into the app: proven by a code, or (PIN sign-in) a PIN is set. */
export function numberReady(account: Pick<CustomerAccount, 'phoneVerified' | 'pinSet'>): boolean {
  return account.phoneVerified || account.pinSet === true;
}

/** POST /auth/pin/start: what the sign-in screen shows next for this number. */
export type PinStartState = 'create_pin' | 'enter_pin' | 'locked' | 'needs_help';

export interface PinStart {
  state: PinStartState;
  lockedUntil: string | null;
  /** The number is proven with a WhatsApp code first (contract 3.1c). */
  codeNeeded?: boolean;
  /** "Forgot PIN" works by a code. */
  resetByCode?: boolean;
}

/** change_phone (6 Dec 2026): a code to the CURRENT number before a new one can be set. */
export type StepUpPurpose = 'register' | 'confirm_vacancy' | 'delete_account' | 'accept_terms' | 'change_phone' | 'permissions';

/** A profile that a number, just proven by a code, opens once its PIN is made (contract 3.1c). */
export interface FoundProfile {
  kind: ProfileKind;
  name: string;
  /** A trade in words, or a kind of business as the server's key. */
  work: string | null;
  area: string | null;
  photoUrl: string | null;
}

export interface OtpSent {
  requestId: string;
  /** ISO time when "Resend" unlocks (30 s). */
  resendAvailableAt?: string | null;
  resendsLeft?: number | null;
  /** Test setup only: "Test mode code: 123456". */
  testModeBanner?: string;
}

export interface PhoneVerified {
  account: CustomerAccount;
  /** The number already belonged to a record an agent made: "We found your registration JS-1234". */
  linkedExisting?: { kind: ProfileKind; code: string | null }[];
  /** The number belonged to another (empty-handed) account: new tokens to use from now on. */
  session?: SessionTokens | null;
}

// ---------------------------------------------------------------- form options

export interface Area {
  name: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

export interface Trade {
  id: string;
  name: string;
  /** Typical Bengaluru range, paise per month (the hint under salary boxes). */
  salaryMinPaise: number;
  salaryMaxPaise: number;
  /** Legal minimum wage for this trade, paise per month (Zone 1, Greater Bengaluru). */
  legalMinimumPaise: number;
  /** The same for each zone (rev 193): the business's zone picks one (legalMinimumOf). */
  legalMinimumPaiseByZone?: Partial<Record<'1' | '2' | '3', number>>;
  /** The group it is listed under ("Doctors"), and the other words people use for it. */
  category?: string | null;
  alsoCalled?: string[];
  /** The highest monthly pay businesses offered lately in this work, paise; null when too few say. */
  paidMaxPaise?: number | null;
  /** The top pay for someone new, and for someone with `experiencedFromYears` or more, paise a month. */
  fresherMaxPaise?: number | null;
  experiencedMaxPaise?: number | null;
  experiencedFromYears?: number | null;
}

/** The legal minimum for a trade in a business's minimum wage zone (Zone 1 when not known). */
export function legalMinimumOf(trade: Trade, zone?: MinimumWageZone | null): number {
  return (zone ? trade.legalMinimumPaiseByZone?.[String(zone) as '1' | '2' | '3'] : undefined) ?? trade.legalMinimumPaise;
}

/** A named area anywhere in the cities the server knows: a suburb, or one phase, stage or block of it. */
export interface Place {
  name: string;
  city: string;
  latitude: number;
  longitude: number;
}

export interface FormOptions {
  areas: Area[];
  trades: Trade[];
  /** rewardPaise: what a partner earns per referred person who joins (the CEO's setting). Missing on older servers. */
  referral?: { rewardPaise?: number; individualRoles?: string[] };
  languages?: { spokenSuggestions?: string[] };
  /** Most works a person may have, and what may be asked for besides the pay. */
  jobSeeker?: { maxTrades?: number; wantedExtras?: string[] };
  business?: { businessTypeGroups?: { key: string; label: string; types: { value: string; label: string }[] }[]; businessTypeOtherMax?: number; employeeCountBands?: string[] };
  /** What a vacancy can give besides the pay. */
  vacancy?: { extras?: string[] };
}

export interface Pin {
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
}

// ---------------------------------------------------------------- registration

export interface TradeYears {
  trade: string;
  /** Typed only when trade is "other". */
  otherName?: string | null;
  years: number;
}

export interface JobSeekerForm {
  fullName: string;
  dateOfBirth: string; // YYYY-MM-DD, 18+
  gender: 'male' | 'female' | 'other';
  messageLanguage: Language;
  /** The agent form's call windows (IST). */
  bestTimeToCall: '09-12' | '12-15' | '15-18' | '18-21' | '09-21';
  area: string;
  pincode: string;
  pin: Pin | null;
  travelKm: number;
  trades: TradeYears[]; // 1 to 3
  availableFrom: string; // YYYY-MM-DD
  /** Looking for work since (YYYY-MM-DD). */
  lookingSince: string;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: SalaryPeriod;
  shift: Shift;
  jobType: 'full_time' | 'part_time' | 'live_in';
  /** English names, as the agent form stores them: "Kannada", "Hindi"… */
  languagesSpoken: string[];
  heardFrom: HeardFrom;
  /** The partner's code, when a partner sent the person ("RF-…"). The server checks it. */
  referralCode?: string;
  /** What the person asks for besides the pay (values of form options `jobSeeker.wantedExtras`). */
  wantedExtras?: string[];
}

export type BusinessContactRole = 'owner' | 'manager' | 'hr' | 'supervisor';
export type EmployeeBand = '1-5' | '6-20' | '21-50' | '51-200' | '200+';
export type YearsBand = 'under_1' | '1_3' | '3_10' | '10_plus';
export type BusinessType =
  | 'restaurant_hotel' | 'bakery' | 'retail_shop' | 'supermarket' | 'apartment_society' | 'office' | 'factory'
  | 'warehouse' | 'hospital_clinic' | 'construction' | 'security_agency' | 'salon' | 'other';

export interface StaffNeeded {
  trade: string;
  count: number;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  shift: Shift;
  startDate: string;
  /** Experience needed, in years (0 = fresher OK). */
  experienceYears: number;
}

/** A shop found on Google: its name and area. */
export interface ShopHit {
  placeId: string;
  name: string;
  area: string;
}

/** The picked shop's address and place. */
export interface FoundShop {
  latitude: number;
  longitude: number;
  address: string;
  shopNumber: string;
  street: string;
  area: string;
  pincode: string;
  mapsLink: string;
}

export interface BusinessForm {
  /** The shop on Google Maps, when the owner picked it there. */
  mapsLink?: string;
  /** What was ticked under "Your permissions", by the server's names. */
  permissions?: string[];
  contactName: string;
  contactRole: BusinessContactRole;
  boardName: string;
  legalName: string;
  businessType: BusinessType;
  /** What kind of business it is, typed when businessType is "other". */
  businessTypeOther?: string;
  employeeBand: EmployeeBand;
  yearsBand: YearsBand | null;
  openingTime: string | null;
  closingTime: string | null;
  shopNumber: string;
  street: string;
  landmark: string;
  area: string;
  pincode: string;
  pin: Pin | null;
  documents: { gstin?: string; fssai?: string; shopEstablishment?: string; udyamOrTradeLicence?: string; pan?: string };
  noDocuments: boolean;
  staffNeeded: StaffNeeded[];
  billingEmail: string;
  heardFrom: HeardFrom;
  /** When the owner would like the verification visit (optional). */
  visitPreferredAt: string | null;
}

export interface ReferralForm {
  name: string;
  partnerType: 'individual' | 'business';
  individualKind?: 'auto_driver' | 'shop_staff' | 'shop_owner' | 'security_guard' | 'existing_worker' | 'other' | null;
  businessType?: BusinessType | null;
  businessName?: string | null;
  area: string;
  pincode: string;
  pin: Pin | null;
  messageLanguage: Language;
  /** Required by the referral service; the verified mobile when it is the same. */
  whatsappPhone: string | null;
}

export interface RegisterResult {
  profile: ProfileSummary;
  /** True when the number already had a record: the app continues it, no second record. */
  existing: boolean;
  /** A business with paid interviews on: how many of the jobs it typed are open now, and how many wait for its PIN. */
  jobs?: { opened: number; waiting: number };
}

// ---------------------------------------------------------------- secure browser sheet

/**
 * What the sheet opens. The server issues a fresh link for the signed-in
 * person (the same link pages an agent sends by SMS, under /p/...).
 */
export type SheetPurpose = 'registration' | 'referral_registration' | 'business_agreement' | 'document';

export interface SheetLink {
  url: string;
  expiresAt?: string | null;
}

// ---------------------------------------------------------------- homes

export interface JobSeekerHome {
  kind: 'job_seeker';
  /** Their own selfie: a private link that ends after a short time. Null or missing: none, or an older server. */
  photoUrl?: string | null;
  code: string | null;
  firstName: string;
  steps: { phone: StepState; profile: StepState; consent: StepState; selfie: StepState; idCheck: StepState; payment: StepState };
  /** e.g. "UPI failed twice", "name didn't match" — already in the person's language. */
  stuckReason: string | null;
  /** 4 Dec 2026: his Aadhaar is genuine, a Team Lead is checking the name (never shown here). */
  idPartlyVerified?: boolean;
  /** …and the Team Lead asked him for another ID meanwhile. */
  anotherIdRequested?: boolean;
  /** 5 Dec: he sent another ID (PAN, driving licence, voter ID); a Team Lead checks it. */
  idWaitingForTeamLead?: boolean;
  payment: { status: 'not_paid' | 'confirming' | 'paid'; amountPaise: number };
  guarantee: {
    /** waiting_id (rev 211): paid, the 30 days start only once his ID check passes. */
    status: 'not_started' | 'waiting_id' | 'running' | 'placed' | 'ended' | 'deactivated';
    day: number | null;
    totalDays: number;
    endsOn: string | null;
    hits: number;
    maxHits: number;
  };
  /** Exists ONLY once an interview is booked (no-bypass rule). */
  interview: null | {
    status: 'booked';
    /** 4 Dec 2026: for "Ask to change the time" (older servers send none: no button). */
    id?: string;
    /** Offered or booked, no result, still ahead: he may ask his agent for another time. */
    canAskTimeChange?: boolean;
    /** He already asked and the request is open. */
    timeChangeRequested?: boolean;
    startsAt: string;
    trade?: string | null;
    businessName: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
    replyDueAt: string | null;
    /** 7 Dec 2026: walk-in or phone interview (absent on older servers). */
    interviewType?: InterviewType | null;
  };
  /** 5 Dec: an interview offer waiting for his reply — the time only, never the business (no-bypass). */
  offer?: null | { startsAt: string; replyDueAt: string; interviewType?: InterviewType | null };
  /** 5 Dec: he said yes; the business details are on their way (time only, never the business). */
  interviewAccepted?: null | { startsAt: string; interviewType?: InterviewType | null };
  /** 7 Dec 2026: the last ID check's result (home `idCheck.lastResult`), for "We couldn't verify your ID". */
  idCheckResult?: 'none' | 'verified' | 'pending' | 'name_mismatch' | 'under_18' | 'photo_expired' | 'failed';
  /** 4 Dec 2026: he said yes after the interview time had passed; his agent calls with a new time. */
  interviewTimePassed?: boolean;
  refund: null | {
    status: 'due' | 'with_finance' | 'paid' | 'not_eligible';
    dueOn: string | null;
    amountPaise: number;
    upiRef: string | null;
  };
  // ---- The server's own words, as sent (2 Jan 2027: dropped before). Missing on an older server.
  /** lead, consented, pending_activation, paid_waiting_id, active, paused, placed, deactivated… */
  status?: string | null;
  /** consent, selfie, payment, id_check or complete. */
  currentStep?: string | null;
  nextAction?: string | null;
  /** Why the registration stopped ("under_18"). */
  stopped?: string | null;
  money?: SeekerMoney | null;
}

/** What was received and what is left of the fee, all worked out by the server. `first`: a first part was paid (not in this app). */
export interface SeekerMoney {
  state: 'unpaid' | 'first' | 'full' | 'other';
  feePaise: number;
  paidPaise: number;
  leftPaise: number;
  paidAt: string | null;
  /** The rest was asked for by our team: only then it is shown. */
  balanceRequest: { paymentId: string; amountPaise: number } | null;
}

export type VacancyStatus = 'draft' | 'awaiting_otp' | 'waiting_for_visit' | 'open' | 'filled' | 'closed' | 'being_checked';

export interface VacancySummary {
  /** The draft id for drafts (used to confirm); otherwise the code or a stable id. */
  id: string;
  code: string | null;
  trade: string;
  roleTitle?: string | null;
  openings: number | null;
  salaryMinPaise?: number | null;
  salaryMaxPaise?: number | null;
  salaryPeriod?: SalaryPeriod | null;
  status: VacancyStatus;
  belowLegalMinimum: boolean;
  /** Draft only: the legal minimum for this trade, when below it. */
  legalMinimumPaise?: number | null;
}

export interface BusinessHome {
  kind: 'business';
  code: string | null;
  name: string;
  tracker: {
    phoneVerified: boolean;
    agreement: 'not_signed' | 'signed';
    visit: 'not_booked' | 'requested' | 'booked' | 'done';
    visitAt: string | null;
    /** First name of the field agent coming, once booked. */
    visitAgentFirstName: string | null;
    approval: 'waiting' | 'approved' | 'paused';
  };
  vacancies: VacancySummary[];
  /** 26 Nov: interviews booked with a shortlisted candidate, then their result (newest results kept 3 days). */
  interviews: BusinessInterview[];
  /** workersPlaced: workers whose fee is paid (working now, or due to join) — "Report a worker left" shows above 0. */
  counts: { interviewsUpcoming: number; placements: number; workersPlaced: number };
  /** D6 (rev 176): suspended by the CEO — no new vacancies, candidates or interviews while it lasts. */
  suspension?: { until: string | null; permanent: boolean; reason: string | null } | null;
}

/**
 * 26 Nov (owner): the interview card on the business Home. The candidate is
 * shown by first name, age, trade, years, languages and photo — never a
 * surname or phone number before the fee (no-bypass rule).
 */
export interface BusinessInterview {
  id: string;
  vacancyCode: string | null;
  trade: string;
  startsAt: string;
  endsAt: string;
  /** An hour after the start (or the end of the slot if sooner): "Give the result" opens then. */
  resultOpensAt: string;
  state: 'waiting_for_candidate' | 'upcoming' | 'result_due' | 'result_sent';
  result: 'selected' | 'not_selected' | 'candidate_no_show' | null;
  resultReason: string | null;
  /** 4 Dec 2026: "Ask to change the time" (a request to the account agent; nothing changes until the agent does it). */
  canAskTimeChange?: boolean;
  /** The business already asked and the request is open. */
  timeChangeRequested?: boolean;
  candidate: { firstName: string; age: number | null; trade: string | null; yearsExperience: number | null; languages: string[]; photoUrl: string | null };
}

/** 4 Dec 2026: the answer to "Ask to change the time". */
export interface TimeChangeRequestResult {
  interviewId: string;
  requested: true;
  alreadyAsked: boolean;
}

/** "A worker left" (contract 8.2): a report that brings a call from the team, not the claim itself. */
/** no_guarantee (5 Dec): a ₹499 first hire without the guarantee — no free replacement. */
export type WorkerState = 'can_report' | 'reported' | 'claim_open' | 'not_again' | 'guarantee_over' | 'not_started' | 'no_guarantee';

export interface PlacedWorker {
  placementId: string;
  placementCode: string;
  workerFirstName: string | null;
  trade: string;
  joinedOn: string | null;
  joiningOn: string | null;
  /** Selected and paid, joining day passed, never came (D2): only "never joined" can be picked. */
  neverJoined: boolean;
  guaranteeLastDay: string | null;
  leftOnEarliest: string | null;
  leftOnLatest: string;
  state: WorkerState;
}

export interface WorkerLeftReport {
  id: string;
  placementCode: string | null;
  workerFirstName: string | null;
  workerLeftOn: string | null;
  reason: string;
  status: 'open' | 'claim_filed' | 'closed';
  claimDecision: 'accepted' | 'rejected' | null;
  reportedAt: string;
}

export interface WorkersAnswer {
  /** Switched on by the server (CUSTOMER_WORKER_LEFT_REPORTS). */
  open: boolean;
  reasons: { covered: string[]; notCovered: string[]; neverJoined: string[] };
  reportWithinDays: number;
  windowDays: number;
  workers: PlacedWorker[];
  reports: WorkerLeftReport[];
}

/** A lead a referral partner sent (contract 7.3b): first name, kind and stage only. */
export type LeadKind = 'job_seeker' | 'business';
export interface ReferralLead {
  id: string;
  firstName: string | null;
  /** Null when the referral partner did not say. */
  kind: LeadKind | null;
  stage: 'with_team' | 'registered' | 'closed';
  sentAt: string;
}
export interface ReferralLeadsAnswer {
  open: boolean;
  leads: ReferralLead[];
}

export interface ReferralPerson {
  id: string;
  firstName: string;
  stage: 'registered' | 'paid' | 'interview' | 'joined' | 'closed';
  referredOn: string | null;
}

export interface PayoutLine {
  id: string;
  firstName?: string | null;
  amountPaise: number;
  status: 'due' | 'approved' | 'paid';
  paidOn: string | null;
  upiRef: string | null;
}

/** Item 12 (3 Dec 2026): a document the person signed, with a signed link (7 days) to a printable copy. */
/** One of a job seeker's six permissions, as it stands now (GET /me/profiles/:id/permissions). */
export interface MyPermission {
  purpose: string;
  title: string;
  description: string;
  /** What taking it back means. */
  withdrawal: string;
  required: boolean;
  given: boolean;
  givenAt: string | null;
}

export interface SignedCopy {
  kind: 'job_seeker_terms' | 'referral_terms' | 'business_agreement' | string;
  title: string;
  signedAt: string | null;
  copyUrl: string | null;
}

export interface SignedDocument {
  id: string;
  kind: 'terms' | 'consent';
  signedAt: string;
}

export interface ReferralHome {
  kind: 'referral_partner';
  code: string | null;
  name: string;
  paused: boolean;
  pausedReason: string | null;
  steps: { terms: StepState; selfie: StepState; idCheck: StepState; upi: StepState };
  stuckReason: string | null;
  /** Personal link that registers people under this partner. */
  shareLink: string | null;
  /** Ready WhatsApp text from the server, in the person's language (else the app's own). */
  shareText?: string | null;
  referrals: ReferralPerson[];
  money: { rewardPaise: number; duePaise: number; approvedPaise: number; paidPaise: number; yearTotalPaise: number; payouts: PayoutLine[] };
  documents: SignedDocument[];
}

/** Which terms version this person accepted (rev 176); needsReconsent shows the blocking "We've updated our terms". */
export interface LegalHomeStatus {
  documentKey: 'job_seeker_terms' | 'business_agreement' | 'referral_terms';
  currentVersion: string;
  acceptedVersion: string | null;
  needsReconsent: boolean;
}

export type ProfileHome = (JobSeekerHome | BusinessHome | ReferralHome) & { legal?: LegalHomeStatus | null };

/** The current terms for a profile (GET /me/profiles/:id/legal): text from the server, never written in the app. */
export interface LegalDocumentView {
  version: string;
  title: string;
  /** "In short", as inline HTML lines (<strong> only). */
  summary: string[];
  bodyHtml: string;
  /** sha256 of the exact text shown, sent back on Accept (the server refuses a text that changed meanwhile). */
  hash?: string;
  consents: { purpose: string; required: boolean; title: string; description: string }[];
}

// ---------------------------------------------------------------- vacancies

/** One of the business's own shifts (17 Nov): GET/POST/PATCH/DELETE /me/profiles/:id/shifts. */
export interface BusinessShift {
  id: string;
  name: string;
  /** "HH:MM", IST. */
  startTime: string;
  endTime: string;
  /** "Morning 07:00–15:00". */
  label: string;
  category: 'day' | 'night';
}

export interface VacancyDraft {
  trade: string;
  roleTitle: string | null;
  openings: number;
  salaryMinPaise: number;
  salaryMaxPaise: number | null;
  salaryPeriod: SalaryPeriod;
  /** One of the business's own shifts (17 Nov). */
  businessShiftId: string;
  /** What the job gives besides the pay (form options `vacancy.extras`). */
  extras?: string[];
  /** The day off in words ("Sunday"). */
  weeklyOff?: string | null;
  /** "09:00-18:00", when it is not one of the shifts. */
  workingHours?: string | null;
  startDate: string;
  /** Experience needed, in years (0 = fresher OK). */
  experienceYears: number;
  description: string;
  /** Required (true) when the salary is below the legal minimum wage. */
  legalMinimumAcknowledged: boolean;
}

// ---------------------------------------------------------------- help, privacy

/** profile_change (6 Dec 2026): "Ask us to change" a detail the app cannot change any more. */
export type CallbackTopic = 'registration' | 'payment' | 'interview' | 'refund' | 'business' | 'referral' | 'profile_change' | 'other';

export interface CallbackRequest {
  profileId: string | null;
  topic: CallbackTopic;
  /** "now" = as soon as an agent is free (any time of day since 5 Dec 2026). */
  when: 'now' | 'later';
  /** IST "HH:MM", any time of day, for "later". */
  from?: string | null;
  to?: string | null;
  /** A short note for the agent (200 characters, no numbers): "Wants to change: Full name, Date of birth". */
  note?: string | null;
}

/** What the law makes Laboura keep after a deletion (GET /me/deletion). */
export type KeptItem = 'payments' | 'invoices' | 'refunds' | 'payouts';

export interface DeletionInfo {
  guaranteeRunning: boolean;
  kept: KeptItem[];
  openRequest: boolean;
  /** The open request can still be taken back (the team has not started on it). */
  canTakeBack?: boolean;
  /** Nothing is in the way: the account can be deleted at once (POST /me/deletion/now). */
  canDeleteNow?: boolean;
  blockers?: DeletionBlocker[];
  /** Money is owed to the person: it is paid first. */
  refundOwed?: boolean;
}

/** Codes of the server: refund_owed, refund_pending, refund_check_failed, money_pending, open_interview, live_placement, open_vacancy, open_claim, bypass_flag, staff_member, shared_business. */
export interface DeletionBlocker {
  code: string;
  profileKind: ProfileKind | null;
}

/** done: erased, and every session has ended (sign out). in_progress: our team finishes it. */
export interface DeletionNowResult {
  status: 'done' | 'in_progress';
}

export interface DeletionResult {
  status: 'requested';
}

/**
 * The business's ₹499 first hire (owner, 1–2 Dec 2026): 'starter' = ₹499, company policy; 'guarantee' = 15% with the guarantee.
 * 'full_at_selection' (owner, 20 Dec 2026) is set by the Laboura agent only (the app can never choose it): nothing is paid now,
 * so the app shows no ₹499 step or pay button for it.
 */
export type FirstHirePlan = 'starter' | 'guarantee' | 'full_at_selection';

/** A UPI request for the first hire or for adding the guarantee; upiUri/qrSvg only while it waits for the bank. */
export interface FirstHirePayment {
  code: string;
  status: string;
  amountPaise: number | null;
  upiUri?: string;
  qrSvg?: string;
}

/** GET /me/profiles/:id/first-hire — every number comes from the server (Settings, frozen at signing). */
export interface FirstHireStatus {
  businessCode: string;
  /** True once the business signed an agreement that asks for the ₹499 (1.3 or later). */
  required: boolean;
  agreementSigned: boolean;
  agreementVersion: string | null;
  plan: FirstHirePlan;
  /** False on 'full_at_selection': nothing is asked before candidates. Absent on an older server. */
  upfrontDue?: boolean;
  /** The first person is selected: the plan can no longer be switched (only "Add the guarantee"). */
  planLocked: boolean;
  firstHireFeePaise: number;
  laterHireFeePercent: number;
  gstPercent: number;
  paid: boolean;
  paidAt: string | null;
  paidOutside: boolean;
  payment: FirstHirePayment | null;
  refund: { days: number; turnDowns: number; after: string | null };
  guarantee: { windowDays: number; freeReplacements: number; searchDays: number };
  firstPlacement: {
    code: string;
    status: string;
    plan: FirstHirePlan | null;
    upgradedAt: string | null;
    canUpgrade: boolean;
    cannotUpgradeReason: string | null;
    upgradeDuePaise: number | null;
    upgradePayment: FirstHirePayment | null;
  } | null;
}

/** GET /me/profiles/:id/reuse-details — my own details on another profile, to start a new one (2 Dec 2026). */
export interface ReusableDetails {
  kind: ProfileKind;
  name: string | null;
  area: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  businessName: string | null;
}

// ---------------------------------------------------------------- my details (6 Dec 2026)

/**
 * Why a detail cannot be changed in the app (the server decides; the app only shows it):
 * id_verified / id_checking — checked from (or being checked against) his ID;
 * paid — a job seeker's job preferences after the ₹499 (they decide a suitable offer);
 * agreement_signed — a business's checked details after the agreement;
 * owner_only — a business manager / branch profile: only the owner changes them.
 */
export type DetailsLockReason = 'id_verified' | 'id_checking' | 'paid' | 'agreement_signed' | 'owner_only';

/** One detail's value. Field names are the registration body's (docs/customer-app-api.md). */
export type DetailsValue = string | number | boolean | string[] | TradeYears[] | null;

/** GET /me/profiles/:id/details. `values` keys = the wire names (name, dateOfBirth, locality…); only keys the server sends are shown. */
export interface ProfileDetails {
  profileId: string;
  kind: ProfileKind;
  code: string | null;
  /** False for a business manager / branch profile (everything is locked owner_only). */
  canEdit: boolean;
  values: Record<string, DetailsValue>;
  locked: Partial<Record<string, DetailsLockReason>>;
  /**
   * 7 Dec 2026: a change saved but waiting for the Laboura team (a new name that does not match his
   * Aadhaar): the old value stays in `values` until it is checked. Absent on older servers.
   */
  pending?: Partial<Record<string, { requestedAt: string | null }>>;
}

/** "I don't have my old number" (6 Dec 2026): the new number is proven by a code; an agent calls it and changes the number. */
export interface PhoneChangeRequest {
  requested: boolean;
  /** A request was already open for this account (the same "an agent will call" answer). */
  alreadyOpen: boolean;
}

// ---------------------------------------------------------------- app v3 (6 Dec 2026)

/**
 * One step of a job seeker's journey (GET /me/profiles/:id/journey). The
 * business is named ONLY from interview_booked on (no-bypass): a profile
 * share, an offer, a declined offer and an offer left without a reply carry
 * the trade and area only.
 */
export type JourneyKind =
  | 'shared'
  | 'offer'
  | 'offer_declined'
  | 'offer_no_reply'
  | 'interview_booked'
  | 'interview_done'
  | 'interview_missed'
  | 'interview_cancelled'
  | 'interview_rescheduled'
  | 'joined';

export interface JourneyEntry {
  id: string;
  kind: JourneyKind;
  /** When it happened (ISO). */
  at: string;
  trade: string | null;
  area: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: SalaryPeriod | null;
  startsAt: string | null;
  replyDueAt: string | null;
  businessName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  result: 'selected' | 'not_selected' | null;
  resultReason: string | null;
  selectedSalaryPaise: number | null;
  joiningDate: string | null;
  /** This step counted as a hit (declined, no reply, missed). */
  hit: boolean;
  interviewId: string | null;
  /** An offer still open for his Yes / No. */
  canReply: boolean;
  canAskTimeChange: boolean;
  timeChangeRequested: boolean;
  cancelReason: string | null;
  /** interview_rescheduled: the new time offered. */
  newStartsAt: string | null;
  /** 7 Dec 2026: walk-in or phone interview (null when the server does not say). */
  interviewType?: InterviewType | null;
}

export type HitReason = 'no_pickup' | 'offer_declined' | 'offer_no_reply' | 'interview_no_show';

export interface JourneyHit {
  id: string;
  reason: HitReason;
  at: string;
  interviewId: string | null;
  /** Reversed by a Team Lead (it no longer counts). */
  reversed: boolean;
}

export interface Journey {
  guarantee: { day: number; of: number; startsAt: string; endsAt: string } | null;
  counts: { shared: number; offers: number; interviews: number; hits: number; hitsMax: number };
  /** Newest first. */
  entries: JourneyEntry[];
  hits: JourneyHit[];
}

/** His answer to an offer in the app (POST …/interviews/:id/reply); "no" needs confirmHit after the warning. */
export interface OfferReply {
  answer: 'yes' | 'no';
  reason?: string | null;
  confirmHit?: boolean;
}

export type PaymentKind = 'job_seeker_fee' | 'first_hire' | 'position_fee' | 'placement_fee' | 'guarantee_upgrade' | 'replacement_upgrade' | 'refund';

/** GET /me/profiles/:id/payments: what is due, what was paid (receipts, invoices), refunds and where money is sent. */
export interface PaymentsView {
  due: { id: string; kind: PaymentKind | string; amountPaise: number; label: string; payPageToken: string | null }[];
  paid: { id: string; kind: PaymentKind | string; amountPaise: number; paidAt: string; method: string | null; referenceLast4: string | null; receiptUrl: string | null; invoiceUrl: string | null; /** The payment's Laboura code (PAY-…), when the server sends it. */ code?: string | null }[];
  refunds: { id: string; amountPaise: number; status: string; dueBy: string | null; paidAt: string | null; referenceLast4: string | null }[];
  /** Where refunds and payouts go (masked), or none saved yet. */
  payoutDetails: { type: 'upi' | 'bank'; masked: string; /** After the 48-hour wait the new details are used from here. */ activeFrom?: string | null } | null;
}

/** A call-back request I made (GET /me/callback-requests), for Help → My requests. */
export interface CallbackRequestItem {
  id: string;
  topic: CallbackTopic;
  status: 'open' | 'assigned' | 'done' | 'cancelled';
  preferredFrom: string | null;
  preferredTo: string | null;
  createdAt: string;
  doneAt: string | null;
}
