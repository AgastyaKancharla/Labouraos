/**
 * The answer of GET /profiles/businesses/:id, the one-page business profile (prototype Business, 28 Dec 2026).
 * Codes and numbers only: the screens own the words. Money: a Manager gets no `…Paise` key and no fee percentage; agents
 * and Team Leads get one link's price, never a total; payment amounts and totals are the CEO's only.
 */
import type { PayLinkButton } from '../pay-links/pay-links.service';
import type { Blocker, ListTab, NowLine, PoolCount, Promise499, StepState, VacancyBucket, VacancyStuck } from '../business-list/business.rules';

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
  sentAt: Date | null;
  sentBy: string | null;
  channel: string | null;
  openedAt: Date | null;
  finishedAt: Date | null;
  /** A selection fee not paid by its due time. */
  late: boolean;
  placementId: string | null;
  placementCode: string | null;
  /** From the pay-links rule: may it be sent now, why not, and the numbers it may go to. */
  canSend: boolean;
  reason: string | null;
  toNumbers: PayLinkButton['toNumbers'];
  amountPaise?: number;
}

export interface VacancyStep {
  key: 'confirmed' | 'fits' | 'offered' | 'interview' | 'selected' | 'fee_paid' | 'joined';
  state: StepState;
  at: Date | null;
  count: number | null;
}

export interface VacancyPlacement {
  id: string;
  code: string;
  status: string;
  jobSeeker: { id: string; code: string; name: string };
  paid: boolean;
  joiningDate: Date | null;
  joinedDate: Date | null;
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
  createdAt: Date;
  state: VacancyBucket | 'filled';
  stuck: VacancyStuck[];
  /** The booking rule's own answer: null = candidates may be shown and interviews booked today. */
  accessBlocker: string | null;
  paidFor: { state: string; covered: number; openings: number };
  jobSeekers: PoolCount;
  steps: VacancyStep[];
  interviews: Array<{ id: string; status: string; result: string | null; slotStartsAt: Date; jobSeeker: { id: string; code: string; name: string } }>;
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
    registeredAt: Date;
    registeredBy: Person | null;
    activeSince: Date | null;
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
    /** No vacancy is saved: what the business told Inyora it needs, so it can be added (owner, 31 Dec 2026). */
    askedOnChat: { work: string; people: number | null; salaryPaise: number | null; salaryPeriod: string | null } | null;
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
    joinedDate: Date;
    hasGuarantee: boolean;
    guaranteeDaysLeft: number | null;
    replacementsUsed: number;
    replacementsMax: number;
  }>;
  payments: Array<{ id: string; code: string; type: string; state: 'received' | 'waiting' | 'failed'; at: Date; placementId: string | null; amountPaise?: number }>;
  refunds: { asked: number; paidBack: number };
  agreement: {
    version: string;
    signedAt: Date;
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
    visits: Array<{ id: string; at: Date; by: string | null; outcome: string | null; spokeTo: string | null; purpose: string | null }>;
    asked: Array<{ id: string; status: string; purpose: string; requestedFor: Date | null; assignedTo: string | null }>;
  };
  reach: { lastReachedAt: Date | null; lastWroteAt: Date | null; waitingChats: number; triesSinceReached: number };
}
