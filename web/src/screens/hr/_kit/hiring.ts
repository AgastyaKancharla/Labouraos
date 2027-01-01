/** Shapes and labels of the hiring pipeline (HR wave 4): GET /hr/hiring/... The CEO alone sees pay ranges. */
export interface HrOpeningRow {
  id: string;
  role: string;
  teamLeadId: string | null;
  headcount: number;
  neededBy: string | null;
  status: 'requested' | 'approved' | 'filled' | 'closed';
  salaryRangeSet: boolean;
  salaryMinPaise?: number | null;
  salaryMaxPaise?: number | null;
  note: string | null;
  joined: number;
  createdAt: string;
}

export interface HrCandidateRow {
  id: string;
  openingId: string | null;
  name: string;
  role: string;
  source: string;
  stage: string;
  /** Call agents only: which interview kit applies. */
  track?: string | null;
  reasonCategory: string | null;
  phoneLast4: string | null;
  phone?: string | null;
  consentGiven: boolean;
  deleteAfter: string | null;
  joinedStaffId: string | null;
  /** Candidates who accepted the offer: a login for the same name and role already exists (made elsewhere, not linked). */
  possibleLogin?: { id: string; code: string } | null;
  createdAt: string;
}

/** POST /hr/hiring/candidates/phone-check: people already added with the same mobile number on the same opening. */
export interface HrPhoneMatch {
  id: string;
  name: string;
  stage: string;
}

/** The server accepts a 10-digit Indian mobile, with or without +91, spaces or dashes (hr-hiring.service.ts). */
export function mobileDigits(value: string): string | null {
  const typed = value.replace(/[\s-]/g, '');
  const withCode = /^\+?91(\d{10})$/.exec(typed);
  const digits = withCode ? withCode[1] : typed;
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export interface HrRoundRow {
  id: string;
  candidateId: string;
  kind: string;
  kitKey?: string | null;
  roundNo?: number | null;
  interviewerStaffId: string;
  scheduledAt: string;
  result: string | null;
  scores: Record<string, number> | null;
  reasonCategory: string | null;
  note: string | null;
  decidedAt: string | null;
}

/** One round of the candidate's role kit with its state (GET /hr/hiring/candidates/:id, `kit`). */
export interface HrKitRoundState {
  roundNo: number;
  kind: string;
  title: string;
  interviewerRoles: string[];
  status: 'not_scheduled' | 'scheduled' | 'go' | 'no_go' | 'hold';
  roundId: string | null;
  interviewerStaffId: string | null;
  scheduledAt: string | null;
  averagePercent: number | null;
}

export interface HrKitBlock {
  key: string;
  title: string;
  track: string | null;
  rounds: HrKitRoundState[];
  averagePercent: number | null;
  allGo: boolean;
}

export type HrCandidateDetail = HrCandidateRow & { rounds: HrRoundRow[]; kit?: HrKitBlock | null };

/** GET /hr/hiring/kits: the questions with what a 5 and a 1 look like. */
export interface KitQuestionDef {
  key: string;
  text: string;
  good: string;
  poor: string;
}
export interface KitRoundDef {
  roundNo: number;
  kind: string;
  title: string;
  interviewerRoles: string[];
  questions: KitQuestionDef[];
}
export interface KitDef {
  key: string;
  role: string;
  track: string | null;
  title: string;
  rounds: KitRoundDef[];
}
export interface KitsResponse {
  kits: KitDef[];
  noteMin: number;
  noteMax: number;
}

export const CALL_TRACK_NAME: Record<string, string> = { job_seeker: 'Job seeker calls (Supply Hunter)', business: 'Business calls (Inbound B2B + Matchmaker)' };

export const KIT_STATUS_NAME: Record<string, string> = { not_scheduled: 'Not scheduled', scheduled: 'Scheduled', go: 'Go', no_go: 'No go', hold: 'Hold' };

/** A kit round's average as a whole percentage of the best possible total (the same sum the server does). */
export function kitRoundPercent(questionCount: number, scores: Record<string, number>): number {
  const total = Object.values(scores).reduce((sum, n) => sum + n, 0);
  return questionCount ? Math.round((total / (questionCount * 5)) * 100) : 0;
}

export const HIRING_ROLE_NAME: Record<string, string> = {
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  team_lead: 'Team lead',
  manager: 'Manager',
  finance: 'Finance',
  hr: 'HR',
};

export const SOURCE_NAME: Record<string, string> = { walk_in: 'Walk-in', job_site: 'Job site', referral: 'Staff referral', agency: 'Agency', other: 'Other' };

export const STAGE_NAME: Record<string, string> = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  selected: 'Selected',
  offer_sent: 'Offer sent',
  offer_accepted: 'Offer accepted',
  joined: 'Joined',
  rejected: 'Rejected',
  withdrawn: 'Withdrew',
};

