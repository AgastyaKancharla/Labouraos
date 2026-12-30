import type { PartlyVerified } from '../../shared/PartlyVerifiedBox';
import './console.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { LIVE_REFRESH } from '../../../lib/liveRefresh';

/**
 * Data for the call agent console's daily-work screens. Everything comes
 * from the Nest module src/modules/screens-call-agent (GET /call-work/…,
 * GET /search) plus the existing call and follow-up endpoints. Phone numbers
 * arrive as the last 4 digits only.
 */
export type SubjectType = 'job_seeker' | 'business' | 'referral';
export type WorkKind =
  | 'chat_request'
  | 'callback'
  | 'missed_call'
  | 'refund_check'
  | 'close_to_refund'
  | 'offer_reply'
  | 'interview_today'
  | 'follow_up'
  | 'retry'
  | 'stuck_registration'
  | 'signup_help'
  | 'signup_payment'
  | 'win_back';
export type WorkCategory = 'callbacks' | 'follow_ups' | 'offers' | 'new_leads' | 'priority' | 'app_signups';

export interface WorkCall {
  purpose: string;
  relatedType: string | null;
  relatedId: string | null;
}

export interface WorkItem {
  key: string;
  kind: WorkKind;
  category: WorkCategory;
  subjectType: SubjectType;
  subjectId: string;
  code: string | null;
  name: string;
  maskedPhone: string | null;
  trade: string | null;
  dueAt: string;
  priority: boolean;
  daysLeft: number | null;
  guaranteeDay: number | null;
  guaranteeDays: number | null;
  detail: Record<string, string | number | null>;
  call: WorkCall;
  callable: boolean;
  lockedReason: string | null;
}

export interface StuckRow {
  jobSeekerId: string;
  code: string;
  name: string;
  maskedPhone: string;
  trade: string | null;
  step: string;
  failures: number;
  linkLive: boolean;
  /** Waiting for the Team Lead's ID check: nothing for the agent to do (no Resend). Older answers leave it out. */
  waitingForTeamLead?: boolean;
  since: string;
}

/** An unknown number that called: on the list until handled ("New caller — register as…"). */
export interface NewCallerRow {
  callbackTaskId: string;
  callbackTaskIds: string[];
  count: number;
  maskedPhone: string;
  firstCalledAt: string;
  lastCalledAt: string;
  /** He has already rung them back at least once. */
  tried?: boolean;
}

export interface MetricView {
  achieved: number | null;
  target: number | null;
  expectedPace: number | null;
  status: string | null;
  behindPace: boolean;
  breached: boolean;
}

export interface MonthTargets {
  year: number;
  month: number;
  currentDay: number;
  daysInMonth: number;
  candidatesActivated: MetricView;
  vacanciesCaptured: MetricView;
  refundRate: MetricView & { matured: number | null };
}

/** A WhatsApp conversation or partner lead waiting for this agent (9 Dec 2026). */
export interface WaitingRow {
  kind: 'conversation' | 'referral_lead';
  id: string;
  name: string;
  maskedPhone: string;
  waitingSince: string;
  assignedAt: string | null;
  assignmentReason: string | null;
}

export interface HomeData {
  now: string;
  attendanceStatus: string | null;
  canCall: boolean;
  /** The phone the calling system rings is set (Home → "Your calling phone"). Older answers leave it out. */
  callRoutingPhoneSet?: boolean;
  /** Work queue (21 Dec 2026): 'chats' | 'calls' | 'calls_and_chats' | 'outbound'. */
  workQueue?: string;
  callNext: { key: string; name: string; subjectType: SubjectType; subjectId: string } | null;
  today: {
    callsAnswered: number;
    /** 16 Dec 2026, like a phone. Older answers leave them out. */
    callsDialled?: number;
    callsReceived?: number;
    callsMissed?: number;
    talkSeconds: number;
    productionSeconds: number;
    productionTargetSeconds: number;
    registrations: number;
    interviewsBooked: number;
    teamAverage: { agents: number; callsAnswered: number; callsDialled?: number; talkSeconds: number; registrations: number; interviewsBooked: number };
  };
  work: { items: WorkItem[]; counts: Record<'all' | WorkCategory, number> };
  /** 28 Dec 2026: every number to ring today (missed, promised, asked), one row per person. Older answers leave it out. */
  callBack?: WorkItem[];
  month: MonthTargets;
  stuck: StuckRow[];
  /** Older answers leave it out. */
  newCallers?: NewCallerRow[];
  /** 9 Dec 2026: WhatsApp / partner leads waiting for him; `waitingForYou` were given to him while he was off shift. Older answers leave it out. */
  whatsapp?: { waiting: WaitingRow[]; waitingForYou: WaitingRow[] };
  nearRefund: { count: number; windowDays: number };
  /** 12 Dec 2026: the matchmaker tiles (counts only). Null for a supply-lane agent; older answers leave it out. */
  matchmaker?: { lane: string | null; resultsWaiting: { count: number; chaseDueCount: number; oldestDays: number }; feeUnpaid: { count: number; pastWindowCount: number; oldestDays: number } } | null;
  /** `ref` (23 Nov): the person the row opens (a vacancy opens its business). */
  doneToday: Array<{ kind: string; at: string; name: string; code: string | null; ref?: string | null; status: string; extra: string | null }>;
}

