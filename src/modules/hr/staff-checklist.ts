/**
 * The onboarding and exit checklists (HR plan 4.5 and 4.9, HR wave 3). The lists live in code on purpose: they
 * are rules, not settings. Some steps the system ticks by itself from what it can see (login, first sign-in,
 * approved device, bank account, the joining file); the rest HR marks. Nothing here holds a salary, and nothing
 * asks for a document the joining file does not already allow.
 *
 * Pure: the service passes what it found, and the clock and the working-day calendar come in as arguments.
 */
import { ChecklistRole, isChecklistRole } from './joining-checklist';

export type ChecklistList = 'onboarding' | 'exit';
export const CHECKLIST_LISTS: readonly ChecklistList[] = ['onboarding', 'exit'];

export function isChecklistList(value: unknown): value is ChecklistList {
  return typeof value === 'string' && (CHECKLIST_LISTS as readonly string[]).includes(value);
}

/** ESI registration is due within this many days of joining (plan 5.5). */
export const ESI_REGISTRATION_DAYS = 10;
/** Final pay is due within this many working days of the last working day (plan 4.9, 5.5). */
export const FINAL_PAY_WORKING_DAYS = 2;
/** The service certificate and exit letters: target days after the last working day (plan 5.5). */
export const EXIT_LETTERS_DAYS = 10;

interface Def {
  key: string;
  label: string;
  list: ChecklistList;
  /** `auto` steps are ticked from facts; `manual` steps are marked by HR. */
  kind: 'auto' | 'manual';
  /** Only these roles have the step (all roles when absent). */
  roles?: readonly ChecklistRole[];
  /** A step that never holds the person back from being ready. */
  optional?: boolean;
  /** HR may mark it "not needed", with a short reason. */
  allowNotNeeded?: boolean;
  /** Marking it done needs a date (the last working day). */
  needsDate?: boolean;
  /** Short help shown under the label. */
  help?: string;
  /** Only Finance's payment moves it: no one on the HR screen ticks, un-ticks or waives it (it follows the exit's settlement). */
  financeMarks?: boolean;
}

const DEFS: readonly Def[] = [
  // ---------------------------------------------------------------- onboarding (plan 4.5)
  { key: 'offer_accepted', label: 'Offer accepted', list: 'onboarding', kind: 'manual', help: 'Ticks itself when the candidate accepted the offer on the hiring list. For anyone else, HR ticks it.' },
  { key: 'salary_approved', label: 'Pay set (by HR or the CEO)', list: 'onboarding', kind: 'manual', help: 'Tick it once the pay is set on the joiner. HR or the CEO can set it.' },
  { key: 'login_created', label: 'Login created', list: 'onboarding', kind: 'auto' },
  { key: 'first_sign_in', label: 'Selfie and password done (first sign-in)', list: 'onboarding', kind: 'auto' },
  { key: 'device_approved', label: 'Device approved', list: 'onboarding', kind: 'auto' },
  { key: 'phone_routing_set', label: 'Calling phone set (TeleCMI)', list: 'onboarding', kind: 'auto', roles: ['call_agent'] },
  { key: 'bank_account_set', label: 'Bank account or UPI set (Finance)', list: 'onboarding', kind: 'auto' },
  { key: 'joining_file_complete', label: 'Joining file complete (PAN, ID, address, emergency contact, policies)', list: 'onboarding', kind: 'auto' },
  { key: 'pf_enrolment', label: 'UAN active and KYC done (employee did it on UMANG; we keep only the UAN and KYC yes/no)', list: 'onboarding', kind: 'auto', allowNotNeeded: true, help: 'Mark it not needed while PF is off or does not apply.' },
  { key: 'esi_enrolment', label: 'ESI enrolment (ESI number recorded, within 10 days of joining)', list: 'onboarding', kind: 'auto', allowNotNeeded: true, help: 'Only if ESI applies to this person (the CA says who). Otherwise mark it not needed.' },
  { key: 'location_consent', label: 'Location policy signed (location only during the shift)', list: 'onboarding', kind: 'auto', roles: ['field_agent'], help: 'Signed on the policy sign-off once the CEO has approved the text.' },
  { key: 'week1_certified', label: 'Week-1 training passed (quiz + 3 scored calls / 2 checked visits)', list: 'onboarding', kind: 'auto', roles: ['call_agent', 'field_agent'], help: 'HR passes the person on the Week 1 screen: the quiz, then 3 scored calls (call agents) or 2 checked visits (field agents).' },
  { key: 'insurance_enrolled', label: 'Group accident insurance: enrolled, nominee recorded', list: 'onboarding', kind: 'auto', allowNotNeeded: true, help: 'Asked only while the company has an active group policy.' },
  { key: 'first_day_training', label: 'First-day training done', list: 'onboarding', kind: 'manual' },
  { key: 'police_check', label: 'Police check (only if the owner says yes)', list: 'onboarding', kind: 'manual', optional: true, allowNotNeeded: true },
  // ---------------------------------------------------------------- exit (plan 4.9)
  { key: 'resignation_recorded', label: 'Resignation recorded (last working day)', list: 'exit', kind: 'manual', needsDate: true, help: 'The last working day follows from the notice days.' },
  { key: 'work_handed_over', label: 'Work handed over (the account is closed and their work moves to teammates)', list: 'exit', kind: 'auto' },
  { key: 'assets_returned', label: 'Assets returned (phone, SIM, ID card)', list: 'exit', kind: 'manual', allowNotNeeded: true },
  { key: 'access_removed', label: 'Access removed (TeleCMI entry and Cloudflare Access email)', list: 'exit', kind: 'manual', help: 'HR asks the CEO. Closing the account already ended all sign-ins.' },
  { key: 'final_pay_done', label: 'Final pay paid (within 2 working days of the last day)', list: 'exit', kind: 'auto', financeMarks: true, help: 'Finance marks this when the final pay is paid. It follows the exit\'s Final pay status; HR cannot tick it.' },
  { key: 'exit_letters_issued', label: 'Relieving and experience letters issued', list: 'exit', kind: 'manual' },
  { key: 'insurance_ended', label: 'Group accident insurance cover ended', list: 'exit', kind: 'manual', allowNotNeeded: true, help: 'Asked only while the company has an active group policy.' },
  { key: 'documents_on_timer', label: 'Documents put on the deletion timer', list: 'exit', kind: 'manual' },
];