/** The same moves the server allows (src/modules/hr-hiring/hiring-rules.ts). */
export const STAGE_MOVES: Record<string, string[]> = {
  applied: ['screening', 'interview', 'rejected', 'withdrawn'],
  screening: ['interview', 'rejected', 'withdrawn'],
  interview: ['selected', 'rejected', 'withdrawn'],
  selected: ['offer_sent', 'rejected', 'withdrawn'],
  offer_sent: ['offer_accepted', 'rejected', 'withdrawn'],
  offer_accepted: ['joined', 'withdrawn'],
  joined: [],
  rejected: [],
  withdrawn: [],
};

/**
 * Stages the "Move to" list never offers. A candidate becomes Joined only when HR makes the login on New joiners
 * (the server marks the candidate joined by itself, `hr-joiners.service.ts`); the server's own "joined" move
 * (which needs a pasted staff id) stays for the API but is not a button.
 */
export const STAGES_NOT_PICKED_BY_HAND: readonly string[] = ['joined'];

/** The moves HR can pick in the "Move to" list for a candidate at `stage`. */
export function pickableMoves(stage: string): string[] {
  return (STAGE_MOVES[stage] ?? []).filter((s) => !STAGES_NOT_PICKED_BY_HAND.includes(s));
}

/** Stages that ask for a reason (the server asks for `reasonCategory` on exactly these two). */
export const STAGES_NEEDING_REASON: readonly string[] = ['rejected', 'withdrawn'];

export const REASON_NAME: Record<string, string> = {
  not_suitable_skills: 'Skills not suitable',
  not_suitable_communication: 'Communication not suitable',
  not_suitable_attitude: 'Attitude not suitable',
  salary_expectation: 'Salary expectation',
  distance_or_shift: 'Distance or shift',
  no_show: 'Did not turn up',
  took_another_job: 'Took another job',
  documents_problem: 'Documents problem',
  role_filled: 'Role filled',
  other: 'Other',
};

export const KIND_NAME: Record<string, string> = { screen: 'Phone screen', voice: 'Voice round', mock_call: 'Mock call', field_roleplay: 'Field role-play', manager: 'Manager round', ceo: 'CEO round' };

export const QUESTION_NAME: Record<string, string> = { communication: 'Communication', role_understanding: 'Understands the role', attitude: 'Attitude', reliability: 'Reliability', problem_solving: 'Problem solving' };

export const OPENING_STATUS_NAME: Record<string, string> = { requested: 'Waiting for the CEO', approved: 'Open', filled: 'Filled', closed: 'Closed' };

/** What the State column shows. An approved request whose people have all joined reads "Filled" (display only: the stored status is untouched). */
export function openingStatusName(r: Pick<HrOpeningRow, 'status' | 'joined' | 'headcount'>): string {
  if (r.status === 'approved' && r.headcount > 0 && r.joined >= r.headcount) return OPENING_STATUS_NAME.filled;
  return OPENING_STATUS_NAME[r.status];
}

/** GET /hr/hiring/interviewers: everyone who can be chosen as an interviewer (the CEO included). */
export interface HrInterviewersResponse {
  rows: { id: string; code: string; name: string; role: string }[];
}
