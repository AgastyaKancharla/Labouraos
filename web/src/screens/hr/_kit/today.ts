import { formatDayMonthIST } from '../../../lib/format/date';

/**
 * The shape of GET /hr/today (HR portal plan, P0-A contract) and the words and links the Today page puts on it.
 * Nothing here is an amount, a phone number or a free-text field: the API does not send any and the page shows none.
 */
export type TodayRowKey =
  | 'joining_soon'
  | 'not_signed_in'
  | 'week1_test_due'
  | 'week1_training'
  | 'esi_due'
  | 'papers_missing'
  | 'paper_expiring'
  | 'probation_ending'
  | 'confirmed_pay_waiting'
  | 'policies_unsigned'
  | 'wording_drafts'
  | 'final_pay_due'
  | 'exit_letters_due'
  | 'discipline_overdue'
  | 'grievances_open'
  | 'complaints_open'
  | 'leave_waiting'
  | 'training_overdue'
  | 'insurance_renewal'
  | 'insurance_not_enrolled';

export type TodayTone = 'late' | 'due' | 'info';

export interface TodayPerson {
  id: string;
  code: string;
  name: string;
  role: string;
  dueOn: string | null;
  daysLeft: number | null;
}

export interface TodayRow {
  key: TodayRowKey;
  tone: TodayTone;
  count: number;
  /** A second number where the row needs one (grievances past due, policy drafts, renewal days). */
  detail: number | null;
  /** At most TODAY_PEOPLE_PER_ROW, soonest first; empty for count-only rows. */
  people: TodayPerson[];
}

export interface HrToday {
  asOf: string;
  rows: TodayRow[];
  people: { working: number; joiningSoon: number; notSignedInYet: number; onProbation: number; leftThisMonth: number };
  byRole: { role: string; working: number; notSignedInYet: number }[];
  attendance: { signedIn: number; onLeave: number; notIn: number; off: number } | null;
  hiring: { openings: number; openSeats: number; byStage: Record<string, number> };
  month: { month: string; joined: number; left: number; attritionPercent: number | null; absenteeismPercent: number | null };
}

