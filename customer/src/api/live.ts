import { deviceInfo, installationId } from '@/auth/installation';
import { usableAreas } from '@/lib/areaFromLocation';
import type { ChatPage, MyPermission , BusinessInterview,
  PinStartState,
  Trade,
  BusinessShift,
  AppConfig,
  AuthResult,
  BusinessHome,
  CallbackTopic,
  CustomerAccount,
  FormOptions,
  JobSeekerHome,
  KeptItem,
  Language,
  FoundProfile, Place,
  OtpSent,
  ProfileHome,
  ProfileKind,
  ProfileSummary,
  ReferralHome,
  SheetLink,
  StepState,
  VacancyStatus,
  VacancySummary,
  SeekerMoney, DeletionBlocker, LegalDocumentView, Journey, JourneyEntry, JourneyHit, PaymentsView, CallbackRequestItem, DetailsLockReason, DetailsValue, ProfileDetails, TradeYears, WorkersAnswer, ReferralLeadsAnswer, FirstHireStatus, ReusableDetails, TimeChangeRequestResult, InterviewType, SupportContact, CompanyDetails } from './types';
import type { SessionStore } from '@/auth/session';
import type { ApiClient } from './client';
import type { CustomerApi } from './customerApi';
import { isApiError } from './errors';
import { liveBlueApi } from './blue';
import { liveInterestApi } from './interest';
import { liveMeetingsApi } from './meetings';
import { liveShopCheckApi } from './shopCheck';
import { liveBusinessPartnerApi } from './v3b';
import { PIN_PROOF } from './types';

/**
 * The real API: docs/customer-app-api.md (Agent A, merged in PR #140), under
 * /customer-api/v1. This file is the only place that knows the wire shapes;
 * it maps them to the app's own types (types.ts).
 *
 * Not in the v1 contract yet (asked of Agent A, see customer/README.md):
 *   GET /me/form-options (areas and trades for the forms), POST /auth/apple,
 *   copies of a partner's signed papers.
 */
export const CUSTOMER_API_PATH = '/customer-api/v1';
/** Only used if the server's answer has no rewardPaise (older server). The server's figure is the CEO's setting. */
export const REFERRAL_REWARD_PAISE = 15_000;

// ------------------------------------------------------------ wire shapes

type WireKind = 'job_seeker' | 'business' | 'referral';
interface WireProfile {
  id: string;
  kind: WireKind;
  role?: string | null;
  code?: string | null;
  title?: string | null;
  branchName?: string | null;
  minimumWageZone?: number | null;
}
interface WireAccount {
  id: string;
  phone?: string | null;
  phoneVerified: boolean;
  pinSet?: boolean;
  email?: string | null;
  displayName?: string | null;
  language?: string | null;
  contactMeConsent?: boolean;
  status?: 'active' | 'deletion_requested';
  signInMethods?: ('phone' | 'google' | 'apple')[];
  lastProfileId?: string | null;
  profiles?: WireProfile[];
  grievanceContact?: string | null;
}
interface WireSession {
  accessToken?: string;
  refreshToken?: string | null;
  account: WireAccount;
  linked?: { profileId: string; kind: WireKind; code?: string | null }[];
  next?: string;
}
interface WireOtp {
  requestId: string;
  resendAvailableAt?: string | null;
  resendsLeft?: number | null;
  testModeCode?: string;
}

const toKind = (kind: WireKind): ProfileKind => (kind === 'referral' ? 'referral_partner' : kind);
const toWireKind = (kind: ProfileKind): WireKind => (kind === 'referral_partner' ? 'referral' : kind);

function toProfile(p: WireProfile): ProfileSummary {
  const kind = toKind(p.kind);
  return {
    id: p.id,
    kind,
    code: p.code ?? null,
    displayName: p.title || p.code || '',
    businessRole: kind === 'business' && p.role && p.role !== 'self' ? (p.role as ProfileSummary['businessRole']) : null,
    branchName: p.branchName ?? null,
    ...(kind === 'business' ? { minimumWageZone: p.minimumWageZone === 1 || p.minimumWageZone === 2 || p.minimumWageZone === 3 ? p.minimumWageZone : null } : {}),
  };
}

export function toAccount(w: WireAccount): CustomerAccount {
  return {
    id: w.id,
    name: w.displayName ?? null,
    email: w.email ?? null,
    phoneVerified: !!w.phoneVerified,
    pinSet: w.pinSet === true,
    phoneLast4: w.phone ? w.phone.replace(/\D/g, '').slice(-4) : null,
    phone: w.phone ? w.phone.replace(/\D/g, '').slice(-10) : null,
    // The server keeps English for messages (English-only messages until decided); the app's own screen language is local.
    language: w.language === 'en' ? 'en' : null,
    signInMethods: w.signInMethods ?? [],
    profiles: (w.profiles ?? []).map(toProfile),
    lastProfileId: w.lastProfileId ?? null,
    contactMe: w.contactMeConsent,
    status: w.status,
    grievanceContact: w.grievanceContact ?? null,
  };
}

function toAuth(w: WireSession): AuthResult {
  return {
    accessToken: w.accessToken ?? '',
    refreshToken: w.refreshToken ?? null,
    account: toAccount(w.account),
    linkedExisting: (w.linked ?? []).map((l) => ({ kind: toKind(l.kind), code: l.code ?? null })),
  };
}

const toOtp = (w: WireOtp): OtpSent => ({
  requestId: w.requestId,
  resendAvailableAt: w.resendAvailableAt ?? null,
  resendsLeft: w.resendsLeft ?? null,
  ...(w.testModeCode ? { testModeBanner: `Test mode code: ${w.testModeCode}` } : {}),
});

// ------------------------------------------------------------ my details (6 Dec 2026)

const LOCK_REASONS: DetailsLockReason[] = ['id_verified', 'id_checking', 'paid', 'agreement_signed', 'owner_only'];

/** A trade row as the server sends it back: the registration's { trade, yearsExperience } (older names read too). */
function toTradeYears(row: unknown): TradeYears | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const trade = [r.trade, r.name, r.tradeSkill].find((v): v is string => typeof v === 'string' && v.trim().length > 0);
  if (!trade) return null;
  const years = [r.yearsExperience, r.years].find((v): v is number => typeof v === 'number');
  return { trade, years: years ?? 0 };
}

/** GET /me/profiles/:id/details → the app's model (kind 'referral' → 'referral_partner'; trades as TradeYears). */
export function toDetails(w: {
  profileId?: string;
  kind: WireKind | ProfileKind;
  code?: string | null;
  canEdit?: boolean;
  values?: Record<string, unknown>;
  locked?: Record<string, unknown>;
  pending?: Record<string, unknown> | null;
}, profileId: string): ProfileDetails {
  const values: Record<string, DetailsValue> = {};
  for (const [key, value] of Object.entries(w.values ?? {})) {
    if (key === 'trades') values.trades = Array.isArray(value) ? value.map(toTradeYears).filter((t): t is TradeYears => t !== null) : [];
    else if (value === undefined) continue;
    else values[key] = value as DetailsValue;
  }
  const locked: Partial<Record<string, DetailsLockReason>> = {};
  for (const [key, reason] of Object.entries(w.locked ?? {})) {
    if (typeof reason === 'string' && (LOCK_REASONS as string[]).includes(reason)) locked[key] = reason as DetailsLockReason;
  }
  const pending: NonNullable<ProfileDetails['pending']> = {};
  for (const [key, value] of Object.entries(w.pending ?? {})) {
    if (!value) continue;
    const at = (value as { requestedAt?: unknown }).requestedAt;
    pending[key] = { requestedAt: typeof at === 'string' ? at : null };
  }
  return {
    profileId: w.profileId ?? profileId,
    kind: w.kind === 'referral' || w.kind === 'referral_partner' ? 'referral_partner' : w.kind,
    code: w.code ?? null,
    canEdit: w.canEdit !== false,
    values,
    locked,
    pending,
  };
}