const BY_KEY = new Map(DEFS.map((d) => [`${d.list}:${d.key}`, d]));

/** True for a step only Finance's payment moves (the final pay): the HR route refuses every write to it. */
export function isFinanceMarkedStep(list: ChecklistList, key: string): boolean {
  return Boolean(checklistDef(list, key)?.financeMarks);
}

export function checklistDef(list: ChecklistList, key: string): Def | undefined {
  return BY_KEY.get(`${list}:${key}`);
}

export function defsFor(list: ChecklistList, role: string): Def[] {
  if (!isChecklistRole(role)) return [];
  return DEFS.filter((d) => d.list === list && (!d.roles || d.roles.includes(role)));
}

/** What the system can see about one person, gathered by the service. */
export interface ChecklistFacts {
  role: string;
  status: string;
  joinedOn: Date | null;
  deactivatedAt: Date | null;
  deviceApproved: boolean;
  routingSet: boolean;
  bankSet: boolean;
  hasUan: boolean;
  /** The employee finished KYC for the UAN on UMANG (a yes or no; HR ticks it). */
  uanKycDone: boolean;
  /** A signed acceptance of the field location policy exists (`field_location_shift_only`). */
  locationConsentSigned: boolean;
  /** A passed week-1 certification exists. */
  week1Certified: boolean;
  /** The company has an active group accident policy (the insurance steps are asked only then). */
  insurancePolicyActive: boolean;
  /** The person has an active cover with a nominee recorded and no end date. */
  insuranceEnrolled: boolean;
  hasEsiNumber: boolean;
  /** The exit's settlement is paid (Finance recorded it): the one truth for the "final pay paid" step. */
  finalPayPaid: boolean;
  /** A hiring candidate who accepted the offer became this person (the candidate is linked to this staff record). */
  offerAcceptedByCandidate: boolean;
  joiningFile: { required: number; done: number };
}

export interface StoredStep {
  key: string;
  status: string;
  note: string | null;
  onDate: Date | null;
  doneAt: Date;
}

export type StepState = 'done' | 'open' | 'not_needed';

export interface ChecklistStep {
  key: string;
  label: string;
  help: string | null;
  kind: 'auto' | 'manual';
  required: boolean;
  allowNotNeeded: boolean;
  needsDate: boolean;
  /** Finance marks this step by paying the settlement; HR sees it as a status only. */
  financeMarks: boolean;
  state: StepState;
  note: string | null;
  /** The date the step is about (the last working day). */
  onDate: string | null;
  dueOn: string | null;
  /** Whole days from the IST today to the due date for an open step (negative when late); null without a due date. */
  daysLeft: number | null;
  /** Open and past its due date, as of the IST day the view was asked for. */
  late: boolean;
  doneAt: string | null;
  /** A progress hint for the joining file ("11 of 14"). */
  detail: string | null;
}

export interface ChecklistView {
  list: ChecklistList;
  started: boolean;
  lastWorkingOn: string | null;
  steps: ChecklistStep[];
  requiredCount: number;
  requiredDone: number;
  openCount: number;
  lateCount: number;
  complete: boolean;
}

/** Working-day calendar for the due dates: the weekly days off and the holiday dates ("YYYY-MM-DD"). */
export interface DueCalendar {
  weeklyOffDays: readonly number[];
  holidays: ReadonlySet<string>;
}