/** Same number the API caps a row's names at; the page also stops here if a server sent more. */
export const TODAY_PEOPLE_PER_ROW = 5;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNumOrNull = (v: unknown): boolean => v === null || isNum(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function isTodayPerson(v: unknown): boolean {
  return isObj(v) && isStr(v.id) && isStr(v.code) && isStr(v.name) && isStr(v.role) && (v.dueOn === null || isStr(v.dueOn)) && isNumOrNull(v.daysLeft);
}

function isTodayRow(v: unknown): boolean {
  return (
    isObj(v) &&
    isStr(v.key) &&
    (v.tone === 'late' || v.tone === 'due' || v.tone === 'info') &&
    isNum(v.count) &&
    (v.detail === undefined || isNumOrNull(v.detail)) &&
    Array.isArray(v.people) &&
    v.people.every(isTodayPerson)
  );
}

/**
 * A server that is older than this page (or a proxy answering with a web page, or a partly filled answer) must not
 * break the screen: every field the page reads is checked here, and anything that is not the agreed shape counts as
 * "no answer", so the page shows the old tiles. Row keys this page does not know are skipped when drawing, not refused.
 */
export function isHrToday(value: unknown): value is HrToday {
  if (!isObj(value)) return false;
  const { rows, people, byRole, attendance, hiring, month } = value;
  if (!isStr(value.asOf) || !Array.isArray(rows) || !rows.every(isTodayRow)) return false;
  if (!isObj(people) || !['working', 'joiningSoon', 'notSignedInYet', 'onProbation', 'leftThisMonth'].every((k) => isNum(people[k]))) return false;
  if (!Array.isArray(byRole) || !byRole.every((r) => isObj(r) && isStr(r.role) && isNum(r.working) && isNum(r.notSignedInYet))) return false;
  if (attendance !== null && attendance !== undefined && !(isObj(attendance) && ['signedIn', 'onLeave', 'notIn', 'off'].every((k) => isNum(attendance[k])))) return false;
  if (!isObj(hiring) || !isNum(hiring.openings) || !isNum(hiring.openSeats) || !isObj(hiring.byStage) || !Object.values(hiring.byStage).every(isNum)) return false;
  if (!isObj(month) || !isNum(month.joined) || !isNum(month.left)) return false;
  if (!(month.attritionPercent === undefined || isNumOrNull(month.attritionPercent)) || !(month.absenteeismPercent === undefined || isNumOrNull(month.absenteeismPercent))) return false;
  return true;
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** The sentence of each inbox row. `detail` is the row's second number (see TodayRow). Counts only, never an amount. */
export const ROW_TEXT: Record<TodayRowKey, (count: number, detail: number | null) => string> = {
  joining_soon: (n) => `Joining today or this week: ${n}`,
  not_signed_in: (n) => `Employee record made, not signed in yet: ${n}`,
  week1_test_due: (n) => `Week-1 test due: ${n}`,
  week1_training: (n) => `In week-1 training: ${n}`,
  esi_due: (n) => `ESI registration late or due in 3 days: ${n}`,
  papers_missing: (n) => `Joining papers missing: ${n} ${plural(n, 'person', 'people')}`,
  paper_expiring: (n) => `A paper runs out within 30 days: ${n}`,
  probation_ending: (n) => `Probation ends within 7 days or has ended: ${n}`,
  confirmed_pay_waiting: (n) => `Confirmed pay waiting for the CEO: ${n}`,
  policies_unsigned: (n) => `Policies still to sign: ${n} ${plural(n, 'person', 'people')}`,
  // count = letter templates without an approved wording, detail = policies without one.
  wording_drafts: (letters, policies) =>
    policies === null
      ? `${letters} letters and policies cannot be used until the CEO approves the wording (after the lawyer).`
      : `${letters} ${plural(letters, 'letter', 'letters')} and ${policies} ${plural(policies, 'policy', 'policies')} cannot be used until the CEO approves the wording (after the lawyer).`,
  final_pay_due: (n) => `Exits: final pay due or late: ${n}`,
  exit_letters_due: (n) => `Exit letters due: ${n}`,
  discipline_overdue: (n) => `Discipline: reply or hearing overdue: ${n}`,
  grievances_open: (n, late) => `Grievances open: ${n}${late ? ` (${late} past due)` : ''}`,
  complaints_open: (n) => `Staff complaints for HR: ${n}`,
  leave_waiting: (n) => `Leave requests waiting more than 48 hours: ${n}`,
  training_overdue: (n) => `Training overdue: ${n}`,
  // detail = days to the renewal date; negative means it has passed.
  insurance_renewal: (_n, days) =>
    days === null ? 'Insurance renewal is coming up' : days < 0 ? `Insurance renewal is ${-days} days overdue` : days === 0 ? 'Insurance renews today' : `Insurance renews in ${days} ${plural(days, 'day', 'days')}`,
  insurance_not_enrolled: (n) => `Not enrolled in insurance: ${n}`,
};

/**
 * The screen each row's button opens (design ids). `null` = no button: the Team Lead decides leave, and only the
 * CEO can act on confirmed pay, so HR has nothing to press. Rows about one person each (ESI, papers, insurance)
 * open the People list; the names in the row are the links to the person.
 */
export const ROW_SCREEN: Record<TodayRowKey, string | null> = {
  joining_soon: 'HR-Joiners',
  not_signed_in: 'HR-People',
  week1_test_due: 'HR-Training',
  week1_training: 'HR-Training',
  esi_due: 'HR-People',
  papers_missing: 'HR-People',
  paper_expiring: 'HR-People',
  probation_ending: 'HR-Probation',
  confirmed_pay_waiting: null,
  policies_unsigned: 'HR-Policies',
  wording_drafts: 'HR-Letters',
  final_pay_due: 'HR-Exits',
  exit_letters_due: 'HR-Exits',
  discipline_overdue: 'HR-Discipline',
  grievances_open: 'HR-Grievances',
  complaints_open: 'HR-Complaints',
  leave_waiting: null,
  training_overdue: 'HR-Training',
  insurance_renewal: null,
  insurance_not_enrolled: 'HR-People',
};

/** A filter for the screen a row opens. HR-People ignores it until its filters are built; it is harmless until then. */
export const ROW_SEARCH: Partial<Record<TodayRowKey, string>> = {
  not_signed_in: '?status=pending_invite',
};

const SCREEN_BUTTON: Record<string, string> = {
  'HR-Joiners': 'Open new joiners',
  'HR-People': 'Open people',
  'HR-Training': 'Open training',
  'HR-Probation': 'Open probation',
  'HR-Policies': 'Open policies',
  'HR-Letters': 'Open letters',
  'HR-Exits': 'Open exits',
  'HR-Discipline': 'Open discipline',
  'HR-Grievances': 'Open grievances',
  'HR-Complaints': 'Open complaints',
};

export function buttonText(screenId: string): string {
  return SCREEN_BUTTON[screenId] ?? 'Open';
}

export const TONE_LABEL: Record<TodayTone, string> = { late: 'Late', due: 'Due soon', info: 'For you to know' };

/** Date words beside a name: "· due 18 Dec", "· 3 days late", "· due today"; "· joins 18 Dec" for people who have not started. */
export function personNote(key: TodayRowKey, p: Pick<TodayPerson, 'dueOn' | 'daysLeft'>): string {
  const { dueOn, daysLeft } = p;
  if (daysLeft !== null && daysLeft < 0) return ` · ${-daysLeft} ${plural(-daysLeft, 'day', 'days')} late`;
  if (daysLeft === 0) return key === 'joining_soon' ? ' · joins today' : ' · due today';
  if (dueOn) return ` · ${key === 'joining_soon' ? 'joins' : 'due'} ${formatDayMonthIST(dueOn)}`;
  return '';
}

/** Hiring stages in the order of the funnel (rejected and withdrawn are not steps forward). */
export const FUNNEL_STAGES = ['applied', 'screening', 'interview', 'selected', 'offer_sent', 'offer_accepted', 'joined'] as const;

export function percentText(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : `${Math.round(n * 10) / 10}%`;
}
