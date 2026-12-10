/** Shapes and labels of training and certification: GET /hr/training/... */
export interface HrCourseRow {
  id: string;
  key: string;
  title: string;
  summary: string | null;
  kind: 'orientation' | 'compliance' | 'skill';
  roles: string[];
  validForMonths: number | null;
  passMarkPercent: number | null;
  active: boolean;
}

export interface HrTrainingRecordRow {
  id: string;
  staffId: string;
  staffName: string | null;
  staffCode: string | null;
  role: string | null;
  courseId: string;
  course: string | null;
  assignedOn: string | null;
  dueOn: string | null;
  completedOn: string | null;
  scorePercent: number | null;
  passed: boolean | null;
  validUntil: string | null;
  note: string | null;
  status: 'assigned' | 'overdue' | 'completed' | 'failed' | 'expired';
}

export interface HrTrainingSummary {
  assigned: number;
  overdue: number;
  failed: number;
  expired: number;
  expiringSoon: number;
  completed: number;
}

export const COURSE_KIND_NAME: Record<string, string> = { orientation: 'Orientation', compliance: 'Compliance', skill: 'Skill' };
export const TRAINING_ROLE_NAME: Record<string, string> = { call_agent: 'Call agent', field_agent: 'Field agent', team_lead: 'Team lead', manager: 'Manager', finance: 'Finance', hr: 'HR', quality_auditor: 'Quality auditor' };
export const TRAINING_STATUS_NAME: Record<string, string> = { assigned: 'To do', overdue: 'Overdue', completed: 'Done', failed: 'Failed, retake', expired: 'Expired, renew' };
