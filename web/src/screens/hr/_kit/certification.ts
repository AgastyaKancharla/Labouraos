/** Shapes of the week-1 certification (11 Dec 2026): /hr/certifications. No money anywhere. */
export interface CertificationRow {
  id: string;
  staffId: string;
  staffName: string | null;
  staffCode: string | null;
  track: 'call_agent' | 'field_agent';
  attempt: number;
  status: 'open' | 'passed' | 'failed';
  /** training, testing, passed or failed. */
  phase: string;
  trainingStartsOn: string;
  trainingEndsOn: string;
  quiz: { completed: boolean; passed: boolean | null; scorePercent: number | null } | null;
  quizRecordId: string | null;
  decidedAt: string | null;
  note: string | null;
}

export interface CertificationDetail extends CertificationRow {
  evidence: {
    kind: 'audits' | 'visits';
    needed: number;
    audits: { id: string; score: number; auditType: string | null; on: string }[];
    visits: { id: string; businessId: string | null; on: string }[];
  };
  /** Time in the "training" status since the start. Information only. */
  trainingStatusSeconds: number;
}

export const TRACK_NAME: Record<string, string> = { call_agent: 'Call agent', field_agent: 'Field agent' };
export const PHASE_NAME: Record<string, string> = { training: 'In training', testing: 'Test due', passed: 'Passed', failed: 'Failed' };
