import { maskCsvPhoneColumns } from '../../../common/csv/csv-phone-mask';
import { istDayOf } from '../claim-dates';

export interface ExportPlacementsQueryDto {
  from?: string;
  to?: string;
  /** The office screens' period names (CEO export check 5 Dec, D2: the period was ignored). */
  fromDate?: string;
  toDate?: string;
  status?: string;
  locality?: string;
}

export interface RegulatoryPlacementExportRow {
  placementCode: string;
  joinedDate: string;
  dropoutDate: string;
  tradeSkill: string;
  candidateCode: string;
  employerCode: string;
  employerName: string;
  monthlySalaryINR: number;
  placementFeeINR: number;
  status: string;
  locality: string | null;
  city: string;
}

/** A placement status in words, for the file (CEO export check 5 Dec, D2). */
export const PLACEMENT_STATUS_WORDS: Record<string, string> = {
  awaiting_payment: 'Waiting for fee',
  confirmed: 'Fee paid, joining confirmed',
  active: 'Working',
  completed: 'Guarantee completed',
  dropped_out: 'Left the job',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export function placementStatusWords(status: string): string {
  return PLACEMENT_STATUS_WORDS[status] ?? status.replace(/_/g, ' ');
}

export function formatPlacementsCsv(
  rows: RegulatoryPlacementExportRow[],
  options: { includeMoney?: boolean; viewerRole?: string | null } = {},
): string {
  const includeMoney = options.includeMoney !== false;
  const headers = [
    'Placement Code',
    'Joined Date',
    'Dropout Date',
    'Trade Skill',
    'Candidate Code',
    'Employer Code',
    'Employer Name',
    // The employee's salary is a job detail every role may see; the fee is company money.
    'Monthly Salary (INR)',
    ...(includeMoney ? ['Placement Fee (INR)'] : []),
    'Status',
    'Locality',
    'City',
  ];

  const escapeCsv = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(',')];
  const body = rows.map((row) => [
      escapeCsv(row.placementCode),
      escapeCsv(row.joinedDate),
      escapeCsv(row.dropoutDate),
      escapeCsv(row.tradeSkill),
      escapeCsv(row.candidateCode),
      escapeCsv(row.employerCode),
      escapeCsv(row.employerName),
      escapeCsv(row.monthlySalaryINR),
      ...(includeMoney ? [escapeCsv(row.placementFeeINR)] : []),
      escapeCsv(placementStatusWords(row.status)),
      escapeCsv(row.locality),
      escapeCsv(row.city),
    ]);
  for (const cells of maskCsvPhoneColumns(headers, body, options.viewerRole)) {
    lines.push(cells.join(','));
  }
  return lines.join('\n');
}

/** The CSV's file name, dated with the day in India (at 00:10 IST on 4 Dec: 2026-12-04, not the UTC 3 Dec). */
export function placementsExportFileName(now: Date): string {
  return `placements-export-${istDayOf(now)}.csv`;
}
