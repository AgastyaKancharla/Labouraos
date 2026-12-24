import type { ApiClient } from '../client';
import type { Area, Trade } from './registration';
import type { CapturedPhoto } from '@/device/camera';
import { appendFile } from '@/device/offline-queue/formFile';
import { withProofBody } from '@/lib/otp-send';

/**
 * Laboura Field selling: src/modules/field-selling (reads under
 * /screens/field-selling, writes under /field-selling), plus the existing
 * vacancy, OTP, job seeker registration, call and placement endpoints the
 * call agent console uses.
 */
export interface SellingSettings {
  feePercent: number;
  gstPercent: number;
  walkInStart: string;
  walkInEnd: string;
  /** Phone interview hours (09:00–21:00), their own rule since 5 Dec 2026. Older servers leave them out. */
  phoneInterviewStart?: string;
  phoneInterviewEnd?: string;
  /** Older name for the phone interview hours (staff calls have no time window since 5 Dec 2026). */
  callingHoursStart?: string;
  callingHoursEnd?: string;
  placementPaymentDueHours: number;
  maxFreeReplacements: number;
  replacementWindowDays: number;
  /** 3 Dec 2026: the ₹499 first hire (Settings). */
  firstHireFeePaise?: number | null;
  firstHireRefundDays?: number;
  /** 4 Dec: hours the job seeker has to reply to an offer (PricingPolicy.offerReplyHours). */
  offerReplyHours?: number;
  threeWayCalls: boolean;
  notSelectedReasons: string[];
}

export interface BusinessHit {
  id: string;
  code: string;
  name: string;
  locality: string | null;
  verificationStatus: string | null;
  agreementSigned: boolean;
  signedToday: boolean;
  canShowCandidates: boolean;
  paused: boolean;
  isMine: boolean;
  openVacancies: number;
  waitingForOtp: number;
  vacancies: { id: string; trade: string; headcount: number; status: string }[];
}

export interface VacancyRow {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  shift: string | null;
  startDate: string | null;
  status: string;
  confirmedAt: string | null;
  confirmedByName: string | null;
  contactName: string | null;
  contactRole: string | null;
  contactPhoneLast4: string;
  contactPhone?: string | null;
}

export interface BusinessDetail {
  id: string;
  code: string;
  name: string;
  locality: string | null;
  verificationStatus: string | null;
  agreementSigned: boolean;
  signedToday: boolean;
  canShowCandidates: boolean;
  paused: boolean;
  /** D6 (rev 176): suspended by the CEO. */
  suspended?: boolean;
  suspendedUntil?: string | null;
  isMine: boolean;
  latitude: number | null;
  longitude: number | null;
  contactName: string | null;
  contactRole: string | null;
  contactPhoneLast4: string;
  contactPhone?: string | null;
  contactLanguage: string | null;
  vacancies: VacancyRow[];
}