const DAY_MS = 24 * 3600 * 1000;

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `days` calendar days after an IST calendar date (held at UTC midnight). */
export function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** The date `n` working days after `from` (not counting `from`): a weekly day off or a holiday never counts. */
export function addWorkingDays(from: Date, n: number, cal: DueCalendar): Date {
  let cursor = from;
  let left = n;
  let guard = 0;
  while (left > 0 && guard < 60) {
    cursor = addCalendarDays(cursor, 1);
    guard += 1;
    if (!cal.weeklyOffDays.includes(cursor.getUTCDay()) && !cal.holidays.has(dayKey(cursor))) left -= 1;
  }
  return cursor;
}

/** How far ahead the calendar must reach to place every due date (a month of notice-free margin). */
export const CALENDAR_REACH_DAYS = 45;

/** The IST calendar date (UTC midnight) of an instant. */
export function istDate(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * One list for one person. Auto steps follow `facts`; manual steps follow the stored rows. A stored
 * "not needed" counts as done for the person being ready (it needs a reason, kept in the note).
 */
export function buildChecklist(list: ChecklistList, facts: ChecklistFacts, stored: readonly StoredStep[], cal: DueCalendar, now: Date): ChecklistView {
  const today = istDate(now);
  const rows = new Map(stored.map((s) => [s.key, s]));
  const resignation = list === 'exit' ? rows.get('resignation_recorded') : undefined;
  const lastWorkingOn = resignation && resignation.status === 'done' ? resignation.onDate : null;
  const started = list === 'onboarding' ? true : Boolean(lastWorkingOn) || facts.status === 'deactivated';

  const dueFor = (key: string): Date | null => {
    if (list === 'onboarding' && key === 'esi_enrolment' && facts.joinedOn) return addCalendarDays(facts.joinedOn, ESI_REGISTRATION_DAYS);
    if (list === 'exit' && lastWorkingOn) {
      if (key === 'final_pay_done') return addWorkingDays(lastWorkingOn, FINAL_PAY_WORKING_DAYS, cal);
      if (key === 'exit_letters_issued') return addCalendarDays(lastWorkingOn, EXIT_LETTERS_DAYS);
    }
    return null;
  };

  const steps: ChecklistStep[] = defsFor(list, facts.role).map((def) => {
    const row = rows.get(def.key);
    let state: StepState = 'open';
    let detail: string | null = null;
    if (row?.status === 'not_needed' && def.allowNotNeeded) state = 'not_needed';
    else if (def.kind === 'manual') state = row?.status === 'done' || (def.key === 'offer_accepted' && facts.offerAcceptedByCandidate) ? 'done' : 'open';
    else {
      const autoDone = (() => {
        switch (def.key) {
          case 'login_created':
            return true;
          case 'first_sign_in':
            return facts.status !== 'pending_invite';
          case 'device_approved':
            return facts.deviceApproved;
          case 'phone_routing_set':
            return facts.routingSet;
          case 'bank_account_set':
            return facts.bankSet;
          case 'joining_file_complete':
            detail = `${facts.joiningFile.done} of ${facts.joiningFile.required}`;
            return facts.joiningFile.done >= facts.joiningFile.required;
          case 'pf_enrolment':
            return facts.hasUan && facts.uanKycDone;
          case 'week1_certified':
            return facts.week1Certified;
          case 'insurance_enrolled':
            return facts.insuranceEnrolled;
          case 'location_consent':
            return facts.locationConsentSigned;
          case 'esi_enrolment':
            return facts.hasEsiNumber;
          case 'work_handed_over':
            return facts.status === 'deactivated';
          case 'final_pay_done':
            return facts.finalPayPaid;
          default:
            return false;
        }
      })();
      state = autoDone ? 'done' : 'open';
    }
    const due = state === 'open' ? dueFor(def.key) : null;
    return {
      key: def.key,
      label: def.label,
      help: def.help ?? null,
      kind: def.kind,
      // The insurance steps are not asked of anyone while the company has no active group policy.
      required: !def.optional && !((def.key === 'insurance_enrolled' || def.key === 'insurance_ended') && !facts.insurancePolicyActive),
      allowNotNeeded: Boolean(def.allowNotNeeded),
      needsDate: Boolean(def.needsDate),
      financeMarks: Boolean(def.financeMarks),
      state,
      note: row?.note ?? null,
      onDate: row?.onDate ? dayKey(row.onDate) : null,
      dueOn: due ? dayKey(due) : null,
      daysLeft: due ? Math.round((due.getTime() - today.getTime()) / 86_400_000) : null,
      late: Boolean(due && due.getTime() < today.getTime()),
      doneAt: row && state !== 'open' ? row.doneAt.toISOString() : null,
      detail,
    };
  });

  const required = steps.filter((s) => s.required);
  const requiredDone = required.filter((s) => s.state !== 'open').length;
  return {
    list,
    started,
    lastWorkingOn: lastWorkingOn ? dayKey(lastWorkingOn) : null,
    steps,
    requiredCount: required.length,
    requiredDone,
    openCount: required.length - requiredDone,
    lateCount: steps.filter((s) => s.late).length,
    complete: requiredDone === required.length,
  };
}
