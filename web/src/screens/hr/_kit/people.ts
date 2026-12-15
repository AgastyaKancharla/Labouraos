/** The shapes of GET /hr/people and GET /hr/people/:id (HR wave 1d). Nothing here is a salary, a customer or a full PAN. */
export interface HrPersonRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  isIntern: boolean;
  joinedOn: string | null;
  joiningFile: { required: number; done: number };
}

export interface HrPeopleResponse {
  total: number;
  rows: HrPersonRow[];
}

export interface HrChecklistItem {
  key: string;
  label: string;
  group: 'identity' | 'education' | 'statutory' | 'agreements';
  source: 'document' | 'profile';
  required: boolean;
  hasExpiry: boolean;
  /** A short line shown where the paper is uploaded (the PF forms: cover the Aadhaar number). */
  hint?: string | null;
  state: 'done' | 'missing' | 'rejected' | 'not_needed';
  status: string | null;
  note: string | null;
  expiresOn: string | null;
  checkedAt: string | null;
  /** The scan or photo itself (never its storage path). Absent on the profile rows. */
  hasFile?: boolean;
  fileName?: string | null;
  fileUploadedAt?: string | null;
}

export interface HrProfile {
  legalName: string | null;
  dateOfBirth: string | null;
  designation: string | null;
  employmentType: string | null;
  probationEndsOn: string | null;
  confirmedOn: string | null;
  noticeDays: number | null;
  uan: string | null;
  uanKycDone: boolean;
  /** Call agents only: job_seeker or business. */
  callTrack?: string | null;
  esiNumber: string | null;
  esiRegisteredOn: string | null;
  dlExpiry: string | null;
  pan: { set: boolean; last4: string | null };
  address: { set: boolean };
  emergencyContact: { set: boolean; phoneLast4: string | null };
  // Pre-joining details (15 Dec 2026). The personal ones are only "set"; "Show" opens one at a time.
  gender?: string | null;
  fatherSpouseName?: { set: boolean };
  personalEmail?: { set: boolean; masked: string | null };
  permanentAddress?: { set: boolean; sameAsCurrent: boolean };
  educationLevel?: string | null;
  educationYear?: number | null;
  /** The last monthly pay is in each line for the CEO only. */
  previousJobs?: PreviousJob[];
  previousUan?: string | null;
  pfNominees?: { set: boolean; count: number };
  gratuityNominees?: { set: boolean; count: number };
  esiFamily?: { set: boolean; count: number };
  taxRegime?: string | null;
}

export interface PreviousJob {
  company: string;
  role: string;
  from: string;
  to: string;
  lastMonthlyPayPaise?: number | null;
}
export interface Nominee {
  name: string;
  relation: string;
  dateOfBirth: string;
  sharePercent?: number;
}

export interface HrPersonResponse {
  /** The joiner request that made this person's record (for "New temporary password"); null when they did not come through New joiners. */
  joiner?: { id: string; waitingForFirstSignIn: boolean } | null;
  staff: { id: string; code: string; name: string; role: string; status: string; email: string | null; city: string; isIntern: boolean; joinedOn: string | null; reportsToName: string | null; teamLeadName: string | null };
  profile: HrProfile;
  /** Whether she declared menstrual leave (never when by whom or why; HR and the CEO only). */
  menstrualLeave?: { declared: boolean; declaredAt: string | null };
  /** What the "1 month from joining" and "30 days" buttons fill in (owner decision 11 Dec 2026). */
  defaults?: { probationEndsOn: string | null; noticeDays: number };
  joiningFile: { items: HrChecklistItem[]; requiredCount: number; requiredDone: number };
}

// BUG-HR-04: every HR-managed role belongs here, including one with no joining-file column of its own
// (quality_auditor) — this list feeds the People screen's Role filter.
export const ROLE_NAME: Record<string, string> = {
  manager: 'Manager',
  team_lead: 'Team lead',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  quality_auditor: 'Quality auditor',
};

export const STATUS_NAME: Record<string, string> = {
  active: 'Working',
  pending_invite: 'Not signed in yet',
  deactivated: 'Left',
};

/** GET /hr/people/:id/checklist/:list (HR wave 3). No salary and no file path. */
export type HrChecklistListKey = 'onboarding' | 'exit';

export interface HrChecklistStep {
  key: string;
  label: string;
  help: string | null;
  kind: 'auto' | 'manual';
  required: boolean;
  allowNotNeeded: boolean;
  needsDate: boolean;
  state: 'done' | 'open' | 'not_needed';
  note: string | null;
  onDate: string | null;
  dueOn: string | null;
  /** Days to the due date (negative when late); absent for a step without a due date. */
  daysLeft?: number | null;
  late: boolean;
  doneAt: string | null;
  detail: string | null;
}

export interface HrChecklist {
  list: HrChecklistListKey;
  started: boolean;
  lastWorkingOn: string | null;
  steps: HrChecklistStep[];
  requiredCount: number;
  requiredDone: number;
  openCount: number;
  lateCount: number;
  complete: boolean;
}

/** GET /hr/checklists?list=onboarding|exit */
export interface HrBoardRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: string | null;
  lastWorkingOn: string | null;
  required: number;
  done: number;
  open: number;
  late: number;
  lateKeys: string[];
  next: { label: string; dueOn: string | null; late: boolean } | null;
}

export interface HrBoardResponse {
  list: HrChecklistListKey;
  total: number;
  rows: HrBoardRow[];
}

/** GET /hr/exits and GET /hr/exits/:id (HR wave 4). The settlement is a status and a due date: never an amount. */
export type HrSettlementStatus = 'not_started' | 'prepared' | 'approved' | 'paid';

export interface HrExit {
  id: string;
  staff: { id: string; code: string; name: string; role: string; status: string };
  reasonCategory: string;
  resignedOn: string | null;
  noticeDays: number;
  lastWorkingDay: string;
  noticeOutcome: string;
  status: 'in_progress' | 'settled' | 'closed';
  interview: { answers: Record<string, number>; comment: string | null } | null;
  rehireMark: 'eligible' | 'not_eligible' | 'review' | null;
  settledOn: string | null;
  closedOn: string | null;
  settlement: { status: HrSettlementStatus; dueOn: string; late: boolean };
  lettersDueOn: string;
  checklist: { required: number; done: number; late: number } | null;
  checklistPath: string;
  interviewQuestions?: { key: string; label: string }[];
}

export interface HrExitsResponse {
  total: number;
  rows: HrExit[];
}

export const EXIT_REASON_NAME: Record<string, string> = {
  resignation: 'Resignation',
  end_of_probation: 'End of probation',
  termination: 'Termination',
  absconding: 'Absconding',
  other: 'Other',
};

export const NOTICE_OUTCOME_NAME: Record<string, string> = {
  served: 'Notice served',
  shortened: 'Notice shortened by the company',
  pay_in_lieu: 'Pay in lieu of notice',
};

export const REHIRE_NAME: Record<string, string> = {
  eligible: 'Eligible to rehire',
  not_eligible: 'Not eligible',
  review: 'Ask the CEO first',
};

export const SETTLEMENT_NAME: Record<HrSettlementStatus, string> = {
  not_started: 'Not started',
  prepared: 'Prepared',
  approved: 'Approved',
  paid: 'Paid',
};
