/**
 * The job seeker profile's data. Everything from "ProfileStepState" down is a copy of the server's contract
 * (src/modules/profile-job-seeker/profile.types.ts, PR P1): change both together.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';

export const profileKey = (id: string) => ['profile', 'job_seeker', id] as const;
const path = (id: string) => `/profiles/job-seekers/${encodeURIComponent(id)}`;

export function useJobSeekerProfile(id: string) {
  return useQuery({ queryKey: profileKey(id), queryFn: () => api.get<JobSeekerProfile>(path(id)), refetchInterval: 30_000 });
}

/** Saved at once, no approval: the answer is the new profile. */
export function useSaveDetails(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: JobSeekerDetailsPatch) => api.patch<JobSeekerProfile>(`${path(id)}/details`, patch),
    onSuccess: (profile) => {
      qc.setQueryData(profileKey(id), profile);
      void qc.invalidateQueries();
    },
  });
}

/** After anything that changes the person (a send, a hit, a payment note): read everything again. */
export function useRefreshProfile() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries();
}

export type ProfileStepState = 'done' | 'waiting' | 'failed' | 'todo' | 'not_needed';

export interface ProfilePerson {
  id: string;
  code: string;
  name: string;
}

export interface ProfileStageDot {
  key: 'consent' | 'first_payment' | 'match' | 'interview' | 'selected' | 'balance' | 'joined';
  state: 'done' | 'blocked' | 'todo';
}

export interface ProfileHeader {
  name: string;
  code: string;
  status: string;
  /** "Active", "Forfeited (3 hits)", "Paid, waiting for ID" ... */
  statusLabel: string;
  hasPhoto: boolean;
  hasAppAccount: boolean;
  /** The seven dots, in order. */
  stage: ProfileStageDot[];
  registeredAt: string;
  registeredBy: ProfilePerson | null;
  /** When the 30 days started; null while unpaid or waiting for the ID check. */
  activeSince: string | null;
  /** The 30-day promise; null before the 30 days start. */
  promise: { day: number; ofDays: number; endsAt: string; refundStillPossible: boolean } | null;
}

/** When the viewer may press "Approve refund". Null: nothing to approve, or the server would refuse this viewer. */
export interface ProfileRefundButton {
  /** rules: the day-30 refund is due. goodwill: outside the rules, CEO only, send `goodwill: true` with a reason. */
  mode: 'rules' | 'goodwill';
  amountPaise: number;
}

export interface ProfileContact {
  phone: string;
  whatsappPhone: string | null;
  sameNumberOnWhatsApp: boolean;
  languages: string[];
  bestTime: { from: string; to: string };
  handledBy: ProfilePerson | null;
  chat: { id: string | null; with: string | null; readable: boolean } | null;
  extraNumbers: number;
  maxExtraNumbers: number;
  doNotCall: boolean;
  wrongNumber: boolean;
  /** Null: nothing has been sent or received on WhatsApp yet. */
  whatsappWorks: boolean | null;
}

export interface ProfileWants {
  trades: Array<{ trade: string; yearsExperience: number; isPrimary: boolean }>;
  minSalary: number;
  maxSalary: number;
  salaryPeriod: string | null;
  shiftPreference: string | null;
  jobType: string | null;
  locality: string | null;
  pincode: string | null;
  travelDistanceKm: number | null;
  preferredLocalities: string[];
  preferredAreaKm?: Record<string, number>;
  anywhereInCity?: boolean;
  jobNeeds?: string[];
  availableFrom: string | null;
}

export interface ProfileAbout {
  dateOfBirth: string | null;
  age: number | null;
  gender: string | null;
  lastEmployer: string | null;
  lastRole: string | null;
  lastSalaryPaise: number | null;
  currentlyWorking: boolean | null;
  educationLevel: string | null;
  keySkills: string[];
  heardFrom: string | null;
  referredBy: ProfilePerson | null;
  /** The last file the person sent in a chat the viewer may read. */
  fileInChat: { at: string; chatId: string } | null;
  /** The newest note an agent wrote with a call or chat outcome. */
  note: { text: string; by: string | null; at: string } | null;
}

export interface ProfileDoNow {
  key: 'reply_chat' | 'add_areas' | 'find_business' | 'finish_registration';
  label: string;
  since: string | null;
  /** finish_registration only: the step, and the existing send buttons (profile-stuck). */
  step?: string;
  actions?: string[];
}

export type ProfileLinkKind = 'consent' | 'first' | 'full' | 'balance';
export type ProfileLinkState = 'not_sent' | 'waiting' | 'done' | 'expired' | 'not_needed';
export type ProfileLinkButton = 'send' | 'resend' | 'send_again' | 'none';

export interface ProfileLinkRow {
  kind: ProfileLinkKind;
  state: ProfileLinkState;
  button: ProfileLinkButton;
  /** Why the button cannot be pressed: do_not_call, wrong_number, waiting_for_trade, under_18. */
  canSend: boolean;
  reason: string | null;
  sent: { at: string; by: string | null; channel: string | null; delivery: string | null } | null;
  /** Null also for a UPI request sent without a link page (opening it is not recorded). */
  opened: { at: string } | null;
  finished: { at: string } | null;
  /** The newest "Copy" of this link (sends nothing). */
  copied: { at: string; by: string | null } | null;
  /** Consent row only. */
  consentGiven?: { given: number; of: number };
  toNumbers: Array<{ key: string; label: string; last4: string }>;
  /** Not for a Manager; not on the consent row. */
  amountPaise?: number;
}

