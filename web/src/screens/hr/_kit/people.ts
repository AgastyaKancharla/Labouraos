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
  group: 'identity' | 'education' | 'agreements';
  source: 'document' | 'profile';
  required: boolean;
  hasExpiry: boolean;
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
  esiNumber: string | null;
  esiRegisteredOn: string | null;
  dlExpiry: string | null;
  pan: { set: boolean; last4: string | null };
  address: { set: boolean };
  emergencyContact: { set: boolean; phoneLast4: string | null };
}

export interface HrPersonResponse {
  staff: { id: string; code: string; name: string; role: string; status: string; email: string | null; city: string; isIntern: boolean; joinedOn: string | null; reportsToName: string | null; teamLeadName: string | null };
  profile: HrProfile;
  joiningFile: { items: HrChecklistItem[]; requiredCount: number; requiredDone: number };
}

export const ROLE_NAME: Record<string, string> = {
  manager: 'Manager',
  team_lead: 'Team lead',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agent',
  field_agent: 'Field agent',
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