export interface MatchCard {
  jobSeekerId: string;
  code: string | null;
  card: {
    firstName: string;
    photoUrl: string | null;
    age: number;
    trade: string;
    yearsExperience: number;
    languages: string[];
    distanceKm: number;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
  matchReasons: string[];
  priority: boolean;
  liked: boolean;
  area: { locality: string | null; latitude: number | null; longitude: number | null };
}

export interface MatchesPage {
  vacancyId: string;
  business: { id: string; name: string; latitude: number | null; longitude: number | null };
  page: number;
  pageSize: number;
  total: number;
  likedCount: number;
  /** 30 Nov: every opening of the vacancy is taken. */
  vacancyFull?: boolean;
  matches: MatchCard[];
}

export interface NoMore {
  vacancyId: string;
  trade: string;
  businessName: string;
  headcount: number;
  totalShown: number;
  vacancyMaxPaise: number;
  withinDistance: number;
  leftOutSalaryAbove: number;
  leftOutShift: number;
  /** 29 Nov: available only after the vacancy's start date. */
  leftOutAvailableLater?: number;
  /** 29 Nov: other rules (language, licence, age, gender, a live offer, turned down by this business). */
  leftOutOther?: number;
  /** The vacancy's start date (YYYY-MM-DD). */
  startDate?: string | null;
  raiseToPaise: number | null;
}

export interface CandidateCard {
  jobSeekerId: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  yearsExperience: number | null;
  distanceKm: number | null;
  locality: string | null;
  expectedSalary: { minPaise: number; maxPaise: number };
  languages: string[];
  shift: string | null;
  availableFrom: string | null;
  availableNow: boolean;
  lastRole: string | null;
  lastEmployer: string | null;
  idVerified: boolean;
  guaranteeDay: number | null;
  guaranteeDays: number;
  suitable: boolean;
  liked: boolean;
  vacancy: {
    id: string;
    trade: string;
    locality: string | null;
    shift: string | null;
    salaryMinPaise: number | null;
    salaryMaxPaise: number | null;
    businessName: string;
    businessId: string;
  };
}

export interface PlacementSummary {
  id: string;
  code: string;
  status: string;
  agreedSalaryPaise: number;
  feePaise: number;
  gstPaise: number;
  feePercent: number | null;
  gstPercent: number | null;
  paymentDueAt: string | null;
  paidAt: string | null;
  joiningDate: string | null;
  paymentStatus: string | null;
}

export interface InterviewView {
  id: string;
  code: string;
  status: string;
  interviewType: string | null;
  result: string | null;
  resultReason: string | null;
  resultRecordedAt: string | null;
  resultDueAt: string;
  slotStartsAt: string;
  slotEndsAt: string;
  offerSentAt: string;
  replyDueAt: string;
  candidateRespondedAt: string | null;
  offerMessagesSent: number;
  businessDetailsSentAt: string | null;
  agentWillAttend: boolean;
  agentAttendanceRequired: boolean;
  firstWithBusiness: boolean;
  handedToOwnerAt: string | null;
  candidateArrivedAt: string | null;
  arrivalDistanceM: number | null;
  candidateCheckAnswer: string | null;
  resultRequestSentAt: string | null;
  selectedSalaryPaise: number | null;
  selectedJoiningDate: string | null;
  call: { id: string; answered: boolean; providerStatus: string; startedAt: string | null; answeredAt: string | null } | null;
  candidate: { id: string; code: string; firstName: string };
  business: {
    id: string;
    name: string;
    locality: string | null;
    latitude: number | null;
    longitude: number | null;
    contactName: string | null;
    contactRole: string | null;
    contactPhoneLast4: string;
    contactPhone?: string | null;
  };
  vacancy: {
    id: string;
    trade: string;
    roleTitle: string | null;
    locality: string | null;
    shift: string | null;
    salaryMinPaise: number | null;
    salaryMaxPaise: number | null;
    salaryPeriod: string | null;
  };
  placement: PlacementSummary | null;
  /** 4 Dec 2026: "Change time" / "Cancel interview" (the server checks again on the write). */
  canChange?: boolean;
  rescheduleCount?: number;
  rescheduledTo?: { id: string; slotStartsAt: string } | null;
  cancelReason?: string | null;
  /** He said yes after the interview time had passed: give him a new time. */
  needsNewTime?: boolean;
}

/** 4 Dec 2026: GET /interviews/:id/change-options. */
export interface InterviewChangeOptions {
  interviewId: string;
  code: string;
  canChange: boolean;
  blockedReason: string | null;
  rescheduleCount: number;
  agentLimit: number;
  needsSenior: boolean;
  types: string[];
  askedBy: string[];
  cancelReasons: string[];
  walkInStart: string;
  walkInEnd: string;
  /** Phone interview hours (09:00–21:00; staff calls have no time window since 5 Dec 2026). */
  callingHoursStart: string;
  callingHoursEnd: string;
  currentType: string | null;
  slotStartsAt: string;
  slotEndsAt: string;
  needsNewTime: boolean;
}

export interface RescheduleBody {
  date: string;
  time?: string;
  type: string;
  askedBy: string;
  reason: string;
}

export interface RescheduleResult {
  interview: { id: string; code: string; status: string; slotStartsAt: string; slotEndsAt: string; interviewType: string | null; replyDueAt: string; rescheduleCount: number };
  rescheduledFrom: { id: string; code: string; status: string };
  messageSent: boolean;
  callOwner?: boolean;
  hit: false;
}

export interface CancelResult {
  id: string;
  code: string;
  status: string;
  cancelReason: string | null;
  hit: boolean;
  callJobSeeker?: boolean;
  callOwner?: boolean;
}

export interface CallRow {
  id: string;
  subjectType: string;
  answered: boolean;
  durationSec: number | null;
  agentOutcome: string | null;
  createdAt: string;
}

export interface PlacementView {
  id: string;
  code: string;
  status: string;
  candidate: { id: string; code: string; firstName: string };
  business: { id: string; name: string; contactName: string | null };
  trade: string;
  totalPaise: number;
  paidAt: string | null;
  paymentStatus: string | null;
  paymentConfirmedAt: string | null;
  joiningDate: string | null;
  joinedDate: string | null;
  joiningNoShowReportedAt: string | null;
  invoiceCode: string | null;
  /** 4 Dec 2026: a ₹499 first hire — no guarantee, no replacement. */
  noGuarantee?: boolean;
  /** 4 Dec 2026: the fee was covered by the ₹499 paid earlier (no bank payment now, no invoice of its own). */
  coveredByFirstHire?: boolean;
  workerCall: CallRow | null;
  ownerCall: CallRow | null;
  comingUp: { dayCheckIn7: string | null; dayCheckIn30: string | null; completesAt: string | null };
  nextVacancies: { id: string; trade: string; headcount: number }[];
}

/** GET /placements/:id/worker-left — what "Report worker left" needs (field agents: their account businesses only). */
export interface WorkerLeftForm {
  placement: { id: string; code: string; status: string; workerName: string | null; businessId: string; businessName: string | null; joinedDate: string | null };
  guarantee: { windowDays: number; endsAt: string | null; reportWithinDays: number; decisionHours: number };
  /** Indian days ("YYYY-MM-DD"): the worker's own joining day, and today or the guarantee's last day. */
  leftOnEarliest: string | null;
  leftOnLatest: string;
  canReport: boolean;
  blocked: 'not_active' | 'not_joined' | 'open_claim' | 'not_again' | 'no_guarantee' | null;
  openClaim: { code: string; reportedAt: string; decisionDueAt: string } | null;
  /** After a rejection: may it be reported again, by whom, until when (owner decision 14 Nov). */
  reportAgain: { allowed: boolean; who: 'anyone' | 'manager_ceo' | 'nobody'; message: string; until: string | null } | null;
  previousClaims: { code: string; reportedAt: string; decision: string; decisionReason: string | null; rejectionCode: string | null }[];
  ownerCalls: { id: string; code: string; at: string; durationSec: number | null; by: string | null }[];
  reasons: { covered: string[]; notCovered: string[] };
}

export interface BookingContext {
  vacancyId: string;
  trade: string;
  businessName: string;
  candidateFirstName: string;
  attendanceRequired: boolean;
  walkInStart: string;
  walkInEnd: string;
  /** 4 Dec: first and last start time of an in-person interview (inside the walk-in hours); null when Settings are unusable. */
  inPersonTimes?: { from: string; to: string } | null;
  threeWayCalls: boolean;
  /** 25 Nov (rev 212): the workplace is the owner's home; the first interview there is by phone or at the Laboura office. */
  workplaceIsHome?: boolean;
  firstInterviewHere?: boolean;
}

export interface CallStatus {
  id: string;
  answered: boolean;
  providerStatus: string;
  startedAt?: string | null;
  answeredAt?: string | null;
  endedAt?: string | null;
  durationSec?: number | null;
  /** 29 Nov: true only on the test server — shows the "Pretend they answered" buttons. */
  testMode?: boolean;
}

export interface MissedCall {
  final: boolean;
  /** Channels the "we tried to call you" message went on (whatsapp, sms). */
  messages: string[];
  retry: { dueAt: string; byName: string | null; byRole: string | null; byMe: boolean } | null;
}

/** What `POST /number-proof/check` answers for one proof (no number, no ids). */
export interface ProofCheckAnswer {
  proved: boolean;
  method: 'whatsapp_inbound' | 'recorded_call' | null;
  label: string | null;
  provedAt: string | null;
  reason: 'none' | 'too_old' | null;
}

export interface OtpSent {
  otpRequestId: string;
  sentToLast4: string;
  /** The whole number (owner, 17 Dec 2026). */
  sentToPhone?: string | null;
  contactName: string | null;
  contactRole?: string | null;
  resendAvailableAt?: string;
  resendsLeft?: number;
}

export interface DecisionBody {
  decision: 'selected' | 'not_selected';
  salaryPaise?: number;
  joiningDate?: string;
  reason?: string;
  /** 21 Dec 2026: selected below the legal minimum wage is refused without this (the owner was told). */
  ownerToldMinimumWage?: boolean;
}

export interface BookBody {
  date: string;
  time: string;
  type: 'at_shop' | 'walk_in' | 'phone' | 'laboura_office';
  agentWillAttend?: boolean;
}

export interface BookResult {
  interviewId: string;
  type: string;
  slotStartsAt: string;
  slotEndsAt: string;
  agentWillAttend: boolean;
}

/** Owner, 20 Dec 2026: GET /matches/today?mine=true — the field agent's own businesses' ready jobs and who fits. */
export interface TodayMatchPerson {
  id: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  yearsExperience: number | null;
  area: string | null;
  readiness: { key: string; label: string; next: string };
  fit: { why: string[]; missing: string[]; salaryNearMiss: boolean; distanceKm: number | null; ask?: string[] };
  paid: boolean;
  bookable: boolean;
}
export interface TodayMatchJob {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  business: { id: string; code: string; name: string };
  area: string | null;
  openings: number;
  people: TodayMatchPerson[];
  total: number;
  bookableCount: number;
  notPaidCount: number;
  moreCount: number;
}
export interface TodayMatches {
  updatedAt: string;
  summary: { jobs: number; people: number; paid: number; notPaid: number; bookable: number; jobsWithNobody: number };
  total: number;
  rows: TodayMatchJob[];
}

const enc = encodeURIComponent;

export const sellingApi = (api: ApiClient) => ({
  settings: () => api.get<SellingSettings>('/screens/field-selling/settings'),
  businesses: (q?: string) => api.get<{ query: string; results: BusinessHit[] }>('/screens/field-selling/businesses', { query: { q } }),
  business: (id: string) => api.get<BusinessDetail>(`/screens/field-selling/businesses/${enc(id)}`),
  todayMatches: () => api.get<TodayMatches>('/matches/today', { query: { mine: 'true', perJob: 3 } }),
  matches: (vacancyId: string, page: number) => api.get<MatchesPage>(`/screens/field-selling/vacancies/${enc(vacancyId)}/matches`, { query: { page } }),
  noMore: (vacancyId: string) => api.get<NoMore>(`/screens/field-selling/vacancies/${enc(vacancyId)}/no-more`),
  booking: (vacancyId: string, jobSeekerId: string) =>
    api.get<BookingContext>(`/screens/field-selling/vacancies/${enc(vacancyId)}/booking`, { query: { jobSeekerId } }),
  candidate: (jobSeekerId: string, vacancyId: string) =>
    api.get<CandidateCard>(`/screens/field-selling/candidates/${enc(jobSeekerId)}`, { query: { vacancyId } }),
  interview: (id: string) => api.get<InterviewView>(`/screens/field-selling/interviews/${enc(id)}`),
  placement: (id: string) => api.get<PlacementView>(`/screens/field-selling/placements/${enc(id)}`),
  recentVacancies: () => api.get<{ results: BusinessHit[] }>('/screens/field-selling/recent-vacancies'),
  showInPerson: (vacancyId: string, jobSeekerIds: string[]) =>
    api.post<{ count: number }>(`/vacancies/${enc(vacancyId)}/introductions/in-person`, { jobSeekerIds }),
  callCandidate: (vacancyId: string, jobSeekerId: string) => api.post<{ callRecordId: string }>('/field-selling/calls', { vacancyId, jobSeekerId }),
  call: (id: string) => api.get<CallStatus>(`/calls/${enc(id)}`),
  /** 8 Dec: Call opens the phone's dial pad; the agent then says whether he called and how it went (a note, never a hit). */
  startDialpadCall: (vacancyId: string, jobSeekerId: string) =>
    api.post<{ dialpadCallId: string; phone: string; firstName: string }>('/field-selling/dialpad-calls', { vacancyId, jobSeekerId }),
  dialpadResult: (id: string, body: { madeCall: boolean; outcome?: string; note?: string }) =>
    api.post<{ dialpadCallId: string; madeCall: boolean; outcome: string | null }>(`/field-selling/dialpad-calls/${enc(id)}/result`, body),
  /** 1 Dec: after an unanswered call about a liked job — the messages sent and who calls him next. */
  missedCall: (id: string) => api.get<MissedCall>(`/field-selling/calls/${enc(id)}/missed`),
  /** Test server only: pretend what the phone system would report for this call. */
  callTestMode: (id: string, outcome: 'answered' | 'no_answer' | 'ended') =>
    api.post<{ id: string; unchanged?: boolean }>(`/calls/${enc(id)}/test-mode`, { outcome }),
  answer: (callRecordId: string, answer: 'yes' | 'no', reason?: string) =>
    api.post<{ interviewId: string; status: string; hit: boolean }>(`/field-selling/calls/${enc(callRecordId)}/answer`, { answer, reason }),
  handOver: (interviewId: string) => api.post(`/field-selling/interviews/${enc(interviewId)}/hand-over`),
  ownerOtp: (interviewId: string, body: DecisionBody & { otpRequestId?: string; channel?: 'sms' }) =>
    api.post<OtpSent>(`/field-selling/interviews/${enc(interviewId)}/owner-otp`, body),
  decision: (interviewId: string, body: DecisionBody & { otpRequestId: string; code: string }) =>
    api.post<{ interviewId: string; decision: string; placement: { id: string } | null }>(`/field-selling/interviews/${enc(interviewId)}/decision`, body),
  meet: (interviewId: string, body: BookBody) => api.post<BookResult>(`/field-selling/interviews/${enc(interviewId)}/meet`, body),
  book: (body: BookBody & { vacancyId: string; jobSeekerId: string }) => api.post<BookResult>('/field-selling/interviews', body),
  /** 4 Dec 2026: a fresh result link to the owner (slot over, no result yet; once in 30 minutes). */
  resendResultLink: (interviewId: string) =>
    api.post<{ interviewId: string; sent: boolean; nextAllowedAt: string; linkExpiresAt: string }>(`/interviews/${enc(interviewId)}/resend-result-link`),
  /** 4 Dec 2026: "Change time" / "Cancel interview" — live only (they send messages and are checked by the server). */
  changeOptions: (interviewId: string) => api.get<InterviewChangeOptions>(`/interviews/${enc(interviewId)}/change-options`),
  reschedule: (interviewId: string, body: RescheduleBody) => api.post<RescheduleResult>(`/interviews/${enc(interviewId)}/reschedule`, body),
  cancelInterview: (interviewId: string, body: { reason: string; note?: string }) =>
    api.post<CancelResult>(`/interviews/${enc(interviewId)}/cancel`, body),
  arrival: (interviewId: string, body: { arrived: boolean; latitude: number; longitude: number; accuracyM?: number }) =>
    api.post<{ interviewId: string; candidateArrivedAt?: string | null; noShow?: boolean; distanceMeters?: number | null; distanceM?: number | null }>(`/field-selling/interviews/${enc(interviewId)}/arrival`, body),
  placeCall: (body: { subjectType: 'business' | 'job_seeker'; subjectId: string; purpose: string; relatedType?: string; relatedId?: string }) =>
    api.post<{ callRecordId: string }>('/calls', body),
  recordJoined: (placementId: string) => api.post(`/placements/${enc(placementId)}/joined`, {}),
  workerLeft: (placementId: string) => api.get<WorkerLeftForm>(`/placements/${enc(placementId)}/worker-left`),
  /** Live only (never queued): the claim's report time must be when it was made, on the owner call. */
  reportClaim: (placementId: string, body: { workerLeftOn: string; reason: string; callRecordId: string }) =>
    api.post<{ code: string; decision: string | null; decisionReason: string | null }>(`/placements/${enc(placementId)}/claims`, body),
  // Vacancies (existing endpoints)
  sendVacancyCode: (vacancyId: string, otpRequestId?: string, channel?: 'sms') =>
    api.post<OtpSent>(`/vacancies/${enc(vacancyId)}/confirmation/send-code`, { otpRequestId, ...(channel ? { channel } : {}) }),
  /** 1 Dec: `acceptBelowMinimum` — the owner's own tick (on this phone) for a salary below the legal minimum. */
  confirmVacancy: (vacancyId: string, otpRequestId: string, code: string, acceptBelowMinimum?: boolean) =>
    api.post(`/vacancies/${enc(vacancyId)}/confirm`, { otpRequestId, code, method: 'code_on_visit', ...(acceptBelowMinimum ? { acceptBelowMinimum: true } : {}) }),
  /** NO_CODE_PROOF: the owner said yes on the agent's own recorded call (FA18); the server checks that call and keeps the note. */
  confirmVacancyOnCall: (vacancyId: string, note: string, acceptBelowMinimum?: boolean) =>
    api.post(`/vacancies/${enc(vacancyId)}/confirm`, { method: 'recorded_call', note, ...(acceptBelowMinimum ? { acceptBelowMinimum: true } : {}) }),
  /**
   * NO_CODE_PROOF: has this number sent "Hi" to Laboura's WhatsApp? (POST /number-proof/check; never sends anything.)
   * A shop visit cannot place a recorded call to a person who is not yet on file, so only the Hi is asked here.
   */
  checkNumberProof: (phone: string, purpose: string) =>
    api.post<{ whatsapp: ProofCheckAnswer; call: ProofCheckAnswer }>('/number-proof/check', { phone, purpose }),
  vacancyLink: (vacancyId: string, channel?: 'whatsapp' | 'sms') =>
    api.post<{ expiresAt: string; sentToLast4: string; sentToPhone?: string | null; sentBy?: 'whatsapp' | 'sms' | null }>(`/vacancies/${enc(vacancyId)}/confirmation-link`, channel ? { channel } : undefined),
  /** With a business, each trade's legal minimum is the one for that business's zone (rev 193); else Zone 1's. */
  trades: (businessId?: string) => api.get<Trade[]>('/trades', businessId ? { query: { businessId } } : undefined),
  vacancy: (id: string) =>
    api.get<{ id: string; code: string; businessId: string; status: string; confirmedAt: string | null; confirmedByName: string | null }>(`/vacancies/${enc(id)}`),
  createVacancy: (body: Record<string, unknown>) => api.post<CreatedVacancy>('/vacancies', body),
  /** 29 Nov: edit a vacancy; an open one goes back to waiting for the owner's code. */
  updateVacancy: (id: string, body: Record<string, unknown>) => api.patch<SavedVacancy>(`/vacancies/${enc(id)}`, body),
  /** 26 Nov: several vacancies of one business saved together; ONE code goes to the owner for all of them. */
  createVacancies: (businessId: string, vacancies: Record<string, unknown>[]) =>
    api.post<CreatedVacancies>('/vacancies/batch', { businessId, vacancies }),
  sendVacanciesCode: (businessId: string, vacancyIds: string[], otpRequestId?: string, channel?: 'sms') =>
    api.post<OtpSent>('/vacancies/batch/send-code', { businessId, vacancyIds, otpRequestId, ...(channel ? { channel } : {}) }),
  confirmVacancies: (businessId: string, vacancyIds: string[], otpRequestId: string, code: string, acceptBelowMinimum?: boolean) =>
    api.post<{ confirmed: number; vacancies: { id: string; code: string; confirmed: boolean; status: string; error?: string }[] }>(
      '/vacancies/batch/confirm', { businessId, vacancyIds, otpRequestId, code, method: 'code_on_visit', ...(acceptBelowMinimum ? { acceptBelowMinimum: true } : {}) }),
  // Job seeker registration — the same endpoints as the call agent's form (CA08).
  formOptions: () => api.get<{ city: string; areas: Area[]; areaAutoFillMaxMeters?: number }>('/screens/call-registration/options'),
  sendOtp: (phone: string, previousRequestId?: string, channel?: 'sms') =>
    api.post<SeekerOtpSendResult>('/otp/send', { phone, purpose: 'job_seeker', requestId: previousRequestId, ...(channel ? { channel } : {}) }),
  verifyOtp: (requestId: string, code: string) => api.post('/otp/verify', { requestId, code }),
  createJobSeeker: (body: Record<string, unknown>) => api.post<{ id: string; code: string }>('/job-seekers', withProofBody(body)),
  updateProfile: (id: string, body: Record<string, unknown>) => api.patch(`/job-seekers/${enc(id)}/profile`, body),
  seekerStatus: (id: string) => api.get<JobSeekerStatus>(`/screens/call-registration/job-seekers/${enc(id)}`),
  /** Rev 211: WhatsApp first (SMS as backup), or `channel: 'sms'` ("Send by SMS"). */
  sendRegistrationLink: (jobSeekerId: string, channel?: 'whatsapp' | 'sms') =>
    api.post<{ expiresAt: string; sentBy?: 'whatsapp' | 'sms' | null }>('/consent/links', { jobSeekerId, ...(channel ? { channel } : {}) }),
  paymentOnlyLink: (jobSeekerId: string, phone: string, relation?: string, channel?: 'whatsapp' | 'sms') =>
    api.post<{ expiresAt: string; sentBy?: 'whatsapp' | 'sms' | null }>(`/job-seekers/${enc(jobSeekerId)}/payment-only-link`, { phone, relation, ...(channel ? { channel } : {}) }),
  /** "Scan Aadhaar QR": only the QR's text, read live with this phone's camera (guide, 14 Nov). Needs signal. */
  aadhaarQr: (jobSeekerId: string, qrText: string) =>
    api.post<AadhaarQrOutcome>(`/field-work/job-seekers/${enc(jobSeekerId)}/aadhaar-qr`, { qrText, captureSource: 'live_camera' }),
  /**
   * "Photo of another ID" (rev 154): a live camera photo of his PAN, driving
   * licence or voter ID card and the number, for the Team Lead to check by
   * eye. Pending until then. Only for job seekers this agent registered. Needs signal.
   */
  /** The camera for the card opened: a one-time token for that photo (2 minutes, one upload, this agent). */
  otherIdCaptureNonce: (jobSeekerId: string) =>
    api.request<{ captureNonce: string; expiresInSeconds: number }>(`/field-work/job-seekers/${enc(jobSeekerId)}/other-id/capture-nonce`, { method: 'POST' }),
  async otherId(jobSeekerId: string, idType: OtherIdType, idNumber: string, photo: CapturedPhoto, captureNonce: string): Promise<OtherIdOutcome> {
    const form = new FormData();
    form.append('captureSource', 'live_camera');
    form.append('captureNonce', captureNonce);
    form.append('idType', idType);
    form.append('idNumber', idNumber);
    await appendFile(form, { field: 'photo', name: 'id-card.jpg', type: photo.mimeType, uri: photo.uri });
    return api.request<OtherIdOutcome>(`/field-work/job-seekers/${enc(jobSeekerId)}/other-id`, { method: 'POST', form });
  },
  findReferralPartner: (q: string) =>
    api.get<{ partner: { id: string; code: string; name: string } | null }>('/screens/call-registration/referral-partners', { query: { q } }),
});



/** POST /otp/send for a job seeker: a request, or "already registered" (with the code when visible). */
export type SeekerOtpSendResult =
  | { requestId: string; resendAvailableAt?: string; resendsLeft?: number }
  | { alreadyRegistered: true; type?: string; code?: string };

export type StepState = 'done' | 'in_progress' | 'stuck' | 'not_started' | 'confirming';

export interface Step {
  state: StepState;
  time?: string | null;
  reason?: string | null;
  /** ID check only (4 Dec 2026): a genuine Aadhaar whose name differs, waiting for the Team Lead. */
  partlyVerified?: PartlyVerified | null;
}

/** "Aadhaar partly verified · waiting for Team Lead": the words come from the server (staff who may see him). */
export interface PartlyVerified {
  status: string;
  reason: string;
  hint: string;
  tellHim: string;
  anotherIdRequested?: boolean;
}

/** GET /screens/call-registration/job-seekers/:id — the registration step panel. */
export interface JobSeekerStatus {
  id: string;
  code: string;
  name: string;
  phone: string;
  phoneVerifiedAt: string | null;
  /** Rev 211: paid_waiting_id — paid, the ID check has not passed (not active, the 30 days have not started). */
  stage: 'registered' | 'in_progress' | 'paid_waiting_id' | 'active';
  /** Rev 211 order: consent → selfie → payment → id_check. */
  nextStep: 'consent' | 'selfie' | 'payment' | 'id_check' | 'complete';
  steps: { phone: Step; consent: Step; selfie: Step; idCheck: Step; payment: Step };
  consent: { requiredGiven: number; requiredTotal: number; promotions: boolean };
  /** Which terms version he accepted (legal documents v1.1, rev 176). */
  terms?: { currentVersion: string; acceptedVersion: string | null; needsReconsent: boolean } | null;
  registrationLinkExpiresAt: string | null;
  /** How long a payment-only link works (Settings, 15 minutes by default). */
  paymentOnlyLinkMinutes?: number;
  paymentOnlyLink: { payerPhone: string | null; relation: string | null; sentAt: string; expiresAt: string; live: boolean; used: boolean } | null;
  paymentReceivedAt: string | null;
  /** For "Preview what she'll / he'll see". */
  gender?: string | null;
}


/** POST /field-work/job-seekers/:id/aadhaar-qr — the result only; nothing read from the card. */
export interface AadhaarQrOutcome {
  verificationId: string | null;
  method: 'aadhaar_qr';
  status: 'verified' | 'failed';
  result: 'verified' | 'name_mismatch' | 'under_18' | 'bad_signature' | 'cert_missing' | 'old_qr' | 'unreadable';
  verifiedByUidai: boolean;
  nameMatches: boolean | null;
  isAdult: boolean | null;
  /** XXXX-XXXX-1234 */
  maskedReference: string | null;
  failureReason: string | null;
  offerOtherId: boolean;
}

export type OtherIdType = 'pan' | 'driving_licence' | 'voter_id';

/** POST /field-work/job-seekers/:id/other-id — always pending: a Team Lead checks the card photo. */
export interface OtherIdOutcome {
  verificationId: string;
  method: OtherIdType;
  status: 'pending';
  idNumberLast4: string;
}

export interface CreatedVacancies {
  vacancies: { id: string; code: string; status: string; tradeSkill: string; headcount: number; belowLegalMinimum?: boolean }[];
  confirmation: OtpSent | { error?: string } | null;
}

/** PATCH /vacancies/:id: the saved row (an open vacancy is back to awaiting_confirmation). */
export interface SavedVacancy {
  id: string;
  status: string;
  headcount?: number;
  salaryMinPaise?: number | null;
  salaryMaxPaise?: number | null;
  startDate?: string | null;
  confirmedAt?: string | null;
  confirmedByName?: string | null;
  ownerMustConfirmAgain?: boolean;
}

export interface CreatedVacancy {
  id: string;
  code: string;
  status: string;
  confirmation?: OtpSent | { error?: string } | null;
}
