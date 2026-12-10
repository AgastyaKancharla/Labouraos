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
  reasonCategory: string | null;
  phoneLast4: string | null;
  consentGiven: boolean;
  deleteAfter: string | null;
  joinedStaffId: string | null;
  createdAt: string;
}

export interface HrRoundRow {
  id: string;
  candidateId: string;
  kind: string;
  interviewerStaffId: string;
  scheduledAt: string;
  result: string | null;
  scores: Record<string, number> | null;
  reasonCategory: string | null;
  note: string | null;
  decidedAt: string | null;
}

export type HrCandidateDetail = HrCandidateRow & { rounds: HrRoundRow[] };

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