export interface CallNextResult {
  placed: boolean;
  /** No time-of-day block: calls at any time (owner decision, 5 Dec 2026). */
  blocked: null | 'not_available' | 'nothing_to_call' | 'call_refused';
  message?: string;
  /** 21 Dec 2026: the answered call that still needs its outcome before the next call. */
  outcomeRequiredCallId?: string;
  item: WorkItem | null;
  callRecordId: string | null;
}

export interface HistoryRow {
  kind: string;
  at: string;
  [key: string]: unknown;
}

export interface Introduction {
  interviewId: string;
  businessId: string;
  businessName: string;
  trade: string;
  slotStartsAt: string;
  offerSentAt: string;
  status: string;
  result: string | null;
  feePaid: boolean;
  /** 4 Dec 2026: "Change time" / "Cancel" (the server checks again). */
  canChange?: boolean;
  slotEndsAt?: string;
  interviewType?: string | null;
  rescheduleCount?: number;
  rescheduledTo?: string | null;
  cancelReason?: string | null;
  needsNewTime?: boolean;
}

interface ProfileBase {
  onList: WorkItem | null;
  history: HistoryRow[];
  /** Wrong number / do not call recorded on a call (21 Nov fixes). Older answers leave it out. */
  contactBlocks?: Array<'wrong_number' | 'do_not_call'>;
  canCallNow: boolean;
  attendanceAvailable: boolean;
  id: string;
  code: string;
  name: string;
  maskedPhone: string;
}

export interface SeekerAbout {
  dateOfBirth: string | null;
  age: number | null;
  gender: string | null;
  whatsappNumber: string | null;
  city: string | null;
  pincode: string | null;
  preferredLocalities: string[];
  willingToRelocate: boolean | null;
  needsAccommodation: boolean | null;
  jobType: string | null;
  lookingSince: string | null;
  currentlyWorking: boolean | null;
  lastEmployer: string | null;
  lastRole: string | null;
  lastSalaryPaise: number | null;
  currentSalaryPaise: number | null;
  educationLevel: string | null;
  qualification: string | null;
  keySkills: string[];
  certificates: string[];
  drivingLicenceType: string | null;
  ownVehicle: boolean | null;
  hasSmartphone: boolean | null;
  heardFrom: string | null;
}

export interface SeekerProfile extends ProfileBase {
  type: 'job_seeker';
  status: string;
  trades: Array<{ trade: string; typedAs?: string | null; years: number; primary: boolean }>;
  languages: string[];
  salary: { minPaise: number; maxPaise: number; period: string; warning?: 'check_this_pay' | null };
  locality: string | null;
  travelDistanceKm: number | null;
  shiftPreference: string | null;
  availableFrom: string | null;
  /** Owner, 19 Dec 2026: everything else his profile holds (shown in Details). Older servers may not send it. */
  about?: SeekerAbout;
  /** His own best time to call: information only, never locks the Call button (owner, 5 Dec 2026). */
  bestTime: { start: string; end: string };
  withinBestTimeNow: boolean;
  registeredBy: string | null;
  registeredAt: string;
  editLocked: boolean;
  glance: {
    consentsGiven: number;
    consentsRequired: number;
    callRecordingConsent: boolean;
    callRecordingAnswered?: boolean;
    paid: boolean;
    guaranteeDay: number | null;
    guaranteeDays: number;
    daysLeft: number | null;
    priority: boolean;
    aadhaar: string;
    hits: number;
    maxHits: number;
  };
  registration: { steps: Record<'consent' | 'selfie' | 'idCheck' | 'payment', boolean>; done: number; total: number };
  /** 4 Dec 2026: "Aadhaar partly verified · waiting for Team Lead", why, and what to tell him. */
  partlyVerified?: PartlyVerified | null;
  /** An older terms version blocks bookings and offers until he accepts the new one (RECONSENT_REQUIRED). */
  terms?: { currentVersion: string; acceptedVersion: string | null; needsReconsent: boolean } | null;
  liveOffer: { interviewId: string; replyDueAt: string; trade: string } | null;
  followUpDue: { id: string; kind: string; dueAt: string } | null;
  introductions: Introduction[];
}