/** The changed details → the PATCH body (trades back to the registration's { trade, yearsExperience }). */
export function toDetailsPatch(changes: Record<string, DetailsValue>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'trades' && Array.isArray(value)) {
      body.trades = (value as TradeYears[]).map((t) => ({ trade: t.trade === 'other' ? (t.otherName ?? '') : t.trade, yearsExperience: t.years }));
    } else body[key] = value;
  }
  return body;
}

// ------------------------------------------------------------ homes

/** GET /config `support` (7 Dec 2026): blank or missing values are null (the app hides them). */
export function toSupport(w: { phone?: unknown; email?: unknown } | null | undefined): SupportContact {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return { phone: text(w?.phone), email: text(w?.email) };
}

/** 10 Dec 2026: GET /config `company`, read loosely (an older server sends none: null). */
export function toCompany(w: any): CompanyDetails | null {
  if (!w || typeof w !== 'object') return null;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const legalName = text(w.legalName);
  if (!legalName) return null;
  const g = w.grievanceOfficer && typeof w.grievanceOfficer === 'object' ? w.grievanceOfficer : {};
  return {
    legalName,
    cin: text(w.cin),
    registeredOffice: text(w.registeredOffice),
    gstin: text(w.gstin),
    grievanceOfficer: { name: text(g.name), phone: text(g.phone), email: text(g.email) },
  };
}

/** 7 Dec 2026: walk-in or phone (anything else, or nothing: not said). */
export function interviewTypeOf(v: unknown): InterviewType | null {
  return v === 'in_person' || v === 'phone' ? v : null;
}
const ID_RESULTS = ['none', 'verified', 'pending', 'name_mismatch', 'under_18', 'photo_expired', 'failed'];

/** Home `money`; null from an older server. Nothing is worked out here. */
export function toSeekerMoney(w: any): SeekerMoney | null {
  if (!w || typeof w !== 'object' || typeof w.feePaise !== 'number') return null;
  const paise = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const b = w.balanceRequest;
  return {
    state: w.state === 'unpaid' || w.state === 'first' || w.state === 'full' ? w.state : 'other',
    feePaise: w.feePaise,
    paidPaise: paise(w.paidPaise),
    leftPaise: paise(w.leftPaise),
    paidAt: typeof w.paidAt === 'string' ? w.paidAt : null,
    balanceRequest: b && typeof b.paymentId === 'string' && typeof b.amountPaise === 'number' ? { paymentId: b.paymentId, amountPaise: b.amountPaise } : null,
  };
}

/* Wire home shapes are read loosely: the contract lets fields be added at any time (1.1). */
export function toJobSeekerHome(w: any): JobSeekerHome {
  const steps = w.steps ?? {};
  const current: string | undefined = w.currentStep;
  const st = (done: boolean | undefined, key: string): StepState => (done ? 'done' : current === key ? 'in_progress' : 'not_started');
  const payState: string = w.payment?.state ?? 'not_started';
  const amountPaise: number = w.payment?.amountPaise ?? 49_900;
  const paid = payState === 'confirmed';
  const paymentStep: StepState = steps.payment ? 'done' : current === 'terms' || current === 'payment' || ['pending', 'confirming', 'failed'].includes(payState) ? 'in_progress' : 'not_started';
  const status: JobSeekerHome['guarantee']['status'] =
    w.nextAction === 'pay_again' || w.status === 'deactivated'
      ? 'deactivated'
      : w.status === 'placed'
        ? 'placed'
        : w.status === 'paid_waiting_id' || w.guarantee?.paidWaitingForId
          ? 'waiting_id'
          : w.guarantee?.active
          ? 'running'
          : paid
            ? 'ended'
            : 'not_started';
  const interview = w.interview && w.interview.state === 'booked' && w.interview.businessName ? w.interview : null;
  // An offer waiting for his reply: the time only, never the business (no-bypass) — 5 Dec. Only with a
  // reply deadline: an older server sends a yes whose details are not out yet as 'offered' with no replyBy.
  const offer = w.interview && w.interview.state === 'offered' && typeof w.interview.at === 'string' && typeof w.interview.replyBy === 'string' ? w.interview : null;
  // He said yes; the business details have not gone out yet (Codex on #281).
  const accepted =
    w.interview && typeof w.interview.at === 'string' && (w.interview.state === 'accepted' || (w.interview.state === 'offered' && !w.interview.replyBy)) ? w.interview : null;
  const refundState: string = w.refund?.state ?? 'none';
  const stopped = w.stopped;
  return {
    kind: 'job_seeker',
    status: typeof w.status === 'string' ? w.status : null,
    currentStep: typeof w.currentStep === 'string' ? w.currentStep : null,
    nextAction: typeof w.nextAction === 'string' ? w.nextAction : null,
    stopped: typeof stopped === 'string' ? stopped : typeof stopped?.reason === 'string' ? stopped.reason : null,
    money: toSeekerMoney(w.money),
    code: w.code ?? null,
    photoUrl: typeof w.photoUrl === 'string' && w.photoUrl.startsWith('https://') ? w.photoUrl : null,
    firstName: w.firstName ?? '',
    steps: {
      phone: st(steps.phone, 'phone'),
      profile: st(steps.profile, 'profile'),
      consent: st(steps.consent, 'consent'),
      selfie: st(steps.selfie, 'selfie'),
      idCheck: steps.idCheck ? 'done' : current === 'id_check' || current === 'idCheck' || w.idCheck?.waitingForTeamLead ? 'in_progress' : 'not_started',
      payment: paymentStep,
    },
    stuckReason: typeof stopped === 'string' ? stopped : typeof stopped?.reason === 'string' ? stopped.reason : null,
    idPartlyVerified: w.idCheck?.partlyVerified === true,
    anotherIdRequested: w.idCheck?.partlyVerified === true && w.idCheck?.anotherIdRequested === true,
    // Another ID (PAN, driving licence, voter ID) sent: a Team Lead checks it by eye.
    idWaitingForTeamLead: !steps.idCheck && w.idCheck?.waitingForTeamLead === true,
    payment: { status: paid ? 'paid' : payState === 'confirming' ? 'confirming' : 'not_paid', amountPaise },
    guarantee: {
      status,
      day: w.guarantee?.day ?? null,
      totalDays: w.guarantee?.days ?? 30,
      endsOn: typeof w.guarantee?.endsAt === 'string' ? w.guarantee.endsAt.slice(0, 10) : null,
      hits: w.hits?.count ?? 0,
      maxHits: w.hits?.max ?? 3,
    },
    interview: interview
      ? {
          status: 'booked',
          ...(typeof interview.id === 'string' ? { id: interview.id } : {}),
          canAskTimeChange: interview.canAskTimeChange === true,
          timeChangeRequested: interview.timeChangeRequested === true,
          startsAt: interview.at,
          trade: interview.trade ?? null,
          businessName: interview.businessName,
          address: interview.address ?? '',
          latitude: interview.latitude ?? null,
          longitude: interview.longitude ?? null,
          replyDueAt: interview.replyBy ?? null,
          interviewType: interviewTypeOf(interview.interviewType),
        }
      : null,
    offer: offer ? { startsAt: offer.at, replyDueAt: offer.replyBy, interviewType: interviewTypeOf(offer.interviewType) } : null,
    interviewAccepted: accepted ? { startsAt: accepted.at, interviewType: interviewTypeOf(accepted.interviewType) } : null,
    idCheckResult: ID_RESULTS.includes(w.idCheck?.lastResult) ? w.idCheck.lastResult : undefined,
    // 4 Dec 2026: he said yes after the interview time had passed (no business is named).
    interviewTimePassed: w.interview?.state === 'needs_new_time',
    refund:
      refundState === 'none'
        ? null
        : {
            status: refundState === 'not_owed' ? 'not_eligible' : (refundState as 'due' | 'with_finance' | 'paid'),
            dueOn: w.refund?.dueOn ?? null,
            amountPaise,
            upiRef: w.refund?.reference ?? null,
          },
  };
}

