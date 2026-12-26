/**
 * Customer app v3 (6 Dec 2026), business and referral partner screens: Hiring, a vacancy's own page
 * (pipeline, interviews, edit, close), My staff, Team, My referrals and Earnings. Kept in one file so
 * the shared api files only gain a line each. Wire shapes: docs/customer-app-api.md (v3), the
 * contract the server agents build to.
 */
import type { ApiClient } from './client';
import type { ApiError } from './errors';
import type { BusinessHome, BusinessInterview, OtpProof, ProfileHome, ReferralHome, SalaryPeriod, VacancyStatus } from './types';

// ------------------------------------------------------------ app types

export interface HiringVacancy {
  id: string;
  code: string | null;
  trade: string;
  role: string | null;
  openings: number;
  filled: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: SalaryPeriod;
  status: VacancyStatus;
  startDate: string | null;
  counts: { shown: number; interviews: number; selected: number; joined: number };
}

export interface HiringAnswer {
  vacancies: HiringVacancy[];
  interviewsToday: number;
  staffUnderGuarantee: number;
}

export type PipelineStage = 'shown' | 'interview_booked' | 'came' | 'did_not_come' | 'selected' | 'not_selected' | 'fee_paid' | 'joined' | 'left';
export const PIPELINE_STAGES: PipelineStage[] = ['shown', 'interview_booked', 'came', 'did_not_come', 'selected', 'not_selected', 'fee_paid', 'joined', 'left'];

export interface PipelineItem {
  key: string;
  candidate: { firstName: string; age: number | null; trade: string | null; years: number | null; languages: string[]; photoUrl: string | null };
  shownAt: string | null;
  stage: PipelineStage;
  interview: { id: string; startsAt: string; state: string; result: string | null; reason: string | null } | null;
  placement: { joinedOn: string | null; salaryPaise: number | null } | null;
}

export interface VacancyView {
  id: string;
  code: string | null;
  trade: string;
  role: string | null;
  openings: number;
  filled: number;
  experienceYears: number | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: SalaryPeriod;
  shiftId: string | null;
  shiftName: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  startDate: string | null;
  description: string | null;
  status: VacancyStatus;
  legalMinimumPaise: number | null;
  canEdit: boolean;
  canClose: boolean;
  /** Only the vacancy's contact person confirms a changed vacancy with a code (server canConfirm). */
  canConfirm: boolean;
  pipeline: PipelineItem[];
  upcoming: BusinessInterview[];
  past: BusinessInterview[];
}

export interface VacancyEdit {
  openings?: number;
  salaryMinPaise?: number;
  salaryMaxPaise?: number | null;
  salaryPeriod?: SalaryPeriod;
  shiftId?: string;
  startDate?: string;
  experienceYears?: number;
  description?: string;
  ownerToldMinimumWage?: boolean;
}

export type CloseReason = 'filled_elsewhere' | 'not_needed' | 'other';
export const CLOSE_REASONS: CloseReason[] = ['filled_elsewhere', 'not_needed', 'other'];

/**
 * A replacement claim on a worker who left (redesign, 7 Dec 2026: the server adds `claim` to each staff
 * item). `state` is the server's word for where the claim is; the app reads it loosely and shows the
 * dates it is given. Null / absent: no claim.
 */
export interface StaffClaim {
  state: string;
  reportedAt: string | null;
  decisionDueAt: string | null;
  replacementDueAt: string | null;
}

export interface StaffMember {
  placementId: string;
  /** PL- code; matches the first hire's `firstPlacement.code` (Add guarantee). */
  placementCode: string | null;
  firstName: string;
  trade: string;
  vacancyCode: string | null;
  joinedOn: string | null;
  /** The agreed joining day while he has not joined yet. */
  joiningOn: string | null;
  salaryPaise: number | null;
  /** fee_due, joining_soon, working, left, replaced, completed (anything else: other). */
  state: string;
  guarantee: { plan: 'starter' | 'guarantee'; day: number | null; of: number; endsOn: string | null; replacementsLeft: number | null } | null;
  /** The server said the guarantee has ended (the bar is gone). */
  guaranteeEnded: boolean;
  canReportLeft: boolean;
  claim: StaffClaim | null;
}

/**
 * GET /me/profiles/:pid/agreement (redesign, 7 Dec 2026): the business's signed agreement and the
 * numbers frozen with it. Every number on "My agreement" comes from here, never from the app.
 */
export interface AgreementSummary {
  firstHireFeePaise: number | null;
  placementFeePercent: number | null;
  gstPercent: number | null;
  guaranteeDays: number | null;
  freeReplacements: number | null;
  replacementRefundDays: number | null;
  claimReportDays: number | null;
  bypassMonths: number | null;
  bypassPenaltyPercent: number | null;
}

