import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import type { ScriptTerms } from './scripts';
import type { PartlyVerified } from '../../shared/PartlyVerifiedBox';

/** Shapes of the reads in src/modules/screens-call-registration and the existing endpoints these screens use. */
export interface Area {
  name: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

export interface Trade {
  /** 29 Nov: the "usually earns" hint range, never below the legal minimum (salaryMin/Max stay the market figures). */
  hintMinPaise?: number;
  hintMaxPaise?: number;
  id: string;
  name: string;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  minimumWageLevel: string;
  /** The legal minimum for the business's zone when `useTrades(businessId)` names one, else Zone 1 (rev 193). */
  legalMinimumPaise: number;
  /** The zone `legalMinimumPaise` is for (1, 2 or 3). */
  zone?: number;
  /** All three zones' figures for this trade's level. */
  legalMinimumPaiseByZone?: Record<'1' | '2' | '3', number>;
  /** Owner, 20 Dec 2026: Bengaluru pay for a fresher and an experienced person, a tip, other names. */
  category?: string | null;
  collar?: 'blue' | 'grey';
  fresherMinPaise?: number | null;
  fresherMaxPaise?: number | null;
  experiencedMinPaise?: number | null;
  experiencedMaxPaise?: number | null;
  experiencedFromYears?: number;
  alsoCalled?: string[];
  payTip?: string | null;
}

/**
 * The trade picker's options (owner, 20 Dec 2026): typing "cleaner" finds Housekeeping, because each trade carries the
 * other names people use for it. The label stays the trade's own name.
 */
export function tradePickerOptions(trades: readonly Trade[] | undefined): { value: string; label: string; keywords?: string }[] {
  return (trades ?? []).map((tr) => ({ value: tr.name, label: tr.name, keywords: (tr.alsoCalled ?? []).join(', ') || undefined }));
}

export type StepState = 'done' | 'in_progress' | 'stuck' | 'not_started' | 'confirming';

export interface Step {
  state: StepState;
  time?: string | null;
  reason?: string | null;
  /** ID check only (4 Dec 2026): a genuine Aadhaar whose name differs, waiting for the Team Lead. */
  partlyVerified?: PartlyVerified | null;
  /** Owner, 21 Dec 2026: false on the selfie and ID check of a consent-only link (absent = true). */
  required?: boolean;
}

export interface JobSeekerStatus {
  id: string;
  code: string;
  name: string;
  age: number | null;
  gender: string | null;
  phone: string;
  phoneVerifiedAt: string | null;
  locality: string | null;
  travelDistanceKm: number | null;
  preferredLocalities?: string[];
  preferredAreaKm?: Record<string, number>;
  anywhereInCity?: boolean;
  shiftPreference: string | null;
  salaryPeriod: string | null;
  minSalary?: number;
  maxSalary?: number;
  trades: { trade: string; yearsExperience: number; isPrimary: boolean; listed: boolean }[];
  status: string;
  /** Rev 211: paid_waiting_id — paid, the ID check has not passed (not active, the 30 days have not started). */
  stage: 'registered' | 'in_progress' | 'paid_waiting_id' | 'active';
  /** Rev 211 order: consent → selfie → payment → id_check. */
  nextStep: 'consent' | 'selfie' | 'payment' | 'id_check' | 'complete';
  steps: { phone: Step; consent: Step; selfie: Step; idCheck: Step; payment: Step };
  /** Owner, 21 Dec 2026: false when his latest link is a call-centre link and the CEO switch is off: consent (and the ₹499) only. Absent = true. */
  selfieIdRequired?: boolean;
  consent: { requiredGiven: number; requiredTotal: number; promotions: boolean };
  registrationLinkExpiresAt: string | null;
  /** Owner, 20 Dec 2026: the latest link he was sent, and whether he opened it. */
  latestLink?: { kind: 'registration' | 'payment' | 'full'; sentAt: string; openedAt: string | null; lastSeenAt: string | null; expiresAt: string; live: boolean } | null;
  /** How long a payment-only link works (Settings). */
  paymentOnlyLinkMinutes?: number;
  paymentOnlyLink: { payerPhone: string | null; relation: string | null; sentAt: string; expiresAt: string; live: boolean; used: boolean } | null;
  paymentConfirmedAt: string | null;
  paymentReceivedAt: string | null;
  /** 3 Dec: he has paid, so agents can't edit (same rule as the profile's editLocked); a Team Lead corrects. */
  editLocked?: boolean;
  /** Rev 211: when the 30 days started (paid and ID passed). */
  guaranteeStartsAt?: string | null;
  guaranteeEndsAt: string | null;
}

export interface SignedConsent {
  jobSeekerId: string;
  code: string;
  name: string;
  signed: boolean;
  purposes?: { purpose: string; required: boolean; given: boolean; grantedAt: string | null; withdrawnAt: string | null }[];
  givenAt?: string;
  otpPhone?: string;
  otpVerifiedAt?: string | null;
  language?: string;
  noticeVersion?: string;
  explainedOnCall?: { staffName: string | null; at: string | null; recorded: boolean } | null;
}

export interface ExistingRecord {
  type: 'job_seeker' | 'business' | 'referral';
  id: string;
  code: string;
  name: string;
  registeredAt: string;
  registeredBy: string | null;
}

export interface BusinessHit {
  id: string;
  code: string;
  name: string;
  locality: string | null;
  verificationStatus: string | null;
  canShowCandidates: boolean;
  contactName: string | null;
  contactRole: string | null;
  branches: { id: string; name: string; locality: string | null }[];
  /** 22 Nov: a business partner's area, pincode and pin come from the business (CA15). */
  pincode?: string | null;
  hasPin?: boolean;
}

export interface BusinessStatus {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  contactRole: string | null;
  contactLanguage: string | null;
  phone: string;
  verificationStatus: string;
  paused: boolean;
  steps: {
    phone: Step;
    agreement: Step & { signedName?: string; expiresAt?: string | null };
    visit: Step & { suggestedStaffName?: string | null; assignedStaffName?: string | null };
    teamLeadApproval: Step;
    verified: Step;
    /** 25 Nov (rev 211–212): the automatic check after signing (absent on older servers). */
    autoCheck?: Step & { smallBusiness?: boolean };
  };
  /** 25 Nov: a household keeps the visit; every other business is checked automatically. */
  household?: boolean;
  /** 27 Dec 2026: a warning only; absent on an older server, null for households and home businesses. */
  googleListing?: 'matched' | 'not_picked' | 'name_differs' | null;
  draftVacancies: {
    id: string;
    code: string;
    trade: string;
    headcount: number;
    salaryMinPaise?: number | null;
    salaryMaxPaise?: number | null;
    salaryPeriod: string | null;
    startDate: string | null;
    status: string;
  }[];
}

export interface ReferralHeader {
  id: string;
  code: string;
  name: string;
  phone: string;
  phoneVerifiedAt: string | null;
  type: string;
  language: string | null;
  registrationLink: { sentAt: string; expiresAt: string; live: boolean } | null;
}

export interface ReferralStatus {
  referralId: string;
  steps: { terms: Step; selfie: Step; id: Step; upi: Step };
  currentStep: string;
}

export const qk = {
  options: ['screens-call-registration', 'options'] as const,
  trades: ['trades'] as const,
  jobSeeker: (id: string) => ['job-seekers', id, 'registration-screen'] as const,
  signedConsent: (id: string) => ['job-seekers', id, 'signed-consent'] as const,
  business: (id: string) => ['businesses', id, 'registration-screen'] as const,
  referral: (id: string) => ['referrals', id, 'registration-screen'] as const,
  referralStatus: (id: string) => ['referrals', id, 'registration-status'] as const,
};

/**
 * Owner, 18 Dec 2026: "if any area is missing, they can just click on Add and that area will be added directly."
 * Adds the typed area (POST /areas/quick), puts it on this screen's list at once and returns its listed name.
 */
export function useAddArea() {
  const queryClient = useQueryClient();
  return async (name: string, pincode?: string): Promise<Area> => {
    const added = await api.post<Area>('/areas/quick', { name, ...(pincode && /^\d{6}$/.test(pincode) ? { pincode } : {}) });
    queryClient.setQueryData<{ city: string; areas: Area[] } | undefined>(qk.options, (old) =>
      old && !old.areas.some((a) => a.name.toLowerCase() === added.name.toLowerCase())
        ? { ...old, areas: [...old.areas, added].sort((a, b) => a.name.localeCompare(b.name)) }
        : old,
    );
    void queryClient.invalidateQueries({ queryKey: qk.options });
    return added;
  };
}

export function useFormOptions() {
  return useQuery({
    queryKey: qk.options,
    queryFn: () => api.get<{ city: string; areas: Area[]; areaAutoFillMaxMeters?: number; scriptTerms?: ScriptTerms }>('/screens/call-registration/options'),
    // Short, so a change in Settings reaches the scripts the agent reads out.
    staleTime: 5 * 60_000,
  });
}

/** Fees, percentages and periods for the read-aloud scripts, from Settings (null while loading). */
export function useScriptTerms(): ScriptTerms | null {
  return useFormOptions().data?.scriptTerms ?? null;
}

/**
 * The trade list. With a business, each trade's `legalMinimumPaise` is the
 * figure for that business's minimum wage zone (rev 193); without one (a
 * business not saved yet) it is Zone 1's, the default when unsure — the
 * server checks the real zone when the vacancy is saved.
 */
export function useTrades(businessId?: string | null) {
  return useQuery({
    queryKey: [...qk.trades, businessId ?? 'zone-1'],
    queryFn: () => api.get<Trade[]>('/trades', businessId ? { query: { businessId } } : undefined),
    staleTime: 10 * 60_000,
  });
}

export function lookupRecord(code: string) {
  return api.get<ExistingRecord>(`/screens/call-registration/records/${encodeURIComponent(code)}`);
}

/** Reads a field the API put next to the message of a 4xx (e.g. existingBusinessCode). */
export function errorDetail(err: unknown, key: string): unknown {
  if (!isApiError(err) || !err.details || typeof err.details !== 'object') return undefined;
  return (err.details as Record<string, unknown>)[key];
}

/** The first trade whose name matches, ignoring case and spaces. */
export function findTrade(trades: readonly Trade[] | undefined, name: string): Trade | undefined {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return trades?.find((t) => t.name.trim().toLowerCase().replace(/\s+/g, ' ') === key);
}

/** "2026-11-16" → "2026-11-16T00:00:00.000Z" for Prisma date columns. */
export function dateKeyToIso(key: string): string {
  return `${key}T00:00:00.000Z`;
}

/** CA08b/c/f step panel; polls every 5 s until the registration is complete. */
export function useJobSeekerStatus(id: string) {
  return useQuery({
    queryKey: qk.jobSeeker(id),
    queryFn: () => api.get<JobSeekerStatus>(`/screens/call-registration/job-seekers/${encodeURIComponent(id)}`),
    refetchInterval: (query) => (query.state.data?.stage === 'active' ? false : 5000),
    enabled: Boolean(id),
  });
}
