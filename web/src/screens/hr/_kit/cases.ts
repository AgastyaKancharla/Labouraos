/** The shapes of GET /hr/discipline and GET /hr/grievances (HR cases, plan PR 25-26). Short job-only text; no salary, no phone number. */
export interface CasePerson {
  id: string;
  code: string;
  name: string;
  role: string;
}

export interface CaseOption {
  key: string;
  label: string;
}

export type DisciplineStep = 'reply' | 'hearing' | 'decision' | 'appeal' | 'appeal_decision' | 'close';

export interface DisciplineCase {
  id: string;
  staff: CasePerson | null;
  category: string;
  categoryLabel: string;
  summary: string;
  raisedBy: CasePerson | null;
  status: 'show_cause' | 'replied' | 'hearing_set' | 'decided' | 'appealed' | 'closed';
  showCauseIssuedAt: string;
  replyDueAt: string;
  replyAt: string | null;
  replySummary: string | null;
  replyOverdue: boolean;
  hearingAt: string | null;
  hearingBy: CasePerson | null;
  decision: string | null;
  decidedBy: CasePerson | null;
  decidedAt: string | null;
  decisionNote: string | null;
  appealAt: string | null;
  appealDecision: string | null;
  appealDecidedAt: string | null;
  closedAt: string | null;
  openSteps: DisciplineStep[];
}

export interface DisciplineList {
  total: number;
  rows: DisciplineCase[];
  categories: CaseOption[];
  decisions: string[];
}

export interface Grievance {
  id: string;
  raisedBy: CasePerson | null;
  about: CasePerson | null;
  category: string;
  categoryLabel: string;
  summary: string;
  owner: CasePerson | null;
  dueAt: string;
  overdue: boolean;
  status: 'open' | 'in_progress' | 'closed';
  outcome: string | null;
  outcomeNote: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface GrievanceList {
  total: number;
  rows: Grievance[];
  categories: CaseOption[];
  outcomes: string[];
}

export const DISCIPLINE_STATUS_NAME: Record<DisciplineCase['status'], string> = {
  show_cause: 'Waiting for reply',
  replied: 'Replied',
  hearing_set: 'Hearing set',
  decided: 'Decided',
  appealed: 'Appealed',
  closed: 'Closed',
};

export const DECISION_NAME: Record<string, string> = {
  no_action: 'No action',
  warning: 'Warning',
  final_warning: 'Final warning',
  suspension: 'Suspension',
  termination: 'Termination (CEO only)',
};

export const APPEAL_NAME: Record<string, string> = { upheld: 'Decision stands', reduced: 'Decision reduced', set_aside: 'Decision set aside' };

export const GRIEVANCE_STATUS_NAME: Record<Grievance['status'], string> = { open: 'Open', in_progress: 'Being handled', closed: 'Closed' };

export const OUTCOME_NAME: Record<string, string> = { resolved: 'Resolved', upheld: 'Upheld', not_upheld: 'Not upheld', withdrawn: 'Withdrawn' };