export interface BusinessAgreement {
  signedAt: string | null;
  version: string | null;
  summary: AgreementSummary;
  /** A signed link to the printable signed copy; null hides Download. */
  signedCopyUrl: string | null;
}

export interface TeamMember {
  profileId: string;
  firstName: string;
  role: string;
  branchName: string | null;
  since: string | null;
  isMe: boolean;
  /** The owner may remove this person (never himself or another owner). */
  canRemove: boolean;
}

export type ReferralStage = 'lead_sent' | 'registered' | 'paid' | 'interview' | 'joined' | 'not_joined';
export type ReferralTrackKind = 'job_seeker' | 'business' | 'lead';

export interface ReferralTrack {
  id: string;
  firstName: string;
  kind: ReferralTrackKind;
  referredAt: string | null;
  stage: ReferralStage;
  /** A short server hint ("waiting_for_id", …); shown when the app has words for it. */
  next: string | null;
  earning: { amountPaise: number; status: EarningStatus; paidAt: string | null; referenceLast4: string | null } | null;
}

/** `failed`: the bank refused the payout; still owed and paid again once the details are right (21 Dec 2026). */
export type EarningStatus = 'due' | 'approved' | 'paid' | 'failed';

export interface EarningsLine {
  firstName: string;
  joinedOn: string | null;
  amountPaise: number;
  status: EarningStatus;
  paidAt: string | null;
  referenceLast4: string | null;
}

export interface EarningsAnswer {
  duePaise: number;
  approvedPaise: number;
  /** Refused by the bank: still owed (shown as "Payment failed — check your UPI details"). */
  failedPaise: number;
  paidThisYearPaise: number;
  lines: EarningsLine[];
  payoutDetails: { type: 'upi' | 'bank'; masked: string } | null;
  changePendingUntil: string | null;
  /** 21 Dec 2026: the waiting change can be cancelled (POST …/payout-details/cancel-change, step-up payout_details). */
  changeCancellable?: boolean;
}

/** What the business and partner screens ask the server (v3). Part of CustomerApi. */
export interface BusinessPartnerApi {
  hiring(profileId: string): Promise<HiringAnswer>;
  vacancyView(profileId: string, vacancyId: string): Promise<VacancyView>;
  /** The owner changes a vacancy; it goes back to "confirm by OTP" (the server's edit rules). */
  editVacancy(profileId: string, vacancyId: string, changes: VacancyEdit): Promise<VacancyView>;
  /** Confirms the edited vacancy: a fresh confirm_vacancy code (`otp` null = retry after the minimum-wage tick). */
  confirmVacancyEdit(profileId: string, vacancyId: string, input: { otp: OtpProof | null; ownerToldMinimumWage: boolean }): Promise<VacancyView>;
  closeVacancy(profileId: string, vacancyId: string, input: { reason: CloseReason; note?: string }): Promise<VacancyView>;
  staff(profileId: string): Promise<StaffMember[]>;
  team(profileId: string): Promise<TeamMember[]>;
  removeTeamMember(profileId: string, memberProfileId: string): Promise<void>;
  referrals(profileId: string): Promise<ReferralTrack[]>;
  earnings(profileId: string): Promise<EarningsAnswer>;
  /** The signed agreement and its frozen numbers (null: not signed yet / not there). */
  agreement(profileId: string): Promise<BusinessAgreement | null>;
}

export const v3bQueryKeys = {
  hiring: (profileId: string) => ['hiring', profileId] as const,
  vacancy: (profileId: string, vacancyId: string) => ['vacancy-view', profileId, vacancyId] as const,
  staff: (profileId: string) => ['staff', profileId] as const,
  team: (profileId: string) => ['team', profileId] as const,
  referrals: (profileId: string) => ['referrals', profileId] as const,
  earnings: (profileId: string) => ['earnings', profileId] as const,
  agreement: (profileId: string) => ['agreement', profileId] as const,
};

// ------------------------------------------------------------ wire → app

const STATUS: Record<string, VacancyStatus> = {
  open: 'open',
  filled: 'filled',
  closed: 'closed',
  cancelled: 'closed',
  paused: 'closed',
  awaiting_confirmation: 'awaiting_otp',
  draft: 'being_checked',
  pending_tl_check: 'being_checked',
};
const vacancyStatus = (s: unknown): VacancyStatus => STATUS[String(s ?? 'open')] ?? 'open';
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const period = (v: unknown): SalaryPeriod => (v === 'daily' ? 'daily' : 'monthly');

