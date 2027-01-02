/**
 * The business profile's data: a copy of the server's contract (src/modules/profile-business/profile.types.ts, PR P2,
 * with dates as the strings they arrive as): change both together.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';

export const businessProfileKey = (id: string) => ['profile', 'business', id] as const;

export function useBusinessProfile(id: string) {
  return useQuery({ queryKey: businessProfileKey(id), queryFn: () => api.get<BusinessProfile>(`/profiles/businesses/${encodeURIComponent(id)}`), refetchInterval: 30_000 });
}

/** The existing PATCH /businesses/:id (only the fields it allows); the server audits it and refuses who may not. */
export function useSaveBusiness(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.patch(`/businesses/${encodeURIComponent(id)}`, patch),
    onSuccess: () => void qc.invalidateQueries(),
  });
}

export type StepState = 'done' | 'waiting' | 'blocked' | 'none';
export type ListTab = 'needs' | 'waiting' | 'on_track';
export type VacancyBucket = 'ready' | 'agreement_not_signed' | 'owner_not_confirmed' | 'waiting_check' | 'on_hold';
export type VacancyStuck = 'suspended' | 'paused' | 'agreement_not_signed' | 'draft' | 'owner_not_confirmed' | 'waiting_check';
export interface PoolCount { total: number; paid: number }
export type Blocker = string | null;
export interface NowLine { code: string; vacancyId: string | null; trade: string | null; count: number | null }
export interface Promise499 {
  state: 'running' | 'selected' | 'kept_turned_down' | 'refund_due' | 'refunded';
  paidAt: string;
  recordedByHand: boolean;
  day: number;
  of: number;
  daysLeft: number;
  deadline: string;
  turnDowns: number;
  turnDownLimit: number;
}

export interface Person {
  id: string;
  name: string;
  active: boolean;
}

export type LinkStateName = 'not_sent' | 'waiting' | 'done' | 'expired' | 'not_needed';
export type LinkButtonName = 'send' | 'resend' | 'send_again' | 'none';

export interface BusinessLink {
  kind: 'agreement' | 'first_fee' | 'selection' | 'guarantee_upgrade';
  state: LinkStateName;
  button: LinkButtonName;
  sentAt: string | null;
  sentBy: string | null;
  channel: string | null;
  openedAt: string | null;
  finishedAt: string | null;
  /** A selection fee not paid by its due time. */
  late: boolean;
  placementId: string | null;
  placementCode: string | null;
  /** From the pay-links rule: may it be sent now, why not, and the numbers it may go to. */
  canSend: boolean;
  reason: string | null;
  toNumbers: Array<{ key: string; label: string; last4: string }>;
  amountPaise?: number;
}

export interface VacancyStep {
  key: 'confirmed' | 'fits' | 'offered' | 'interview' | 'selected' | 'fee_paid' | 'joined';
  state: StepState;
  at: string | null;
  count: number | null;
}

export interface VacancyPlacement {
  id: string;
  code: string;
  status: string;
  jobSeeker: { id: string; code: string; name: string };
  paid: boolean;
  joiningDate: string | null;
  joinedDate: string | null;
}

export interface ProfileVacancy {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  headcount: number;
  filled: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  status: string;
  createdAt: string;
  state: VacancyBucket | 'filled';
  stuck: VacancyStuck[];
  /** The booking rule's own answer: null = candidates may be shown and interviews booked today. */
  accessBlocker: string | null;
  paidFor: { state: string; covered: number; openings: number };
  jobSeekers: PoolCount;
  steps: VacancyStep[];
  interviews: Array<{ id: string; status: string; result: string | null; slotStartsAt: string; jobSeeker: { id: string; code: string; name: string } }>;
  placements: VacancyPlacement[];
}

export interface DoNow {
  code:
    | 'book_interviews' | 'ask_to_pay' | 'find_people' | 'assign_account_agent' | 'resend_agreement' | 'send_first_fee' | 'resend_first_fee'
    | 'confirm_vacancy' | 'add_vacancy' | 'reply_to_chat';
  level: 'now' | 'next';
  vacancyId: string | null;
  trade: string | null;
  count: number | null;
  by: string | null;
}

export interface BusinessProfile {
  showsMoney: boolean;
  header: {
    id: string;
    code: string;
    name: string;
    verificationStatus: string | null;
    verified: boolean;
    ready: boolean;
    paused: boolean;
    suspended: boolean;
    banned: boolean;
    tab: ListTab;
    now: NowLine;
    chips: Array<{ key: 'agreement' | 'first_fee' | 'vacancies_confirmed' | 'interview' | 'selected' | 'fee_paid' | 'joined'; state: StepState; count: number | null }>;
    registeredAt: string;
    registeredBy: Person | null;
    activeSince: string | null;
  };
  contact: {
    phone: string;
    whatsappPhone: string | null;
    personName: string | null;
    personRole: string | null;
    ownerName: string | null;
    language: string | null;
    accountAgent: Person | null;
    addedBy: Person | null;
    otherNumbers: number;
    doNotCall: boolean;
    wrongNumber: boolean;
  };
  about: {
    legalName: string | null;
    type: string | null;
    typeOther: string | null;
    sizeBand: string | null;
    employeeCount: number | null;
    address: string | null;
    area: string | null;
    pincode: string | null;
    minimumWageZone: number;
    gstNumber: string | null;
    fssaiNumber: string | null;
    openingTime: string | null;
    closingTime: string | null;
    workingDays: string[];
    visited: boolean;
    heardFrom: string | null;
    leadChannel: string | null;
  };
  plan: {
    plan: 'starter' | 'guarantee' | 'full_at_selection';
    vacancies: number;
    people: number;
    firstHireFeePaise?: number;
    feePercent?: number;
    gstPercent?: number;
    noBypassMonths: number;
    noBypassPercent?: number;
    /** Missing until the server is updated. */
    askedOnChat?: { work: string; people: number | null; salaryPaise: number | null; salaryPeriod: string | null } | null;
  };
  promise15: (Promise499 & { blocker: Blocker; autoRefund: boolean }) | null;
  doNow: DoNow[];
  links: BusinessLink[];
  vacancies: ProfileVacancy[];
  placed: Array<{
    placementId: string;
    code: string;
    jobSeeker: { id: string; code: string; name: string };
    trade: string;
    status: string;
    joinedDate: string;
    hasGuarantee: boolean;
    guaranteeDaysLeft: number | null;
    replacementsUsed: number;
    replacementsMax: number;
  }>;
  payments: Array<{ id: string; code: string; type: string; state: 'received' | 'waiting' | 'failed'; at: string; placementId: string | null; amountPaise?: number }>;
  refunds: { asked: number; paidBack: number };
  agreement: {
    version: string;
    signedAt: string;
    signedName: string;
    signedRole: string | null;
    proofMethod: string | null;
    noBypassMonths: number;
    feePercent?: number;
    gstPercent?: number;
    noBypassPercent?: number;
    /** "View signed copy" (/legal/acceptance-text/:id): Manager and CEO only. */
    acceptanceId?: string | null;
  } | null;
  idAndProofs: { gstSaved: boolean; fssaiSaved: boolean; ownerIdResult: string | null; businessProof: string | null; addressResult: string | null };
  fieldVisits: {
    visits: Array<{ id: string; at: string; by: string | null; outcome: string | null; spokeTo: string | null; purpose: string | null }>;
    asked: Array<{ id: string; status: string; purpose: string; requestedFor: string | null; assignedTo: string | null }>;
  };
  reach: { lastReachedAt: string | null; lastWroteAt: string | null; waitingChats: number; triesSinceReached: number };
}