const VACANCY_STATUS: Record<string, VacancyStatus> = {
  open: 'open',
  filled: 'filled',
  closed: 'closed',
  cancelled: 'closed',
  paused: 'closed',
  awaiting_confirmation: 'awaiting_otp',
  // A staff-needed row from the sign-up form: our team completes it and sends it to the owner to confirm (5 Dec: was shown as "Open").
  draft: 'being_checked',
  // 25 Nov (rev 211): high salary or more than 5 openings — a Team Lead checks it first.
  pending_tl_check: 'being_checked',
};

export function toBusinessHome(w: any): BusinessHome {
  const t = w.tracker ?? {};
  const visit = w.visit ?? {};
  const drafts: VacancySummary[] = (w.drafts ?? []).map((d: any) => ({
    id: d.id,
    code: null,
    trade: d.trade ?? '',
    openings: d.headcount ?? null,
    salaryMinPaise: d.salaryMinPaise ?? null,
    salaryMaxPaise: d.salaryMaxPaise ?? null,
    salaryPeriod: d.salaryPeriod ?? null,
    status: 'draft',
    belowLegalMinimum: !!d.belowLegalMinimum,
    legalMinimumPaise: typeof d.legalMinimumPaise === 'number' ? d.legalMinimumPaise : null,
  }));
  const vacancies: VacancySummary[] = (w.vacancies ?? []).map((v: any, i: number) => {
    const mapped = VACANCY_STATUS[v.status] ?? 'open';
    return {
      id: v.id ?? v.code ?? `vacancy-${i}`,
      code: v.code ?? null,
      trade: v.trade ?? '',
      openings: v.headcount ?? null,
      salaryMinPaise: v.salaryMinPaise ?? null,
      salaryMaxPaise: v.salaryMaxPaise ?? null,
      salaryPeriod: v.salaryPeriod ?? null,
      status: mapped === 'open' && !t.approved ? 'waiting_for_visit' : mapped,
      belowLegalMinimum: !!v.belowLegalMinimum,
    };
  });
  return {
    kind: 'business',
    code: w.code ?? null,
    name: w.name ?? '',
    tracker: {
      phoneVerified: !!t.phoneVerified,
      agreement: t.agreement ? 'signed' : 'not_signed',
      visit: t.visitDone ? 'done' : t.visitBooked ? 'booked' : visit.state === 'requested' ? 'requested' : 'not_booked',
      visitAt: visit.requestedFor ?? null,
      visitAgentFirstName: visit.agentFirstName ?? null,
      // Paused by Laboura's team comes first: a paused business can also be an approved one.
      approval: w.paused === true || w.verificationStatus === 'paused' ? 'paused' : t.approved ? 'approved' : 'waiting',
    },
    vacancies: [...drafts, ...vacancies],
    interviews: (w.interviews ?? []).map(
      (iv: any): BusinessInterview => ({
        id: iv.id,
        vacancyCode: iv.vacancyCode ?? null,
        trade: iv.trade ?? '',
        startsAt: iv.startsAt,
        endsAt: iv.endsAt,
        resultOpensAt: iv.resultOpensAt ?? iv.endsAt,
        state: ['waiting_for_candidate', 'upcoming', 'result_due', 'result_sent'].includes(iv.state) ? iv.state : 'upcoming',
        result: iv.result ?? null,
        resultReason: iv.resultReason ?? null,
        canAskTimeChange: iv.canAskTimeChange === true,
        timeChangeRequested: iv.timeChangeRequested === true,
        candidate: {
          firstName: iv.candidate?.firstName ?? '',
          age: iv.candidate?.age ?? null,
          trade: iv.candidate?.trade ?? null,
          yearsExperience: iv.candidate?.yearsExperience ?? null,
          languages: iv.candidate?.languages ?? [],
          photoUrl: iv.candidate?.photoUrl ?? null,
        },
      }),
    ),
    counts: { interviewsUpcoming: w.counts?.interviewsUpcoming ?? 0, placements: w.counts?.placements ?? 0, workersPlaced: w.counts?.workersPlaced ?? 0 },
  };
}

export function toReferralHome(w: any): ReferralHome {
  const s = w.steps ?? {};
  const st = (done: boolean | undefined): StepState => (done ? 'done' : 'not_started');
  const m = w.money ?? {};
  return {
    kind: 'referral_partner',
    code: w.code ?? null,
    name: w.firstName ?? w.name ?? '',
    paused: !!w.paused,
    pausedReason: null,
    steps: { terms: st(s.terms), selfie: st(s.selfie), idCheck: st(s.idCheck), upi: st(s.upi) },
    stuckReason: null,
    shareLink: w.share?.link ?? null,
    shareText: w.share?.whatsappText ?? null,
    referrals: (w.referred ?? []).map((r: any, i: number) => ({ id: r.id ?? `r-${i}`, firstName: r.firstName, stage: r.stage, referredOn: r.since ?? null })),
    money: {
      rewardPaise: typeof m.rewardPaise === 'number' ? m.rewardPaise : REFERRAL_REWARD_PAISE,
      duePaise: m.duePaise ?? 0,
      approvedPaise: m.approvedPaise ?? 0,
      paidPaise: m.paidPaise ?? 0,
      yearTotalPaise: m.yearTotalPaise ?? 0,
      payouts: (m.statement ?? []).map((l: any, i: number) => ({
        id: l.id ?? `po-${i}`,
        firstName: l.firstName ?? null,
        amountPaise: l.amountPaise,
        status: l.status,
        paidOn: l.status === 'paid' ? (l.date ?? null) : null,
        upiRef: l.upiReference ?? null,
      })),
    },
    documents: Array.isArray(w.documents) ? w.documents : [],
  };
}

