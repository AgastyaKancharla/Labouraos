/** The shape of GET /hr/reports/summary (HR-Reports, plan PR 27). Counts and percentages only: no name, salary or customer. */
export interface HrMovementMonth {
  month: string;
  joiners: number;
  leavers: number;
  headcountStart: number;
  headcountEnd: number;
  averageHeadcount: number;
  attritionPercent: number | null;
}

export interface HrAbsenteeismRow {
  role: string;
  people: number;
  workingDays: number;
  absentDays: number;
  leaveDays: number;
  absenteeismPercent: number | null;
}

export interface HrReportsSummary {
  month: string;
  headcount: {
    asOf: string;
    rows: { role: string; active: number; notSignedInYet: number; deactivated: number }[];
    total: { active: number; notSignedInYet: number; deactivated: number };
  };
  movement: {
    month: string;
    months: HrMovementMonth[];
    byRole: { role: string; joiners: number; leavers: number }[];
  };
  absenteeism: { month: string; byRole: HrAbsenteeismRow[]; total: HrAbsenteeismRow };
  leave: {
    month: string;
    byKind: { kind: string; requests: number; days: number; paidDays: number; unpaidDays: number }[];
    total: { requests: number; days: number; paidDays: number; unpaidDays: number };
  };
  documents: {
    people: number;
    complete: number;
    incomplete: number;
    missingItems: number;
    byRole: { role: string; people: number; complete: number; incomplete: number; missingItems: number }[];
    byItem: { key: string; label: string; missing: number }[];
  };
  tenure: { asOf: string; bands: { band: string; label: string; total: number; byRole: Record<string, number> }[] };
}

/** The tables HR can download (GET /hr/reports/csv/:report). */
export const REPORT_DOWNLOADS: readonly { report: string; label: string }[] = [
  { report: 'headcount', label: 'Headcount' },
  { report: 'movement', label: 'Joiners, leavers and attrition' },
  { report: 'absenteeism', label: 'Absenteeism' },
  { report: 'leave', label: 'Leave taken' },
  { report: 'documents', label: 'Joining documents, by role' },
  { report: 'documents-items', label: 'Joining documents, by item' },
  { report: 'tenure', label: 'Tenure' },
];

export const LEAVE_KIND_NAME: Record<string, string> = { casual: 'Casual leave', emergency: 'Emergency leave', menstrual: 'Menstrual leave', paid_other: 'Paid leave' };

/** "12.5%", or a dash when there was nothing to divide by. */
export function percentText(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${value}%`;
}