export function toInterview(iv: any): BusinessInterview {
  return {
    id: String(iv.id),
    vacancyCode: iv.vacancyCode ?? null,
    trade: iv.trade ?? '',
    startsAt: iv.startsAt,
    endsAt: iv.endsAt ?? iv.startsAt,
    resultOpensAt: iv.resultOpensAt ?? iv.endsAt ?? iv.startsAt,
    state: ['waiting_for_candidate', 'upcoming', 'result_due', 'result_sent'].includes(iv.state) ? iv.state : 'upcoming',
    result: iv.result ?? null,
    resultReason: iv.resultReason ?? null,
    canAskTimeChange: iv.canAskTimeChange === true,
    timeChangeRequested: iv.timeChangeRequested === true,
    candidate: {
      firstName: iv.candidate?.firstName ?? '',
      age: iv.candidate?.age ?? null,
      trade: iv.candidate?.trade ?? null,
      yearsExperience: iv.candidate?.yearsExperience ?? iv.candidate?.years ?? null,
      languages: iv.candidate?.languages ?? [],
      photoUrl: iv.candidate?.photoUrl ?? null,
    },
  };
}

export function toHiring(w: any): HiringAnswer {
  return {
    vacancies: (w?.vacancies ?? []).map(
      (v: any): HiringVacancy => ({
        id: String(v.id),
        code: v.code ?? null,
        trade: v.trade ?? '',
        role: str(v.role),
        openings: num(v.openings) ?? 0,
        filled: num(v.filled) ?? 0,
        salaryMinPaise: num(v.salaryMinPaise),
        salaryMaxPaise: num(v.salaryMaxPaise),
        salaryPeriod: period(v.salaryPeriod),
        status: vacancyStatus(v.status),
        startDate: str(v.startDate)?.slice(0, 10) ?? null,
        counts: { shown: num(v.counts?.shown) ?? 0, interviews: num(v.counts?.interviews) ?? 0, selected: num(v.counts?.selected) ?? 0, joined: num(v.counts?.joined) ?? 0 },
      }),
    ),
    interviewsToday: num(w?.interviewsToday) ?? 0,
    staffUnderGuarantee: num(w?.staffUnderGuarantee) ?? 0,
  };
}

export function toVacancyView(w: any): VacancyView {
  const shift = w.shift ?? {};
  const stage = (s: unknown): PipelineStage => (PIPELINE_STAGES.includes(s as PipelineStage) ? (s as PipelineStage) : 'shown');
  return {
    id: String(w.id),
    code: w.code ?? null,
    trade: w.trade ?? '',
    role: str(w.role),
    openings: num(w.openings) ?? 0,
    filled: num(w.filled) ?? 0,
    experienceYears: num(w.experienceYears ?? w.experience),
    salaryMinPaise: num(w.salaryMinPaise),
    salaryMaxPaise: num(w.salaryMaxPaise),
    salaryPeriod: period(w.salaryPeriod),
    shiftId: str(w.shiftId ?? shift.id),
    shiftName: str(w.shiftName ?? shift.name),
    shiftStart: str(w.shiftStart ?? shift.startTime),
    shiftEnd: str(w.shiftEnd ?? shift.endTime),
    startDate: str(w.startDate)?.slice(0, 10) ?? null,
    description: str(w.description),
    status: vacancyStatus(w.status),
    legalMinimumPaise: num(w.legalMinimumPaise),
    canEdit: w.canEdit === true,
    canClose: w.canClose === true,
    canConfirm: w.canConfirm === undefined ? w.canEdit === true : w.canConfirm === true,
    pipeline: (w.pipeline ?? []).map(
      (p: any, i: number): PipelineItem => ({
        key: String(p.interview?.id ?? p.id ?? `${p.candidate?.firstName ?? 'c'}-${i}`),
        candidate: {
          firstName: p.candidate?.firstName ?? '',
          age: num(p.candidate?.age),
          trade: str(p.candidate?.trade),
          years: num(p.candidate?.years ?? p.candidate?.yearsExperience),
          languages: p.candidate?.languages ?? [],
          photoUrl: str(p.candidate?.photoUrl),
        },
        shownAt: str(p.shownAt),
        stage: stage(p.stage),
        interview: p.interview
          ? { id: String(p.interview.id), startsAt: p.interview.startsAt, state: p.interview.state ?? '', result: p.interview.result ?? null, reason: p.interview.reason ?? null }
          : null,
        placement: p.placement ? { joinedOn: str(p.placement.joinedOn)?.slice(0, 10) ?? null, salaryPaise: num(p.placement.salaryPaise) } : null,
      }),
    ),
    upcoming: (w.interviews?.upcoming ?? []).map(toInterview),
    past: (w.interviews?.past ?? []).map(toInterview),
  };
}