export function toHome(w: any): ProfileHome {
  const base = w.kind === 'business' ? { ...toBusinessHome(w), suspension: w.suspension ?? null } : w.kind === 'referral' || w.kind === 'referral_partner' ? toReferralHome(w) : toJobSeekerHome(w);
  return { ...base, legal: w.legal ?? null };
}

const TOPIC: Record<CallbackTopic, string> = {
  registration: 'signup',
  payment: 'payment',
  interview: 'interview',
  refund: 'refund',
  business: 'vacancy',
  referral: 'payout',
  profile_change: 'profile_change',
  other: 'other',
};
const KEPT: KeptItem[] = ['payments', 'invoices', 'refunds', 'payouts'];

/** `blockers` of GET /me/deletion and of 409 DELETE_BLOCKED: codes only. */
export function toBlockers(raw: unknown): DeletionBlocker[] {
  return (Array.isArray(raw) ? raw : []).flatMap((row: { code?: unknown; profileKind?: unknown } | null): DeletionBlocker[] => {
    if (!row || typeof row.code !== 'string') return [];
    const kind = row.profileKind;
    return [{ code: row.code, profileKind: kind === 'referral' || kind === 'referral_partner' ? 'referral_partner' : kind === 'job_seeker' || kind === 'business' ? kind : null }];
  });
}

// ------------------------------------------------------------ app v3 (6 Dec 2026)

const JOURNEY_KINDS: JourneyEntry['kind'][] = [
  'shared', 'offer', 'offer_declined', 'offer_no_reply', 'interview_booked', 'interview_done',
  'interview_missed', 'interview_cancelled', 'interview_rescheduled', 'joined',
];
const HIT_REASONS: JourneyHit['reason'][] = ['no_pickup', 'offer_declined', 'offer_no_reply', 'interview_no_show'];

type WireJourneyEntry = Partial<JourneyEntry> & { id: string; kind: string; at: string };
interface WireJourney {
  guarantee?: Journey['guarantee'];
  counts?: Partial<Journey['counts']>;
  entries?: WireJourneyEntry[];
  hits?: (Partial<JourneyHit> & { id: string; reason: string; at: string })[];
}

/** GET …/journey → the app's Journey (unknown kinds are left out; a missing field is null/false). */
export function toJourney(w: WireJourney): Journey {
  const entries = (w.entries ?? [])
    .filter((e) => (JOURNEY_KINDS as string[]).includes(e.kind))
    .map((e): JourneyEntry => ({
      id: e.id,
      kind: e.kind as JourneyEntry['kind'],
      at: e.at,
      trade: e.trade ?? null,
      area: e.area ?? null,
      salaryMinPaise: e.salaryMinPaise ?? null,
      salaryMaxPaise: e.salaryMaxPaise ?? null,
      salaryPeriod: e.salaryPeriod ?? null,
      startsAt: e.startsAt ?? null,
      replyDueAt: e.replyDueAt ?? null,
      // No-bypass: a business name is only ever kept from a booked interview on.
      businessName: e.kind === 'shared' || e.kind === 'offer' || e.kind === 'offer_declined' || e.kind === 'offer_no_reply' ? null : (e.businessName ?? null),
      address: e.kind === 'shared' || e.kind === 'offer' || e.kind === 'offer_declined' || e.kind === 'offer_no_reply' ? null : (e.address ?? null),
      latitude: e.latitude ?? null,
      longitude: e.longitude ?? null,
      result: e.result ?? null,
      resultReason: e.resultReason ?? null,
      selectedSalaryPaise: e.selectedSalaryPaise ?? null,
      joiningDate: e.joiningDate ?? null,
      hit: e.hit === true,
      interviewId: e.interviewId ?? null,
      canReply: e.canReply === true,
      canAskTimeChange: e.canAskTimeChange === true,
      timeChangeRequested: e.timeChangeRequested === true,
      cancelReason: e.cancelReason ?? null,
      newStartsAt: e.newStartsAt ?? null,
      interviewType: interviewTypeOf(e.interviewType),
    }));
  const hits = (w.hits ?? [])
    .filter((h) => (HIT_REASONS as string[]).includes(h.reason))
    .map((h): JourneyHit => ({ id: h.id, reason: h.reason as JourneyHit['reason'], at: h.at, interviewId: h.interviewId ?? null, reversed: h.reversed === true }));
  const c = w.counts ?? {};
  return {
    guarantee: w.guarantee ?? null,
    counts: { shared: c.shared ?? 0, offers: c.offers ?? 0, interviews: c.interviews ?? 0, hits: c.hits ?? 0, hitsMax: c.hitsMax ?? 3 },
    entries,
    hits,
  };
}

/** GET …/payments → PaymentsView (missing lists are empty). */
export function toPayments(w: Partial<PaymentsView>): PaymentsView {
  return {
    due: (w.due ?? []).map((d) => ({ ...d, payPageToken: d.payPageToken ?? null })),
    paid: (w.paid ?? []).map((p) => ({ ...p, code: p.code ?? null, method: p.method ?? null, referenceLast4: p.referenceLast4 ?? null, receiptUrl: p.receiptUrl ?? null, invoiceUrl: p.invoiceUrl ?? null })),
    refunds: (w.refunds ?? []).map((r) => ({ ...r, dueBy: r.dueBy ?? null, paidAt: r.paidAt ?? null, referenceLast4: r.referenceLast4 ?? null })),
    payoutDetails: w.payoutDetails ?? null,
  };
}

const TOPIC_FROM_WIRE: Record<string, CallbackTopic> = {
  signup: 'registration',
  payment: 'payment',
  interview: 'interview',
  refund: 'refund',
  vacancy: 'business',
  payout: 'referral',
  profile_change: 'profile_change',
  other: 'other',
};
const CALLBACK_STATUSES: CallbackRequestItem['status'][] = ['open', 'assigned', 'done', 'cancelled'];

/** GET /me/callback-requests (a list, or { items }) → the app's requests; worker_left and unknown topics read as "other". */
export function toCallbackRequests(w: unknown): CallbackRequestItem[] {
  const rows = (Array.isArray(w) ? w : ((w as { items?: unknown[] } | null)?.items ?? [])) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    topic: TOPIC_FROM_WIRE[String(r.topic)] ?? 'other',
    status: (CALLBACK_STATUSES as string[]).includes(String(r.status)) ? (r.status as CallbackRequestItem['status']) : 'open',
    preferredFrom: (r.preferredFrom as string | null | undefined) ?? null,
    preferredTo: (r.preferredTo as string | null | undefined) ?? null,
    createdAt: String(r.createdAt),
    doneAt: (r.doneAt as string | null | undefined) ?? null,
  }));
}


// ------------------------------------------------------------ refresh

