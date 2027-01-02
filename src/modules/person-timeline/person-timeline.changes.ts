/**
 * What an edit changed, in words (owner, 28 Dec 2026: agents change details as told, and the timeline shows it). Values are
 * shown only for what matching reads; a name, birth date, gender, number or anything else only says "changed".
 */
export interface FieldChange {
  field: string;
  label: string;
  /** Both null: the line says only "changed". */
  from: string | null;
  to: string | null;
}

const SHOWN: ReadonlySet<string> = new Set([
  'trades', 'minSalary', 'maxSalary', 'salaryPeriod', 'locality', 'pincode', 'preferredLocalities', 'shiftPreference', 'jobType',
  'travelDistanceKm', 'languages', 'spokenLanguages', 'availableFrom', 'educationLevel', 'staffNeeded',
]);
const LABELS: Record<string, string> = {
  trades: 'Trades', minSalary: 'Lowest salary', maxSalary: 'Highest salary', salaryPeriod: 'Salary is per', locality: 'Home area',
  pincode: 'Pin code', preferredLocalities: 'Preferred areas', shiftPreference: 'Shift', jobType: 'Job type',
  travelDistanceKm: 'Travel distance (km)', languages: 'Languages', spokenLanguages: 'Languages', availableFrom: 'Available from',
  educationLevel: 'Education', staffNeeded: 'Staff needed', name: 'Name', dateOfBirth: 'Date of birth', gender: 'Gender', phone: 'Mobile number',
};
/** Kept by the system alongside an edit, not something a person changed. */
const SILENT: ReadonlySet<string> = new Set(['latitude', 'longitude', 'phoneVerified', 'guaranteeFloorPaise']);

const words = (code: string): string => code.replace(/_/g, ' ');
const labelOf = (field: string): string => {
  const known = LABELS[field];
  if (known) return known;
  const spaced = field.replace(/Paise$/, '').replace(/([A-Z])/g, ' $1').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

function shown(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'not set';
  // Salaries are kept in paise; written as plain numbers (no currency sign).
  if ((field === 'minSalary' || field === 'maxSalary') && typeof value === 'number') return (value / 100).toLocaleString('en-IN');
  if (Array.isArray(value)) return value.map((v) => (typeof v === 'string' ? v : '')).filter(Boolean).join(', ') || 'none';
  if (field === 'availableFrom') return String(value).slice(0, 10);
  if (field === 'shiftPreference' || field === 'jobType') return words(String(value));
  return String(value);
}

export function changesOf(row: { before: unknown; after: unknown; changedFields: string[] }): FieldChange[] {
  const before = (row.before ?? {}) as Record<string, unknown>;
  const after = (row.after ?? {}) as Record<string, unknown>;
  return row.changedFields
    .filter((field) => !SILENT.has(field))
    .map((field) => {
      const visible = SHOWN.has(field) && (field in before || field in after);
      return { field, label: labelOf(field), from: visible ? shown(field, before[field]) : null, to: visible ? shown(field, after[field]) : null };
    });
}