export interface ProfilePayment {
  id: string;
  code: string;
  kind: 'first' | 'full' | 'balance' | 'refund' | 'other';
  state: 'received' | 'waiting' | 'failed';
  at: string;
  utrLast4: string | null;
  confirmedBy: string | null;
  /** CEO only. */
  amountPaise?: number;
}

export interface ProfileConsent {
  items: Array<{ purpose: string; given: boolean; at: string | null }>;
  given: number;
  of: number;
  at: string | null;
  method: string | null;
  noticeVersion: string | null;
  signedPhoneLast4: string | null;
  termsVersion: string | null;
  termsAcceptedAt: string | null;
  idCheck: 'verified' | 'pending' | 'failed' | 'none';
  /** Manager and CEO only: GET /legal/acceptance-text/:id ("View signed copy"). */
  acceptanceId: string | null;
}

export interface ProfileReach {
  lastReached: { at: string; durationSec: number | null } | null;
  lastWroteAt: string | null;
  /** Outgoing calls nobody answered since the person was last reached. */
  triesSince: number;
  /** Messages with no staff reply after them; `text` is empty when the chat is not the viewer's to read. */
  waitingCount: number;
  waiting: Array<{ id: string; at: string; text: string }>;
  /** The last calls, newest first: the "Which call" list of Add hit. */
  recentCalls: Array<{ id: string; at: string; answered: boolean; by: string | null }>;
}

export interface ProfileMatching {
  /** Vacancies that fit today. Null when the person is not in the Matches pool for this viewer (closed, placed, banned). */
  matches: number | null;
  offers: number;
  interviews: number;
  openVacancies: number;
}

export interface ProfileInterviewStep {
  key: 'offered' | 'reply' | 'interview' | 'result' | 'balance' | 'joining_date' | 'joined';
  state: ProfileStepState;
  at: string | null;
  by: string | null;
  /** A code word for the screen: yes, no, no_reply, at_shop, walk_in, phone, in_shop_call, selected, not_selected, candidate_no_show, cancelled. */
  detail: string | null;
}

export interface ProfileInterview {
  id: string;
  code: string;
  status: string;
  vacancy: { id: string; code: string; trade: string; salaryMinPaise: number | null; salaryMaxPaise: number | null };
  business: { id: string; code: string; name: string; locality: string | null };
  selectedSalaryPaise?: number | null;
  steps: ProfileInterviewStep[];
  placement: { id: string; code: string; status: string; joiningDate: string | null; joinedDate: string | null } | null;
}

export interface ProfileHit {
  id: string;
  reason: string;
  note: string | null;
  manual: boolean;
  recordedAt: string;
  recordedByName: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  /** From an earlier guarantee: shown, but it no longer counts. */
  supersededAt: string | null;
  canUndo: boolean;
}

export interface JobSeekerProfile {
  id: string;
  code: string;
  viewer: { role: string; seesPrices: boolean; canEdit: boolean };
  header: ProfileHeader;
  refundButton: ProfileRefundButton | null;
  contact: ProfileContact;
  wants: ProfileWants;
  about: ProfileAbout;
  doNow: ProfileDoNow[];
  links: ProfileLinkRow[];
  payments: ProfilePayment[];
  refunds: number;
  proofs: number;
  consent: ProfileConsent;
  reach: ProfileReach;
  matching: ProfileMatching;
  interviews: ProfileInterview[];
  hits: { count: number; maxHits: number; list: ProfileHit[] };
}

/**
 * PATCH body. Send only what changed. Money is paise. Dates are YYYY-MM-DD. The phone number is NOT here (it keeps its own
 * OTP route). `note` is kept with the change in the audit log. Saved at once, no approval; the answer is the new profile.
 */
export interface JobSeekerDetailsPatch {
  name?: string;
  dateOfBirth?: string;
  gender?: string;
  languages?: string[];
  /** 1 to 3, the first is the main one. */
  trades?: Array<{ trade: string; yearsExperience: number }>;
  minSalary?: number;
  maxSalary?: number;
  salaryPeriod?: 'monthly' | 'daily';
  shiftPreference?: string;
  jobType?: string;
  locality?: string;
  pincode?: string;
  latitude?: number;
  longitude?: number;
  travelDistanceKm?: number;
  /** Up to 3, names from the Area list. */
  preferredLocalities?: string[];
  preferredAreaKm?: Record<string, number>;
  anywhereInCity?: boolean;
  availableFrom?: string | null;
  lastEmployer?: string | null;
  lastRole?: string | null;
  lastSalaryPaise?: number | null;
  currentlyWorking?: boolean | null;
  educationLevel?: string | null;
  keySkills?: string[];
  preferredCallWindowStart?: string;
  preferredCallWindowEnd?: string;
  note?: string;
}