/** POST /auth/refresh with the saved refresh token; true when new tokens are stored. */
export async function refreshSession(baseUrl: string, store: SessionStore, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<boolean> {
  const refreshToken = store.session()?.refreshToken;
  if (!refreshToken) return false;
  try {
    const response = await fetchImpl(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Laboura-Installation': await installationId() },
      body: JSON.stringify({ refreshToken }),
    });
    if (!response.ok) return false;
    const body = JSON.parse(await response.text()) as WireSession;
    if (!body.accessToken) return false;
    await store.start(body.accessToken, body.refreshToken ?? refreshToken);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ the API

interface Options {
  /** The app language sent at sign-in: always English (rev 193). */
  language?: () => Promise<Language>;
  device?: typeof deviceInfo;
}

async function savedLanguage(): Promise<Language> {
  return 'en';
}

export function liveCustomerApi(api: ApiClient, options: Options = {}): CustomerApi {
  const enc = encodeURIComponent;
  const language = options.language ?? savedLanguage;
  const device = options.device ?? deviceInfo;
  const profilePath = (profileId: string) => `/me/profiles/${enc(profileId)}`;
  // PIN sign-in (owner, 10 Dec 2026): a PIN proof goes to /auth/step-up/pin, a code to /auth/step-up/verify.
  const verifyStepUp = (purpose: string, requestId: string, code: string) =>
    requestId === PIN_PROOF ? api.post('/auth/step-up/pin', { purpose, pin: code }) : api.post('/auth/step-up/verify', { purpose, requestId, code });
  /** The "Laboura may call or WhatsApp me" tick goes on the account with the new session (C7). */
  const withContactConsent = async (session: WireSession, contactConsent: boolean) => {
    if (contactConsent && session.accessToken) {
      const updated = await api
        .patch<WireAccount>('/me', { contactMe: true }, { auth: false, headers: { Authorization: `Bearer ${session.accessToken}` } })
        .catch(() => null);
      if (updated) session.account = updated;
    }
    return session;
  };

  /** A registration answer, or the profile that already exists (409 PROFILE_EXISTS). */
  async function register(path: string, body: object, kind: ProfileKind, displayName: string) {
    try {
      const r = await api.post<{ profileId: string; code?: string | null; vacancies?: { opened?: unknown; waiting?: unknown } }>(path, body);
      const jobs = Array.isArray(r.vacancies?.opened) && typeof r.vacancies.waiting === 'number' ? { jobs: { opened: r.vacancies.opened.length, waiting: r.vacancies.waiting } } : {};
      return { profile: { id: r.profileId, kind, code: r.code ?? null, displayName }, existing: false, ...jobs };
    } catch (err) {
      if (isApiError(err) && err.code === 'PROFILE_EXISTS' && err.field<string>('profileId')) {
        return { profile: { id: err.field<string>('profileId') as string, kind, code: null, displayName }, existing: true };
      }
      throw err;
    }
  }

  return {
    config: async () => {
      const c = await api.get<{ signInMode?: string; pinNeedsCode?: boolean; googleSignIn?: boolean; googleClientIds?: { web?: string | null; ios?: string | null }; appleSignIn?: boolean; otpTestMode?: boolean; referralLeads?: boolean; workerLeftReports?: boolean; jobsAndPeople?: boolean; appInterviews?: boolean; appPayments?: boolean; smsCodes?: boolean; support?: { phone?: unknown; email?: unknown } | null; company?: unknown; chat?: boolean; shopSearch?: boolean; codeSignIn?: boolean; payToApply?: boolean; blurredPhotos?: boolean; stagedPermissions?: boolean; appTerms?: boolean; appCalls?: boolean; appRequests?: boolean; map?: { tiles?: unknown; credit?: unknown; google?: unknown } | null }>('/config', { auth: false });
      const result: AppConfig = {
        googleSignIn: !!c.googleSignIn,
        googleWebClientId: c.googleClientIds?.web ?? null,
        googleIosClientId: c.googleClientIds?.ios ?? null,
        appleSignIn: c.appleSignIn === true,
        otpTestMode: !!c.otpTestMode,
        signInMode: c.signInMode === 'pin' ? 'pin' : 'otp',
        pinNeedsCode: c.signInMode === 'pin' && c.pinNeedsCode === true,
        referralLeads: c.referralLeads === true,
        workerLeftReports: c.workerLeftReports === true,
        jobsAndPeople: c.jobsAndPeople === true,
        appInterviews: c.appInterviews === true,
        appPayments: c.appPayments === true,
        smsCodes: c.smsCodes !== false,
        support: toSupport(c.support),
        company: toCompany(c.company),
        chat: c.chat === true,
        map: typeof c.map?.tiles === 'string' && c.map.tiles.startsWith('https://') ? { tiles: c.map.tiles, credit: typeof c.map.credit === 'string' ? c.map.credit : '', google: c.map.google === true } : null,
        shopSearch: c.shopSearch === true,
        codeSignIn: c.codeSignIn === true,
        payToApply: c.payToApply === true,
        blurredPhotos: c.blurredPhotos === true,
        stagedPermissions: c.stagedPermissions === true,
        appTerms: c.appTerms === true,
        appCalls: c.appCalls === true,
        appRequests: c.appRequests === true,
      };
      return result;
    },

    sendSignInOtp: async (phone, resendOf) => toOtp(await api.post<WireOtp>('/auth/otp/send', { phone, ...(resendOf ? { requestId: resendOf } : {}) }, { auth: false })),
    pinStart: async (phone) => {
      const r = await api.post<{ state: PinStartState; lockedUntil?: string | null; codeNeeded?: boolean; resetByCode?: boolean }>('/auth/pin/start', { phone }, { auth: false });
      return { state: r.state, lockedUntil: r.lockedUntil ?? null, ...(r.codeNeeded === true ? { codeNeeded: true } : {}), ...(r.resetByCode === true ? { resetByCode: true } : {}) };
    },
    sendPinCode: async (phone, resendOf) => toOtp(await api.post<WireOtp>('/auth/pin/code/send', { phone, ...(resendOf ? { requestId: resendOf } : {}) }, { auth: false })),
    checkPinCode: async ({ phone, requestId, code }) => {
      const answer = await api.post<{ found?: (Omit<FoundProfile, 'kind'> & { kind: WireKind })[] }>('/auth/pin/code/check', { phone, requestId, code }, { auth: false });
      return { found: Array.isArray(answer?.found) ? answer.found.map((item) => ({ ...item, kind: toKind(item.kind) })) : null };
    },
    pinSet: async ({ phone, pin, pinAgain, contactConsent, otpRequestId }) => {
      const session = await api.post<WireSession>('/auth/pin/set', { phone, pin, pinAgain, ...(otpRequestId ? { otpRequestId } : {}), device: await device(), language: await language() }, { auth: false });
      return toAuth(await withContactConsent(session, contactConsent));
    },
    pinSignIn: async ({ phone, pin }) => toAuth(await api.post<WireSession>('/auth/pin/verify', { phone, pin, device: await device() }, { auth: false })),
    verifySignInOtp: async ({ phone, requestId, code, contactConsent }) => {
      const session = await api.post<WireSession>('/auth/otp/verify', { phone, requestId, code, device: await device(), language: await language() }, { auth: false });
      if (contactConsent && session.accessToken) {
        // The tick lives on the account (PATCH /me contactMe, C7); the new session is not stored yet.
        const updated = await api
          .patch<WireAccount>('/me', { contactMe: true }, { auth: false, headers: { Authorization: `Bearer ${session.accessToken}` } })
          .catch(() => null);
        if (updated) session.account = updated;
      }
      return toAuth(session);
    },
    signInWithGoogle: async (idToken) => toAuth(await api.post<WireSession>('/auth/google', { idToken, device: await device(), language: await language() }, { auth: false })),
    signInWithApple: async (input) => toAuth(await api.post<WireSession>('/auth/apple', { ...input, device: await device(), language: await language() }, { auth: false })),
    signOut: async () => {
      await api.post('/auth/sign-out', {});
    },

    me: async () => toAccount(await api.get<WireAccount>('/me')),
    updateMe: async (input) => toAccount(await api.patch<WireAccount>('/me', input)),
    setLastProfile: async (profileId) => {
      await api.put('/me/last-profile', { profileId });
    },
    sendPhoneOtp: async ({ phone, contactConsent, resendOf }) => {
      if (contactConsent) await api.patch('/me', { contactMe: true }).catch(() => undefined);
      return toOtp(await api.post<WireOtp>('/auth/phone/send', { phone, ...(resendOf ? { requestId: resendOf } : {}) }));
    },
    verifyPhoneOtp: async ({ phone, requestId, code }) => {
      const w = await api.post<WireSession>('/auth/phone/verify', { phone, requestId, code });
      return {
        account: toAccount(w.account),
        linkedExisting: (w.linked ?? []).map((l) => ({ kind: toKind(l.kind), code: l.code ?? null })),
        session: w.accessToken ? { accessToken: w.accessToken, refreshToken: w.refreshToken ?? null } : null,
      };
    },
    sendStepUp: async (purpose, resendOf) => toOtp(await api.post<WireOtp>('/auth/step-up/send', { purpose, ...(resendOf ? { requestId: resendOf } : {}) })),
    verifyStepUp: async (purpose, otp) => {
      await verifyStepUp(purpose, otp.requestId, otp.code);
    },

    profileDetails: async (profileId) => toDetails(await api.get<Parameters<typeof toDetails>[0]>(`${profilePath(profileId)}/details`), profileId),
    updateProfileDetails: async (profileId, changes) =>
      toDetails(await api.patch<Parameters<typeof toDetails>[0]>(`${profilePath(profileId)}/details`, toDetailsPatch(changes)), profileId),
    sendPhoneChangeOtp: async (newPhone, resendOf) => toOtp(await api.post<WireOtp>('/me/phone-change/send', { newPhone, ...(resendOf ? { requestId: resendOf } : {}) })),
    verifyPhoneChange: async ({ newPhone, requestId, code }) => {
      const w = await api.post<{ account: WireAccount }>('/me/phone-change/verify', { newPhone, requestId, code });
      return toAccount(w.account);
    },
    sendLostOldPhoneOtp: async (newPhone, resendOf) =>
      toOtp(await api.post<WireOtp>('/me/phone-change/lost-old/send', { newPhone, ...(resendOf ? { requestId: resendOf } : {}) })),
    requestLostOldPhoneChange: async ({ newPhone, requestId, code }) => {
      const r = await api.post<{ requested?: boolean; alreadyOpen?: boolean }>('/me/phone-change/lost-old/verify', { newPhone, requestId, code });
      return { requested: r.requested !== false, alreadyOpen: r.alreadyOpen === true };
    },

    startSignup: async (kind) => {
      try {
        const r = await api.post<{ withTeam?: boolean } | null>('/me/signups', { kind: toWireKind(kind), source: 'organic' });
        return { existingProfileId: null, ...(r?.withTeam === true ? { withTeam: true } : {}) };
      } catch (err) {
        if (isApiError(err) && err.code === 'PROFILE_EXISTS') return { existingProfileId: err.field<string>('profileId') ?? null };
        throw err;
      }
    },
    // The server names a trade's usual pay marketSalaryMin/MaxPaise and sends no id; the screens read
    // salaryMin/MaxPaise and id (17 Nov: "Usual pay ₹NaN" on Add a vacancy).
    places: async (query, near) => {
      const at = near ? `&lat=${near.latitude}&lng=${near.longitude}` : '';
      try {
        return (await api.get<{ places?: Place[] }>(`/me/places?q=${encodeURIComponent(query)}${at}`)).places ?? [];
      } catch (err) {
        if (isApiError(err) && err.status === 404) return [];
        throw err;
      }
    },
    chat: () => api.get<ChatPage>('/me/chat'),
    chatUnread: async () => (await api.get<{ unread: number }>('/me/chat/unread')).unread,
    sendChat: (message) => api.post<ChatPage>('/me/chat/messages', { ...message }, { timeoutMs: 40_000 }),
    chatPerson: () => api.post<ChatPage>('/me/chat/person', {}),
    chatRead: async () => {
      await api.post('/me/chat/read', {});
    },
    chatClose: () => api.post<ChatPage>('/me/chat/close', {}),
    reportAnswer: (messageId) => api.post<ChatPage>(`/me/chat/messages/${encodeURIComponent(messageId)}/report`, {}),
    findShops: async (text, sessionToken, near) => {
      const said = await api.post<{ enabled?: boolean; unavailable?: boolean; suggestions?: { placeId?: unknown; name?: unknown; secondary?: unknown }[] }>('/me/shop-search', { text, sessionToken, ...(near ? { latitude: near.latitude, longitude: near.longitude } : {}) });
      if (said.enabled !== true || said.unavailable === true) return null;
      return (said.suggestions ?? []).flatMap((s) => (typeof s.placeId === 'string' && typeof s.name === 'string' ? [{ placeId: s.placeId, name: s.name, area: typeof s.secondary === 'string' ? s.secondary : '' }] : []));
    },
    pickShop: async (placeId, sessionToken) => {
      const s = await api.post<Record<string, unknown>>('/me/shop-search/pick', { placeId, sessionToken });
      const words = (key: string) => (typeof s[key] === 'string' ? (s[key] as string).trim() : '');
      if (typeof s.latitude !== 'number' || typeof s.longitude !== 'number') throw new Error('no place');
      return { latitude: s.latitude, longitude: s.longitude, address: words('address'), shopNumber: words('shopNumber'), street: words('street'), area: words('area'), pincode: words('pincode'), mapsLink: words('mapsLink') };
    },
    placesAround: async (point) => {
      try {
        return (await api.get<{ areas?: { name: string; km: number }[] }>(`/me/places/around?lat=${point.latitude}&lng=${point.longitude}`)).areas ?? [];
      } catch (err) {
        if (isApiError(err) && err.status === 404) return [];
        throw err;
      }
    },
    formOptions: async () => {
      const raw = await api.get<Omit<FormOptions, 'trades'> & { trades?: (Partial<Trade> & { name: string; marketSalaryMinPaise?: number; marketSalaryMaxPaise?: number })[] }>('/me/form-options');
      return {
        ...raw,
        areas: usableAreas(raw.areas),
        trades: (raw.trades ?? []).map((t) => ({
          ...t,
          id: t.id ?? t.name,
          salaryMinPaise: t.salaryMinPaise ?? t.marketSalaryMinPaise ?? 0,
          salaryMaxPaise: t.salaryMaxPaise ?? t.marketSalaryMaxPaise ?? 0,
          legalMinimumPaise: t.legalMinimumPaise ?? 0,
        })),
      };
    },
    ageCheck: async (dateOfBirth) => {
      try {
        await api.post('/me/register/age-check', { dateOfBirth });
        return { adult: true };
      } catch (err) {
        if (isApiError(err) && err.code === 'UNDER_18') return { adult: false };
        throw err;
      }
    },
    registerJobSeeker: (f, otp) =>
      register(
        '/me/register/job-seeker',
        {
          name: f.fullName,
          messageLanguage: f.messageLanguage,
          bestTimeToCall: f.bestTimeToCall,
          dateOfBirth: f.dateOfBirth,
          gender: f.gender,
          locality: f.area,
          pincode: f.pincode,
          ...(f.pin ? { latitude: f.pin.latitude, longitude: f.pin.longitude } : {}),
          travelDistanceKm: f.travelKm,
          trades: f.trades.map((t) => ({ trade: t.trade === 'other' ? (t.otherName ?? '') : t.trade, yearsExperience: t.years })),
          availableFrom: f.availableFrom,
          lookingSince: f.lookingSince,
          minSalary: f.salaryMinPaise,
          maxSalary: f.salaryMaxPaise,
          salaryPeriod: f.salaryPeriod,
          shiftPreference: f.shift,
          jobType: f.jobType,
          spokenLanguages: f.languagesSpoken,
          heardFrom: f.heardFrom,
          ...(f.referralCode ? { referralCode: f.referralCode } : {}),
          ...(f.wantedExtras ? { wantedExtras: f.wantedExtras } : {}),
          otp,
        },
        'job_seeker',
        f.fullName.split(/\s+/)[0] ?? f.fullName,
      ),
    registerBusiness: (f, otp) =>
      register(
        '/me/register/business',
        {
          contactPersonName: f.contactName,
          contactPersonRole: f.contactRole,
          name: f.boardName,
          legalName: f.legalName,
          businessType: f.businessType,
          ...(f.businessType === 'other' && f.businessTypeOther ? { businessTypeOther: f.businessTypeOther } : {}),
          employeeCountBand: f.employeeBand,
          ...(f.yearsBand ? { yearsInOperationBand: f.yearsBand } : {}),
          shopNumber: f.shopNumber,
          street: f.street,
          landmark: f.landmark,
          locality: f.area,
          pincode: f.pincode,
          ...(f.pin ? { latitude: f.pin.latitude, longitude: f.pin.longitude } : {}),
          ...(f.openingTime ? { openingTime: f.openingTime } : {}),
          ...(f.closingTime ? { closingTime: f.closingTime } : {}),
          noDocuments: f.noDocuments,
          ...(f.mapsLink ? { mapsLink: f.mapsLink } : {}),
          ...(f.permissions ? { permissions: f.permissions } : {}),
          ...(f.documents.gstin ? { gstNumber: f.documents.gstin } : {}),
          ...(f.documents.fssai ? { fssaiNumber: f.documents.fssai } : {}),
          ...(f.documents.shopEstablishment ? { shopEstablishmentNumber: f.documents.shopEstablishment } : {}),
          ...(f.documents.udyamOrTradeLicence ? { licenceNumber: f.documents.udyamOrTradeLicence } : {}),
          ...(f.documents.pan ? { pan: f.documents.pan } : {}),
          ...(f.billingEmail ? { billingEmail: f.billingEmail } : {}),
          staffNeededRows: f.staffNeeded.map((r) => ({ trade: r.trade, headcount: r.count, salaryMinPaise: r.salaryMinPaise, salaryMaxPaise: r.salaryMaxPaise, shift: r.shift, startDate: r.startDate, experienceRequiredYears: r.experienceYears })),
          heardFrom: f.heardFrom,
          ...(f.visitPreferredAt ? { visitPreferredAt: f.visitPreferredAt } : {}),
          otp,
        },
        'business',
        f.boardName,
      ),
    registerReferralPartner: (f, otp) =>
      register(
        '/me/register/referral',
        {
          name: f.name,
          type: f.partnerType,
          individualRole: f.partnerType === 'individual' ? f.individualKind : null,
          partnerBusinessType: f.partnerType === 'business' ? f.businessType : null,
          partnerBusinessName: f.partnerType === 'business' ? f.businessName : null,
          ...(f.whatsappPhone ? { whatsappPhone: f.whatsappPhone } : {}),
          language: f.messageLanguage,
          locality: f.area,
          pincode: f.pincode,
          ...(f.pin ? { latitude: f.pin.latitude, longitude: f.pin.longitude } : {}),
          heardFrom: 'laboura_app',
          otp,
        },
        'referral_partner',
        f.name,
      ),
    sheetLink: (profileId, purpose, documentId) => api.post<SheetLink>(`${profilePath(profileId)}/links`, { purpose, ...(documentId ? { documentId } : {}) }),
    interviewResultLink: (profileId, interviewId) => api.post<SheetLink>(`${profilePath(profileId)}/links`, { purpose: 'interview_result', interviewId }),
    askInterviewTimeChange: (profileId, interviewId, text) =>
      api.post<TimeChangeRequestResult>(`${profilePath(profileId)}/interviews/${enc(interviewId)}/time-change-request`, text?.trim() ? { text: text.trim() } : {}),
    payoutLink: (profileId) => api.post<SheetLink>(`${profilePath(profileId)}/links`, { purpose: 'payout_details' }),
    signedCopies: async (profileId) => {
      const r = await api.get<{ documents?: { kind: string; title: string; signedAt: string | null; copyUrl?: string | null }[] }>(`${profilePath(profileId)}/documents`);
      return (r.documents ?? []).map((d) => ({ kind: d.kind, title: d.title, signedAt: d.signedAt, copyUrl: d.copyUrl ?? null }));
    },

    myPermissions: async (profileId) => {
      try {
        return (await api.get<{ permissions: MyPermission[] }>(`${profilePath(profileId)}/permissions`)).permissions;
      } catch (err) {
        if (isApiError(err) && err.status === 404) return null;
        throw err;
      }
    },
    setPermission: async (profileId, purpose, given, otp) => {
      await verifyStepUp('permissions', otp.requestId, otp.code);
      return (await api.post<{ permissions: MyPermission[] }>(`${profilePath(profileId)}/permissions/${enc(purpose)}`, { given })).permissions;
    },

    home: async (profileId) => toHome(await api.get<unknown>(`${profilePath(profileId)}/home`)),
    legalDocument: async (profileId, language) => {
      const r = await api.get<{ document: LegalDocumentView }>(`${profilePath(profileId)}/legal`, { query: { lang: language } });
      return r.document;
    },
    acceptTerms: async (profileId, { purposes, language, otp, textHash }) => {
      await verifyStepUp('accept_terms', otp.requestId, otp.code);
      return api.post<{ version: string }>(`${profilePath(profileId)}/legal/accept`, { purposes, language, textHash });
    },

    shifts: async (profileId) => (await api.get<{ shifts: BusinessShift[] }>(`${profilePath(profileId)}/shifts`)).shifts,
    addShift: (profileId, input) => api.post<BusinessShift>(`${profilePath(profileId)}/shifts`, input),
    removeShift: async (profileId, shiftId) => {
      await api.delete<unknown>(`${profilePath(profileId)}/shifts/${enc(shiftId)}`);
    },
    createVacancy: async (profileId, d) => {
      const r = await api.post<{ id: string; warnings?: { belowLegalMinimum?: boolean; legalMinimumPaise?: number } }>(`${profilePath(profileId)}/vacancy-drafts`, {
        form: {
          tradeSkill: d.trade,
          ...(d.roleTitle ? { roleTitle: d.roleTitle } : {}),
          headcount: d.openings,
          salaryMinPaise: d.salaryMinPaise,
          ...(d.salaryMaxPaise ? { salaryMaxPaise: d.salaryMaxPaise } : {}),
          salaryPeriod: d.salaryPeriod,
          ...(d.businessShiftId ? { businessShiftId: d.businessShiftId } : {}),
          startDate: d.startDate,
          experienceRequiredYears: d.experienceYears,
          ...(d.description ? { description: d.description } : {}),
          ...(d.extras ? { extras: d.extras } : {}),
          ...(d.weeklyOff ? { weeklyOff: d.weeklyOff } : {}),
          ...(d.workingHours ? { workingHours: d.workingHours } : {}),
          ownerToldMinimumWage: d.legalMinimumAcknowledged,
        },
      });
      return {
        id: r.id,
        code: null,
        trade: d.trade,
        roleTitle: d.roleTitle,
        openings: d.openings,
        salaryMinPaise: d.salaryMinPaise,
        salaryMaxPaise: d.salaryMaxPaise,
        salaryPeriod: d.salaryPeriod,
        status: 'draft',
        belowLegalMinimum: !!r.warnings?.belowLegalMinimum,
        legalMinimumPaise: r.warnings?.legalMinimumPaise ?? null,
      };
    },
    confirmVacancy: async (profileId, draftId, { otp, ownerToldMinimumWage }) => {
      if (otp) await verifyStepUp('confirm_vacancy', otp.requestId, otp.code);
      const r = await api.post<{ vacancy: { code?: string | null; status?: string } }>(`${profilePath(profileId)}/vacancy-drafts/${enc(draftId)}/confirm`, { ownerToldMinimumWage });
      return {
        id: draftId,
        code: r.vacancy?.code ?? null,
        trade: '',
        openings: null,
        status: VACANCY_STATUS[r.vacancy?.status ?? 'open'] ?? 'open',
        belowLegalMinimum: false,
      };
    },

    // The server names a partner profile 'referral' (as everywhere on the wire); the app says referral_partner.
    reuseDetails: async (profileId) => {
      const r = await api.get<Omit<ReusableDetails, 'kind'> & { kind: WireKind | ProfileKind }>(`${profilePath(profileId)}/reuse-details`);
      return { ...r, kind: r.kind === 'referral' || r.kind === 'referral_partner' ? 'referral_partner' : r.kind };
    },
    firstHire: (profileId) => api.get<FirstHireStatus>(`${profilePath(profileId)}/first-hire`),
    chooseFirstHirePlan: (profileId, plan) => api.post<FirstHireStatus>(`${profilePath(profileId)}/first-hire/plan`, { plan }),
    payFirstHire: (profileId) => api.post<FirstHireStatus>(`${profilePath(profileId)}/first-hire/pay`, {}),
    addFirstHireGuarantee: (profileId) => api.post<FirstHireStatus>(`${profilePath(profileId)}/first-hire/add-guarantee`, {}),
    workers: (profileId) => api.get<WorkersAnswer>(`${profilePath(profileId)}/workers`),
    reportWorkerLeft: (profileId, placementId, input) =>
      api.post<{ reportId: string; status: string }>(`${profilePath(profileId)}/workers/${enc(placementId)}/left`, {
        workerLeftOn: input.workerLeftOn,
        reason: input.reason,
        ...(input.note ? { note: input.note } : {}),
      }),

    referralLeads: (profileId) => api.get<ReferralLeadsAnswer>(`${profilePath(profileId)}/referral-leads`),
    sendReferralLead: (profileId, input) => api.post<{ leadId: string; stage: string }>(`${profilePath(profileId)}/referral-leads`, input),

    journey: async (profileId) => toJourney(await api.get<WireJourney>(`${profilePath(profileId)}/journey`)),
    replyToOffer: async (profileId, interviewId, reply) =>
      toJourney(
        await api.post<WireJourney>(`${profilePath(profileId)}/interviews/${enc(interviewId)}/reply`, {
          answer: reply.answer,
          ...(reply.reason?.trim() ? { reason: reply.reason.trim().slice(0, 200) } : {}),
          ...(reply.confirmHit ? { confirmHit: true } : {}),
        }),
      ),
    payments: async (profileId) => toPayments(await api.get<Partial<PaymentsView>>(`${profilePath(profileId)}/payments`)),
    callbackRequests: async () => toCallbackRequests(await api.get<unknown>('/me/callback-requests')),

    requestCallback: (r) =>
      api.post<{ id: string }>('/me/callback-requests', {
        ...(r.profileId ? { profileId: r.profileId } : {}),
        topic: TOPIC[r.topic],
        ...(r.note?.trim() ? { note: r.note.trim().slice(0, 200) } : {}),
        ...(r.when === 'later' && r.from && r.to ? { preferredFrom: r.from, preferredTo: r.to } : {}),
      }),
    deletionInfo: async () => {
      const r = await api.get<{ guaranteeRunning?: boolean; keptByLaw?: string[]; openRequest?: unknown; canDeleteNow?: boolean; blockers?: unknown; refundOwed?: boolean }>('/me/deletion');
      return {
        guaranteeRunning: !!r.guaranteeRunning,
        kept: (r.keptByLaw ?? []).filter((k): k is KeptItem => (KEPT as string[]).includes(k)),
        openRequest: !!r.openRequest,
        canTakeBack: (r.openRequest as { status?: string } | null | undefined)?.status === 'requested',
        canDeleteNow: r.canDeleteNow === true,
        blockers: toBlockers(r.blockers),
        refundOwed: r.refundOwed === true,
      };
    },
    deleteNow: async ({ otp, acceptGuaranteeLoss }) => {
      if (otp) await verifyStepUp('delete_account', otp.requestId, otp.code);
      const r = await api.post<{ status?: string } | null>('/me/deletion/now', { ...(acceptGuaranteeLoss ? { refundLossAcknowledged: true } : {}) });
      return { status: r?.status === 'done' ? 'done' : 'in_progress' };
    },
    requestDeletion: async ({ otp, acceptGuaranteeLoss }) => {
      await verifyStepUp('delete_account', otp.requestId, otp.code);
      await api.post('/me/deletion', { refundLossAcknowledged: acceptGuaranteeLoss });
      return { status: 'requested' };
    },
    cancelDeletion: async () => {
      await api.post('/me/deletion/cancel', {});
    },

    // v3 (6 Dec 2026): business and partner screens (src/api/v3b.ts).
    ...liveBusinessPartnerApi({ api, profilePath, verifyStepUp }),
    // 25 Dec 2026: jobs for me, people for my vacancy, Interested (src/api/interest.ts).
    ...liveInterestApi({ api, profilePath }),
    ...liveMeetingsApi({ api, profilePath }),
    ...liveShopCheckApi({ api, profilePath }),
    ...liveBlueApi({ api, profilePath }),
  };
}