export function toStaff(w: any): StaffMember[] {
  const rows: any[] = Array.isArray(w) ? w : (w?.staff ?? []);
  return rows.map((s) => ({
    placementId: String(s.placementId),
    placementCode: str(s.placementCode),
    firstName: s.firstName ?? '',
    trade: s.trade ?? '',
    vacancyCode: s.vacancyCode ?? null,
    joinedOn: str(s.joinedOn)?.slice(0, 10) ?? null,
    joiningOn: str(s.joiningOn)?.slice(0, 10) ?? null,
    salaryPaise: num(s.salaryPaise),
    state: s.state ?? '',
    guarantee: s.guarantee && s.guarantee.ended !== true
      ? {
          plan: s.guarantee.plan === 'guarantee' ? 'guarantee' : 'starter',
          day: num(s.guarantee.day),
          of: num(s.guarantee.of) ?? 60,
          endsOn: str(s.guarantee.endsOn)?.slice(0, 10) ?? null,
          replacementsLeft: num(s.guarantee.replacementsLeft),
        }
      : null,
    guaranteeEnded: s.guarantee?.ended === true,
    canReportLeft: s.canReportLeft === true,
    claim: toClaim(s.claim),
  }));
}

/** The staff item's claim (null or absent → null; a claim without a state is not shown). */
export function toClaim(c: any): StaffClaim | null {
  if (!c || typeof c !== 'object' || !str(c.state)) return null;
  return { state: String(c.state), reportedAt: str(c.reportedAt), decisionDueAt: str(c.decisionDueAt), replacementDueAt: str(c.replacementDueAt) };
}

/** GET …/agreement → the signed agreement (missing numbers stay null: the app then leaves that point out). */
export function toAgreement(w: any): BusinessAgreement | null {
  if (!w || typeof w !== 'object') return null;
  const s = w.summary ?? {};
  return {
    signedAt: str(w.signedAt),
    version: str(w.version),
    summary: {
      firstHireFeePaise: num(s.firstHireFeePaise),
      placementFeePercent: num(s.placementFeePercent),
      gstPercent: num(s.gstPercent),
      guaranteeDays: num(s.guaranteeDays),
      freeReplacements: num(s.freeReplacements),
      replacementRefundDays: num(s.replacementRefundDays),
      claimReportDays: num(s.claimReportDays),
      bypassMonths: num(s.bypassMonths),
      bypassPenaltyPercent: num(s.bypassPenaltyPercent),
    },
    signedCopyUrl: str(w.signedCopyUrl),
  };
}

export function toTeam(w: any): TeamMember[] {
  const rows: any[] = Array.isArray(w) ? w : (w?.members ?? w?.team ?? []);
  return rows.map((m) => ({
    profileId: String(m.profileId),
    firstName: m.firstName ?? '',
    role: m.role ?? '',
    branchName: str(m.branchName),
    since: str(m.since),
    isMe: m.isMe === true,
    canRemove: m.canRemove === undefined ? m.isMe !== true && m.role !== 'owner' : m.canRemove === true,
  }));
}

const REF_STAGES: ReferralStage[] = ['lead_sent', 'registered', 'paid', 'interview', 'joined', 'not_joined'];
const MONEY_STATUS = (s: unknown): EarningStatus => (s === 'paid' ? 'paid' : s === 'approved' ? 'approved' : s === 'failed' ? 'failed' : 'due');

export function toReferrals(w: any): ReferralTrack[] {
  const rows: any[] = Array.isArray(w) ? w : (w?.referrals ?? []);
  return rows.map((r) => ({
    id: String(r.id),
    firstName: r.firstName ?? '',
    kind: r.kind === 'business' ? 'business' : r.kind === 'lead' ? 'lead' : 'job_seeker',
    referredAt: str(r.referredAt),
    stage: REF_STAGES.includes(r.stage) ? r.stage : 'registered',
    next: str(r.next),
    earning: r.earning
      ? { amountPaise: num(r.earning.amountPaise) ?? 0, status: MONEY_STATUS(r.earning.status), paidAt: str(r.earning.paidAt), referenceLast4: str(r.earning.referenceLast4) }
      : null,
  }));
}

export function toEarnings(w: any): EarningsAnswer {
  return {
    duePaise: num(w?.duePaise) ?? 0,
    approvedPaise: num(w?.approvedPaise) ?? 0,
    failedPaise: num(w?.failedPaise) ?? 0,
    paidThisYearPaise: num(w?.paidThisYearPaise) ?? 0,
    lines: (w?.lines ?? []).map(
      (l: any): EarningsLine => ({
        firstName: l.firstName ?? '',
        joinedOn: str(l.joinedOn)?.slice(0, 10) ?? null,
        amountPaise: num(l.amountPaise) ?? 0,
        status: MONEY_STATUS(l.status),
        paidAt: str(l.paidAt),
        referenceLast4: str(l.referenceLast4),
      }),
    ),
    payoutDetails: w?.payoutDetails && typeof w.payoutDetails.masked === 'string' ? { type: w.payoutDetails.type === 'bank' ? 'bank' : 'upi', masked: w.payoutDetails.masked } : null,
    changePendingUntil: str(w?.changePendingUntil),
    changeCancellable: w?.changeCancellable === true,
  };
}

