/**
 * The arithmetic of the HR reports (plan 1.11 and 4.2, HR-Reports), as pure functions of plain rows so the
 * rules are tested without a database. Days are IST calendar days as `yyyy-mm-dd` text, months `yyyy-mm`.
 * Nothing here knows a name, a phone number, a salary or a customer: only roles, statuses and counts.
 */
import { DocumentStatus, checklistFor, stateOf } from '../hr/joining-checklist';

export interface ReportPerson {
  role: string;
  status: string;
  /** The IST day the person started (Staff.joinedOn, else the day the account was made). */
  startDay: string;
  /** Every time the person left (a deactivation), with the day they came back, if they did. */
  leaves: { leftDay: string; returnedDay: string | null }[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The IST calendar day of an instant. */
export function istDay(at: Date): string {
  return new Date(at.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function istMonth(at: Date): string {
  return istDay(at).slice(0, 7);
}

/** `yyyy-mm` or null when the text is not a real month. */
export function validMonth(text: string | undefined | null): string | null {
  return typeof text === 'string' && MONTH.test(text) ? text : null;
}

export function monthFirstDay(month: string): string {
  return `${month}-01`;
}

export function monthLastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function dayBefore(day: string): string {
  return new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** The `count` months ending at `month`, oldest first. */
export function trailingMonths(month: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(month, i - (count - 1)));
}

export function isDay(text: string): boolean {
  return DAY.test(text);
}

/** One decimal place; null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  if (!(whole > 0)) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** Was this person on the books on `day`: started, and not away (left and not yet back)? */
export function onBooksOn(person: ReportPerson, day: string): boolean {
  if (person.startDay > day) return false;
  return !person.leaves.some((l) => l.leftDay <= day && (l.returnedDay === null || l.returnedDay > day));
}

export function headcountOn(people: readonly ReportPerson[], day: string): number {
  return people.filter((p) => onBooksOn(p, day)).length;
}

export interface MovementMonth {
  month: string;
  joiners: number;
  leavers: number;
  headcountStart: number;
  headcountEnd: number;
  averageHeadcount: number;
  /** Leavers in the month / average headcount x 100 (plan 1.11); null with no one on the books. */
  attritionPercent: number | null;
}

/** Joiners, leavers and attrition for one month. A person who left twice counts twice; a return is not a joiner. */
export function movementForMonth(people: readonly ReportPerson[], month: string): MovementMonth {
  const first = monthFirstDay(month);
  const last = monthLastDay(month);
  const inMonth = (day: string) => day >= first && day <= last;
  const joiners = people.filter((p) => inMonth(p.startDay)).length;
  const leavers = people.reduce((n, p) => n + p.leaves.filter((l) => inMonth(l.leftDay)).length, 0);
  const headcountStart = headcountOn(people, dayBefore(first));
  const headcountEnd = headcountOn(people, last);
  const averageHeadcount = (headcountStart + headcountEnd) / 2;
  return { month, joiners, leavers, headcountStart, headcountEnd, averageHeadcount, attritionPercent: percent(leavers, averageHeadcount) };
}

export interface RoleMovement {
  role: string;
  joiners: number;
  leavers: number;
}

export function movementByRole(people: readonly ReportPerson[], month: string): RoleMovement[] {
  const first = monthFirstDay(month);
  const last = monthLastDay(month);
  const inMonth = (day: string) => day >= first && day <= last;
  const roles = new Map<string, RoleMovement>();
  const row = (role: string) => {
    const found = roles.get(role) ?? { role, joiners: 0, leavers: 0 };
    roles.set(role, found);
    return found;
  };
  for (const p of people) {
    if (inMonth(p.startDay)) row(p.role).joiners += 1;
    const gone = p.leaves.filter((l) => inMonth(l.leftDay)).length;
    if (gone) row(p.role).leavers += gone;
  }
  return [...roles.values()].sort((a, b) => a.role.localeCompare(b.role));
}

export interface HeadcountRow {
  role: string;
  active: number;
  notSignedInYet: number;
  deactivated: number;
}

/** Current headcount by role and status (the same three statuses as HR-Home). */
export function headcountByRole(people: readonly Pick<ReportPerson, 'role' | 'status'>[]): HeadcountRow[] {
  const roles = new Map<string, HeadcountRow>();
  for (const p of people) {
    const row = roles.get(p.role) ?? { role: p.role, active: 0, notSignedInYet: 0, deactivated: 0 };
    roles.set(p.role, row);
    if (p.status === 'active') row.active += 1;
    else if (p.status === 'pending_invite') row.notSignedInYet += 1;
    else row.deactivated += 1;
  }
  return [...roles.values()].sort((a, b) => a.role.localeCompare(b.role));
}

export interface AttendanceCount {
  role: string;
  staffId: string;
  dayType: string;
  days: number;
}

export interface AbsenteeismRow {
  role: string;
  people: number;
  /** Days the person was expected: full, half, absent and leave days. Weekly offs, holidays and today's open day are out. */
  workingDays: number;
  absentDays: number;
  leaveDays: number;
  /** Absent days / working days x 100 (plan 1.11). Approved leave is not absence. */
  absenteeismPercent: number | null;
}

const SCHEDULED_DAY_TYPES = new Set(['full', 'half', 'absent', 'leave']);

export function absenteeism(rows: readonly AttendanceCount[]): { byRole: AbsenteeismRow[]; total: AbsenteeismRow } {
  const roles = new Map<string, { people: Set<string>; working: number; absent: number; leave: number }>();
  for (const r of rows) {
    if (!SCHEDULED_DAY_TYPES.has(r.dayType)) continue;
    const row = roles.get(r.role) ?? { people: new Set<string>(), working: 0, absent: 0, leave: 0 };
    roles.set(r.role, row);
    row.people.add(r.staffId);
    row.working += r.days;
    if (r.dayType === 'absent') row.absent += r.days;
    if (r.dayType === 'leave') row.leave += r.days;
  }
  const byRole = [...roles.entries()]
    .map(([role, v]): AbsenteeismRow => ({ role, people: v.people.size, workingDays: v.working, absentDays: v.absent, leaveDays: v.leave, absenteeismPercent: percent(v.absent, v.working) }))
    .sort((a, b) => a.role.localeCompare(b.role));
  const sum = (pick: (r: AbsenteeismRow) => number) => byRole.reduce((n, r) => n + pick(r), 0);
  const total: AbsenteeismRow = {
    role: 'all',
    people: sum((r) => r.people),
    workingDays: sum((r) => r.workingDays),
    absentDays: sum((r) => r.absentDays),
    leaveDays: sum((r) => r.leaveDays),
    absenteeismPercent: null,
  };
  total.absenteeismPercent = percent(total.absentDays, total.workingDays);
  return { byRole, total };
}

export interface LeaveInput {
  kind: string;
  /** Days approved (the part-approved figure when only part was). */
  days: number;
  paidDays: number;
  unpaidDays: number;
}

export interface LeaveRow {
  kind: string;
  requests: number;
  days: number;
  paidDays: number;
  unpaidDays: number;
}

export function leaveByKind(rows: readonly LeaveInput[]): LeaveRow[] {
  const kinds = new Map<string, LeaveRow>();
  for (const r of rows) {
    const row = kinds.get(r.kind) ?? { kind: r.kind, requests: 0, days: 0, paidDays: 0, unpaidDays: 0 };
    kinds.set(r.kind, row);
    row.requests += 1;
    row.days += r.days;
    row.paidDays += r.paidDays;
    row.unpaidDays += r.unpaidDays;
  }
  return [...kinds.values()].sort((a, b) => a.kind.localeCompare(b.kind));
}

export const TENURE_BANDS = [
  { key: 'under_3_months', label: 'Under 3 months', fromMonths: 0, toMonths: 3 },
  { key: '3_to_6_months', label: '3 to 6 months', fromMonths: 3, toMonths: 6 },
  { key: '6_to_12_months', label: '6 to 12 months', fromMonths: 6, toMonths: 12 },
  { key: '1_to_2_years', label: '1 to 2 years', fromMonths: 12, toMonths: 24 },
  { key: '2_years_or_more', label: '2 years or more', fromMonths: 24, toMonths: Infinity },
] as const;

/** Whole calendar months from `startDay` to `asOf` (never negative). */
export function wholeMonthsBetween(startDay: string, asOf: string): number {
  const [y1, m1, d1] = startDay.split('-').map(Number);
  const [y2, m2, d2] = asOf.split('-').map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  return Math.max(0, months);
}

export function tenureBandKey(startDay: string, asOf: string): string {
  const months = wholeMonthsBetween(startDay, asOf);
  return (TENURE_BANDS.find((b) => months >= b.fromMonths && months < b.toMonths) ?? TENURE_BANDS[0]).key;
}

export interface TenureRow {
  band: string;
  label: string;
  total: number;
  byRole: Record<string, number>;
}

/** Everyone on the books on `asOf`, by how long they have been with Laboura (breaks while away are not taken off). */
export function tenureBands(people: readonly ReportPerson[], asOf: string): TenureRow[] {
  const rows: TenureRow[] = TENURE_BANDS.map((b) => ({ band: b.key, label: b.label, total: 0, byRole: {} }));
  for (const p of people) {
    if (!onBooksOn(p, asOf)) continue;
    const row = rows.find((r) => r.band === tenureBandKey(p.startDay, asOf));
    if (!row) continue;
    row.total += 1;
    row.byRole[p.role] = (row.byRole[p.role] ?? 0) + 1;
  }
  return rows;
}

export interface JoiningFilePerson {
  role: string;
  /** StaffDocument rows: kind and status only. */
  documents: { kind: string; status: string }[];
  hasDateOfBirth: boolean;
  hasEmergencyContact: boolean;
}

export interface DocumentsRoleRow {
  role: string;
  people: number;
  complete: number;
  incomplete: number;
  missingItems: number;
}

export interface DocumentsItemRow {
  key: string;
  label: string;
  /** People for whom this required item is still missing (or was rejected). */
  missing: number;
}

export interface DocumentsReport {
  people: number;
  complete: number;
  incomplete: number;
  missingItems: number;
  byRole: DocumentsRoleRow[];
  byItem: DocumentsItemRow[];
}

/** Required joining-file items still missing, in counts: which role, which item. No name, no file. */
export function documentsMissing(people: readonly JoiningFilePerson[]): DocumentsReport {
  const roles = new Map<string, DocumentsRoleRow>();
  const items = new Map<string, DocumentsItemRow>();
  for (const p of people) {
    const specs = checklistFor(p.role).filter((s) => s.required);
    if (!specs.length) continue;
    const byKind = new Map(p.documents.map((d) => [d.kind, d.status as DocumentStatus]));
    let missingForPerson = 0;
    for (const spec of specs) {
      const done =
        spec.source === 'profile'
          ? spec.key === 'date_of_birth'
            ? p.hasDateOfBirth
            : p.hasEmergencyContact
          : ['done', 'not_needed'].includes(stateOf(byKind.get(spec.key)));
      if (done) continue;
      missingForPerson += 1;
      const item = items.get(spec.key) ?? { key: spec.key, label: spec.label, missing: 0 };
      items.set(spec.key, item);
      item.missing += 1;
    }
    const row = roles.get(p.role) ?? { role: p.role, people: 0, complete: 0, incomplete: 0, missingItems: 0 };
    roles.set(p.role, row);
    row.people += 1;
    row.missingItems += missingForPerson;
    if (missingForPerson === 0) row.complete += 1;
    else row.incomplete += 1;
  }
  const byRole = [...roles.values()].sort((a, b) => a.role.localeCompare(b.role));
  const sum = (pick: (r: DocumentsRoleRow) => number) => byRole.reduce((n, r) => n + pick(r), 0);
  return {
    people: sum((r) => r.people),
    complete: sum((r) => r.complete),
    incomplete: sum((r) => r.incomplete),
    missingItems: sum((r) => r.missingItems),
    byRole,
    byItem: [...items.values()].sort((a, b) => b.missing - a.missing || a.key.localeCompare(b.key)),
  };
}