export interface BusinessProfile extends ProfileBase {
  type: 'business';
  businessType: string | null;
  /** The owner's own words when the type is "Other". */
  businessTypeOther?: string | null;
  locality: string | null;
  contactName: string | null;
  contactRole: string | null;
  verificationStatus: string | null;
  accountAgent: string | null;
  /** Open vacancies and, since 18 Dec 2026, the ones still waiting for the owner or a check (`status`). */
  openVacancies: Array<{ id: string; code: string; tradeSkill: string; headcount: number; roleTitle: string | null; status?: string }>;
}

export interface ReferralProfile extends ProfileBase {
  type: 'referral';
  partnerType: string;
  occupation: string | null;
  locality: string | null;
  referred: number;
  joined: number;
}

export type Profile = SeekerProfile | BusinessProfile | ReferralProfile;

export interface JobMatch {
  vacancyId: string;
  vacancyCode: string;
  trade: string;
  roleTitle: string | null;
  locality: string | null;
  businessType: string | null;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  shift: string | null;
  workingHours: string | null;
  weeklyOff: string | null;
  extras: string[];
  interviewType: string | null;
  /** 1 Dec: the usual walk-in hours ("10:30", "18:00"); a walk-in job with no slot is booked for a picked day. */
  walkIn?: { start: string; end: string };
  distanceKm: number;
  suitability: { sameTrade: boolean; salaryInRange: boolean; distanceKm: number; travelDistanceKm: number; shift: string | null };
  slots: Array<{ id: string; startsAt: string; endsAt: string; placesLeft: number | null }>;
}

export interface JobsResult {
  jobSeekerId: string;
  page: number;
  pageSize: number;
  total: number;
  blockedReason: string | null;
  jobs: JobMatch[];
}

export interface CallState {
  id: string;
  code: string;
  subjectType: SubjectType | null;
  subjectId: string | null;
  purpose: string | null;
  relatedType: string | null;
  relatedId: string | null;
  status: string;
  answered: boolean;
  final: boolean;
  startedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  durationSec: number | null;
  recorded: boolean;
  /** outbound or inbound (older servers leave it out). */
  direction?: string | null;
  agentOutcome: string | null;
  noAnswer: null | {
    endedAt: string;
    whatsapp: { status: string; at: string } | null;
    nextTryAt: string | null;
    missedToday: number;
    missedForHit: number;
    /** Which halves of today had a missed call (a hit needs both); missing on older servers. */
    missedMorning?: boolean;
    missedEvening?: boolean;
  };
  next: { name: string; subjectId: string } | null;
  /** Test server only: offer "Pretend they answered…" (CallTestButtons). */
  testMode?: boolean;
}

export interface FollowUpRow {
  id: string;
  code: string;
  kind: string;
  status: string;
  answer: string | null;
  subjectType: SubjectType;
  subjectId: string;
  personCode: string | null;
  name: string;
  maskedPhone: string | null;
  businessName: string | null;
  dueAt: string;
  missed: boolean;
  call: WorkCall;
}

export interface FollowUpDetail extends Omit<FollowUpRow, 'answer' | 'missed'> {
  introducedBusinesses: Array<{ businessId: string; name: string; introducedAt: string; result: string | null; resultAt: string | null; feePaid: boolean }>;
  /** 4 Dec 2026: a time-change request — the interview to change (Change time / Cancel close the task). */
  interviewId?: string | null;
  /** The request's words (time-change tasks), or the vacancy code and trade ("both said Interested" tasks). */
  note?: string | null;
}

export interface IncomingCard {
  callbackTaskId: string;
  status: string;
  ringingSince: string;
  maskedPhone: string;
  /** The caller's full number (owner decision, 17 Dec 2026), on this card only. */
  phone?: string;
  known: boolean;
  caller: { type: SubjectType; id: string; code: string; name: string } | null;
  standing?: { status?: string; guaranteeDay?: number | null; guaranteeDays?: number; hasOffer?: boolean; trade?: string | null };
  likelyAbout?: string;
  lastContact?: { at: string; by: string | null; outcome: string | null; note: string | null } | null;
}

export interface TargetsData extends MonthTargets {
  leaderboard: Array<{ position: number; name: string; staffCode: string; placementsClosed: number; isMe: boolean }>;
}