/** The body of PATCH /vacancies/:id: only what changed, in the contract's names. */
export function vacancyEditBody(c: VacancyEdit): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (c.openings !== undefined) body.openings = c.openings;
  if (c.salaryMinPaise !== undefined) body.salaryMinPaise = c.salaryMinPaise;
  if (c.salaryMaxPaise !== undefined) body.salaryMaxPaise = c.salaryMaxPaise;
  if (c.salaryPeriod !== undefined) body.salaryPeriod = c.salaryPeriod;
  if (c.shiftId !== undefined) body.shiftId = c.shiftId;
  if (c.startDate !== undefined) body.startDate = c.startDate;
  if (c.experienceYears !== undefined) body.experienceYears = c.experienceYears;
  if (c.description !== undefined) body.description = c.description;
  if (c.ownerToldMinimumWage !== undefined) body.ownerToldMinimumWage = c.ownerToldMinimumWage;
  return body;
}

// ------------------------------------------------------------ live

export function liveBusinessPartnerApi(ctx: {
  api: ApiClient;
  profilePath: (profileId: string) => string;
  verifyStepUp: (purpose: string, requestId: string, code: string) => Promise<unknown>;
}): BusinessPartnerApi {
  const { api, profilePath } = ctx;
  const enc = encodeURIComponent;
  const vacancyPath = (p: string, v: string) => `${profilePath(p)}/vacancies/${enc(v)}`;
  return {
    hiring: async (p) => toHiring(await api.get(`${profilePath(p)}/hiring`)),
    vacancyView: async (p, v) => toVacancyView(await api.get(vacancyPath(p, v))),
    editVacancy: async (p, v, changes) => toVacancyView(await api.patch(vacancyPath(p, v), vacancyEditBody(changes))),
    confirmVacancyEdit: async (p, v, { otp, ownerToldMinimumWage }) => {
      if (otp) await ctx.verifyStepUp('confirm_vacancy', otp.requestId, otp.code);
      return toVacancyView(await api.post(`${vacancyPath(p, v)}/confirm`, { ownerToldMinimumWage }));
    },
    closeVacancy: async (p, v, { reason, note }) =>
      toVacancyView(await api.post(`${vacancyPath(p, v)}/close`, { reason, ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}) })),
    staff: async (p) => toStaff(await api.get(`${profilePath(p)}/staff`)),
    team: async (p) => toTeam(await api.get(`${profilePath(p)}/team`)),
    removeTeamMember: async (p, m) => {
      await api.delete(`${profilePath(p)}/team/${enc(m)}`);
    },
    referrals: async (p) => toReferrals(await api.get(`${profilePath(p)}/referrals`)),
    earnings: async (p) => toEarnings(await api.get(`${profilePath(p)}/earnings`)),
    agreement: async (p) => {
      try {
        return toAgreement(await api.get(`${profilePath(p)}/agreement`));
      } catch (e) {
        // Not signed yet (or an older server without the route): the screen says so.
        if ((e as { status?: number } | null)?.status === 404) return null;
        throw e;
      }
    },
  };
}

// ------------------------------------------------------------ pretend data

interface MockCtx {
  wait: <T>(value: T | (() => T)) => Promise<T>;
  fail: (status: number, code: string, message: string, extra?: object) => ApiError;
  checkOtp: (otp: OtpProof) => void;
  home: (profileId: string) => ProfileHome | undefined;
  myProfileId: () => string | null;
  /** The business profile's role on this account ('owner' unless the account says otherwise). */
  businessRole: (profileId: string) => string;
}

const dayKey = (offsetDays: number) => new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
const at = (offsetDays: number, hour: number) => {
  const d = new Date(`${dayKey(offsetDays)}T00:00:00+05:30`);
  return new Date(d.getTime() + hour * 3_600_000).toISOString();
};

function mockInterview(id: string, firstName: string, startsAt: string, over: Partial<BusinessInterview> = {}): BusinessInterview {
  const ends = new Date(new Date(startsAt).getTime() + 3_600_000).toISOString();
  return {
    id,
    vacancyCode: 'VC-00101',
    trade: 'Cook',
    startsAt,
    endsAt: ends,
    resultOpensAt: ends,
    state: 'upcoming',
    result: null,
    resultReason: null,
    canAskTimeChange: true,
    timeChangeRequested: false,
    candidate: { firstName, age: 27, trade: 'Cook', yearsExperience: 4, languages: ['Kannada', 'Hindi'], photoUrl: null },
    ...over,
  };
}