export const callWorkKeys = {
  home: ['call-work', 'home'] as const,
  profile: (ref: string) => ['call-work', 'people', ref] as const,
  jobs: (ref: string, page: number) => ['call-work', 'people', ref, 'jobs', page] as const,
  call: (id: string) => ['call-work', 'calls', id] as const,
  followUps: ['call-work', 'follow-ups'] as const,
  followUp: (id: string) => ['call-work', 'follow-ups', id] as const,
  incoming: (id: string) => ['call-work', 'incoming', id] as const,
  targets: ['call-work', 'targets'] as const,
};

export function useHome() {
  return useQuery({ queryKey: callWorkKeys.home, queryFn: () => api.get<HomeData>('/call-work/home'), ...LIVE_REFRESH });
}

export function useProfile(ref: string) {
  return useQuery({
    queryKey: callWorkKeys.profile(ref),
    queryFn: () => api.get<Profile>(`/call-work/people/${encodeURIComponent(ref)}`),
    enabled: Boolean(ref),
  });
}

export function useJobs(ref: string, page: number, vacancy?: string | null) {
  return useQuery({
    queryKey: [...callWorkKeys.jobs(ref, page), vacancy ?? null],
    queryFn: () => api.get<JobsResult>(`/call-work/people/${encodeURIComponent(ref)}/jobs`, { query: { page, vacancy: vacancy ?? undefined } }),
    enabled: Boolean(ref),
  });
}

/** Polls every 3 s until the call is final; the live channel refetches sooner. */
export function useCallState(id: string) {
  return useQuery({
    queryKey: callWorkKeys.call(id),
    queryFn: () => api.get<CallState>(`/call-work/calls/${encodeURIComponent(id)}`),
    refetchInterval: (query) => (query.state.data?.final && query.state.data.agentOutcome !== undefined ? false : 3000),
  });
}

export function useFollowUps() {
  return useQuery({ queryKey: callWorkKeys.followUps, queryFn: () => api.get<{ now: string; rows: FollowUpRow[] }>('/call-work/follow-ups') });
}

export function useFollowUp(id: string) {
  return useQuery({ queryKey: callWorkKeys.followUp(id), queryFn: () => api.get<FollowUpDetail>(`/call-work/follow-ups/${encodeURIComponent(id)}`) });
}

export function useIncoming(id: string | null) {
  return useQuery({
    queryKey: callWorkKeys.incoming(id ?? ''),
    queryFn: () => api.get<IncomingCard>(`/call-work/incoming/${encodeURIComponent(id!)}`),
    enabled: Boolean(id),
  });
}

export function useTargets() {
  return useQuery({ queryKey: callWorkKeys.targets, queryFn: () => api.get<TargetsData>('/call-work/targets') });
}

export interface PlaceCallInput {
  subjectType: SubjectType;
  subjectId: string;
  purpose: string;
  relatedType?: string | null;
  relatedId?: string | null;
  /** Owner, 21 Dec 2026: call one of the record's saved extra numbers instead of its main phone. */
  extraNumberId?: string | null;
}

/** Click-to-call through the calling system (POST /calls): rings the agent's phone first. */
export function usePlaceCall() {
  return useMutation({
    mutationFn: (input: PlaceCallInput) =>
      api.post<{ callRecordId: string }>('/calls', {
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        purpose: input.purpose,
        relatedType: input.relatedType ?? undefined,
        relatedId: input.relatedId ?? undefined,
        extraNumberId: input.extraNumberId ?? undefined,
      }),
  });
}

export function useCallNext() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (skip: string[]) => api.post<CallNextResult>('/call-work/call-next', { skip }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['call-work'] }),
  });
}

/** Resends the registration link; it continues from the step he stopped at (POST /consent/links). */
export function useResendRegistration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: string | { jobSeekerId: string; channel?: 'whatsapp' | 'sms' }) =>
      api.post('/consent/links', typeof input === 'string' ? { jobSeekerId: input } : input),
    onSuccess: () => qc.invalidateQueries({ queryKey: callWorkKeys.home }),
  });
}

/** People the agent set aside with "Skip" this session; Call next passes over them. */
const SKIP_KEY = 'laboura_call_next_skip';
export function readSkipped(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(SKIP_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}
export function addSkipped(subjectId: string) {
  try {
    sessionStorage.setItem(SKIP_KEY, JSON.stringify([...new Set([...readSkipped(), subjectId])].slice(-200)));
  } catch {
    // Storage blocked: skipping only lasts until the page reloads.
  }
}