/**
 * Pretend business and partner data: one or two vacancies with a full pipeline, two staff, a manager
 * on the team; a partner with four people at different steps. Edits and closes stay for the session.
 */
export function mockBusinessPartnerApi(ctx: MockCtx): BusinessPartnerApi {
  const vacancies: Record<string, VacancyView[]> = {};
  const teams: Record<string, TeamMember[]> = {};

  const business = (p: string): BusinessHome => {
    const home = ctx.home(p);
    if (!home || home.kind !== 'business') throw ctx.fail(400, 'PROFILE_KIND_MISMATCH', 'Not a business');
    return home;
  };
  const partner = (p: string): ReferralHome => {
    const home = ctx.home(p);
    if (!home || home.kind !== 'referral_partner') throw ctx.fail(400, 'PROFILE_KIND_MISMATCH', 'Not a referral partner');
    return home;
  };

  const seed = (p: string): VacancyView[] => {
    if (vacancies[p]) return vacancies[p];
    const home = business(p);
    const fromHome = home.vacancies.filter((v) => v.status !== 'draft');
    const base = fromHome.length > 0 ? fromHome.map((v) => ({ code: v.code, trade: v.trade, openings: v.openings ?? 1, min: v.salaryMinPaise ?? 2_400_000, max: v.salaryMaxPaise ?? 2_600_000, status: v.status })) : [{ code: 'VC-00101', trade: 'Cook', openings: 2, min: 2_400_000, max: 2_600_000, status: 'open' as VacancyStatus }];
    vacancies[p] = base.map((b, i) => ({
      id: `vac-${i + 1}`,
      code: b.code ?? `VC-0010${i + 1}`,
      trade: b.trade || 'Cook',
      role: null,
      openings: b.openings,
      filled: i === 0 ? 1 : 0,
      experienceYears: 1,
      salaryMinPaise: b.min,
      salaryMaxPaise: b.max,
      salaryPeriod: 'monthly',
      shiftId: 'sh-day',
      shiftName: 'Day',
      shiftStart: '09:00',
      shiftEnd: '18:00',
      startDate: dayKey(3),
      description: null,
      status: b.status,
      legalMinimumPaise: 2_340_000,
      canEdit: ctx.businessRole(p) === 'owner',
      canConfirm: ctx.businessRole(p) === 'owner',
      canClose: ctx.businessRole(p) === 'owner',
      pipeline:
        i === 0
          ? [
              { key: 'pl-1', candidate: { firstName: 'Ravi', age: 27, trade: 'Cook', years: 4, languages: ['Kannada', 'Hindi'], photoUrl: null }, shownAt: at(-12, 10), stage: 'joined', interview: { id: 'iv-old-1', startsAt: at(-10, 11), state: 'result_sent', result: 'selected', reason: null }, placement: { joinedOn: dayKey(-8), salaryPaise: 2_000_000 } },
              { key: 'pl-2', candidate: { firstName: 'Suma', age: 31, trade: 'Cook', years: 6, languages: ['Kannada'], photoUrl: null }, shownAt: at(-2, 10), stage: 'interview_booked', interview: { id: 'iv-up-1', startsAt: at(1, 11), state: 'upcoming', result: null, reason: null }, placement: null },
              { key: 'pl-3', candidate: { firstName: 'Anil', age: 24, trade: 'Cook', years: 2, languages: ['Hindi'], photoUrl: null }, shownAt: at(-6, 10), stage: 'not_selected', interview: { id: 'iv-old-2', startsAt: at(-5, 15), state: 'result_sent', result: 'not_selected', reason: 'experience' }, placement: null },
              { key: 'pl-4', candidate: { firstName: 'Kiran', age: 29, trade: 'Cook', years: 3, languages: ['Telugu', 'Kannada'], photoUrl: null }, shownAt: at(-1, 10), stage: 'shown', interview: null, placement: null },
            ]
          : [],
      upcoming: i === 0 ? [mockInterview('iv-up-1', 'Suma', at(1, 11))] : [],
      past:
        i === 0
          ? [
              mockInterview('iv-old-2', 'Anil', at(-5, 15), { state: 'result_sent', result: 'not_selected', resultReason: 'experience', canAskTimeChange: false }),
              mockInterview('iv-old-1', 'Ravi', at(-10, 11), { state: 'result_sent', result: 'selected', canAskTimeChange: false }),
            ]
          : [],
    }));
    return vacancies[p];
  };
  const find = (p: string, v: string) => {
    const row = seed(p).find((x) => x.id === v || x.code === v);
    if (!row) throw ctx.fail(404, 'PROFILE_NOT_FOUND', 'Vacancy not found');
    return row;
  };
  const owner = (p: string) => {
    business(p);
    if (ctx.businessRole(p) !== 'owner') throw ctx.fail(403, 'NOT_ALLOWED', 'Only the owner can do this');
  };
  const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

  return {
    hiring: (p) =>
      ctx.wait(() => {
        const list = seed(p);
        return {
          vacancies: list.map((v) => ({
            id: v.id,
            code: v.code,
            trade: v.trade,
            role: v.role,
            openings: v.openings,
            filled: v.filled,
            salaryMinPaise: v.salaryMinPaise,
            salaryMaxPaise: v.salaryMaxPaise,
            salaryPeriod: v.salaryPeriod,
            status: v.status,
            startDate: v.startDate,
            counts: {
              shown: v.pipeline.length,
              interviews: v.upcoming.length + v.past.length,
              selected: v.pipeline.filter((x) => ['selected', 'fee_paid', 'joined'].includes(x.stage)).length,
              joined: v.pipeline.filter((x) => x.stage === 'joined').length,
            },
          })),
          interviewsToday: 0,
          staffUnderGuarantee: 1,
        };
      }),
    vacancyView: (p, v) => ctx.wait(() => copy(find(p, v))),
    editVacancy: (p, v, c) =>
      ctx.wait(() => {
        owner(p);
        const row = find(p, v);
        if (row.status === 'closed' || row.status === 'filled') throw ctx.fail(409, 'NOT_ALLOWED', 'A closed vacancy cannot be changed');
        if (c.openings !== undefined) row.openings = c.openings;
        if (c.salaryMinPaise !== undefined) row.salaryMinPaise = c.salaryMinPaise;
        if (c.salaryMaxPaise !== undefined) row.salaryMaxPaise = c.salaryMaxPaise;
        if (c.salaryPeriod !== undefined) row.salaryPeriod = c.salaryPeriod;
        if (c.shiftId !== undefined) row.shiftId = c.shiftId;
        if (c.startDate !== undefined) row.startDate = c.startDate;
        if (c.experienceYears !== undefined) row.experienceYears = c.experienceYears;
        if (c.description !== undefined) row.description = c.description || null;
        row.status = 'awaiting_otp';
        return copy(row);
      }),
    confirmVacancyEdit: (p, v, { otp, ownerToldMinimumWage }) =>
      ctx.wait(() => {
        owner(p);
        if (otp) ctx.checkOtp(otp);
        const row = find(p, v);
        if (row.status !== 'awaiting_otp') throw ctx.fail(409, 'NOT_ALLOWED', 'Nothing to confirm');
        const monthly = (row.salaryMinPaise ?? 0) * (row.salaryPeriod === 'daily' ? 26 : 1);
        if (row.legalMinimumPaise && monthly < row.legalMinimumPaise && !ownerToldMinimumWage) {
          throw ctx.fail(409, 'BELOW_MINIMUM_WAGE_TICK_REQUIRED', 'Tick the legal minimum first', { legalMinimumPaise: row.legalMinimumPaise });
        }
        row.status = 'open';
        return copy(row);
      }),
    closeVacancy: (p, v, { reason }) =>
      ctx.wait(() => {
        owner(p);
        const row = find(p, v);
        if (row.pipeline.some((x) => x.stage === 'selected')) throw ctx.fail(409, 'NOT_ALLOWED', 'A selected candidate is waiting for the fee or the joining day');
        if (!CLOSE_REASONS.includes(reason)) throw ctx.fail(400, 'VALIDATION_FAILED', 'reason', { field: 'reason' });
        row.status = 'closed';
        row.canEdit = false;
        row.canClose = false;
        row.upcoming = [];
        return copy(row);
      }),
    staff: (p) =>
      ctx.wait(() => {
        business(p);
        const base = { placementCode: null, joiningOn: null, guaranteeEnded: false, claim: null };
        return [
          { ...base, placementId: 'pl-mock-1', placementCode: 'PL-00101', firstName: 'Ravi', trade: 'Cook', vacancyCode: 'VC-00101', joinedOn: dayKey(-8), salaryPaise: 2_000_000, state: 'working', guarantee: { plan: 'guarantee', day: 9, of: 60, endsOn: dayKey(51), replacementsLeft: 2 }, canReportLeft: true },
          { ...base, placementId: 'pl-mock-2', placementCode: 'PL-00095', firstName: 'Meena', trade: 'Cleaner', vacancyCode: 'VC-00095', joinedOn: dayKey(-75), salaryPaise: 1_500_000, state: 'completed', guarantee: null, guaranteeEnded: true, canReportLeft: false },
        ] satisfies StaffMember[];
      }),
    team: (p) =>
      ctx.wait(() => {
        business(p);
        const me = ctx.myProfileId() ?? p;
        teams[p] ??= [
          { profileId: me, firstName: 'You', role: 'owner', branchName: null, since: at(-30, 10), isMe: true, canRemove: false },
          { profileId: 'p-team-2', firstName: 'Prakash', role: 'manager', branchName: null, since: at(-12, 10), isMe: false, canRemove: true },
          { profileId: 'p-team-3', firstName: 'Lakshmi', role: 'supervisor', branchName: 'Jayanagar', since: at(-3, 10), isMe: false, canRemove: true },
        ];
        return copy(teams[p]);
      }),
    removeTeamMember: (p, m) =>
      ctx.wait(() => {
        owner(p);
        const list = teams[p] ?? [];
        const row = list.find((x) => x.profileId === m);
        if (!row) throw ctx.fail(404, 'PROFILE_NOT_FOUND', 'Not on the team');
        if (row.isMe || row.role === 'owner') throw ctx.fail(409, 'NOT_ALLOWED', 'The owner cannot be removed');
        teams[p] = list.filter((x) => x.profileId !== m);
      }),
    referrals: (p) =>
      ctx.wait(() => {
        const home = partner(p);
        const reward = home.money.rewardPaise || 15_000;
        const fromHome: ReferralTrack[] = home.referrals.map((r) => ({
          id: r.id,
          firstName: r.firstName,
          kind: 'job_seeker',
          referredAt: r.referredOn,
          stage: r.stage === 'closed' ? 'not_joined' : r.stage,
          next: null,
          earning: null,
        }));
        if (fromHome.length > 0) return fromHome;
        return [
          { id: 'r-1', firstName: 'Ravi', kind: 'job_seeker', referredAt: at(-20, 10), stage: 'joined', next: null, earning: { amountPaise: reward, status: 'paid', paidAt: at(-2, 12), referenceLast4: '4821' } },
          { id: 'r-2', firstName: 'Suma', kind: 'job_seeker', referredAt: at(-9, 10), stage: 'interview', next: 'interview_booked', earning: null },
          { id: 'r-3', firstName: 'Anil', kind: 'job_seeker', referredAt: at(-4, 10), stage: 'registered', next: 'waiting_for_payment', earning: null },
          { id: 'r-4', firstName: 'Kiran', kind: 'lead', referredAt: at(-1, 10), stage: 'lead_sent', next: null, earning: null },
          { id: 'r-5', firstName: 'Mohan', kind: 'job_seeker', referredAt: at(-40, 10), stage: 'not_joined', next: null, earning: null },
        ] satisfies ReferralTrack[];
      }),
    earnings: (p) =>
      ctx.wait(() => {
        const home = partner(p);
        const reward = home.money.rewardPaise || 15_000;
        const fromHome = home.money.payouts.map((l): EarningsLine => ({ firstName: l.firstName ?? '', joinedOn: null, amountPaise: l.amountPaise, status: l.status, paidAt: l.paidOn, referenceLast4: l.upiRef ? l.upiRef.slice(-4) : null }));
        const lines = fromHome.length > 0 ? fromHome : [{ firstName: 'Ravi', joinedOn: dayKey(-8), amountPaise: reward, status: 'paid' as const, paidAt: at(-2, 12), referenceLast4: '4821' }];
        const sum = (s: EarningsLine['status']) => lines.filter((l) => l.status === s).reduce((a, l) => a + l.amountPaise, 0);
        return {
          duePaise: sum('due'),
          approvedPaise: sum('approved'),
          failedPaise: sum('failed'),
          paidThisYearPaise: sum('paid'),
          lines,
          payoutDetails: home.steps.upi === 'done' || fromHome.length === 0 ? { type: 'upi', masked: 'ra••••@okaxis' } : null,
          changePendingUntil: null,
        } satisfies EarningsAnswer;
      }),
    agreement: (p) =>
      ctx.wait(() => {
        const home = business(p);
        if (home.tracker.agreement !== 'signed') return null;
        // Pretend numbers for local development only (the real ones are frozen with the signed text).
        return {
          signedAt: at(-4, 11),
          version: '1.4',
          summary: { firstHireFeePaise: 49_900, placementFeePercent: 15, gstPercent: 0, guaranteeDays: 60, freeReplacements: 2, replacementRefundDays: 15, claimReportDays: 7, bypassMonths: 12, bypassPenaltyPercent: 50 },
          signedCopyUrl: null,
        } satisfies BusinessAgreement;
      }),
  };
}
