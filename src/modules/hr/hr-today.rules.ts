/**
 * HR Today (package P0-A): the pure helpers and the named numbers behind `GET /hr/today`. No database, no clock:
 * the service passes the IST day (`istDate(now)`) and what it found. Nothing here holds money, a phone number, an
 * address or free text.
 */
import { istDate } from './staff-checklist';

/** Most names shown on one inbox row (the count always covers everyone). */
export const TODAY_PEOPLE_PER_ROW = 5;
/** "Joining soon" looks this many days ahead (today included). */
export const JOINING_SOON_DAYS = 7;
/** A joiner starting within this many days turns the "joining soon" row from information to due. */
export const JOINING_DUE_DAYS = 1;
/** ESI registration shows up when it is late or this close to its due date. */
export const ESI_WARN_DAYS = 3;
/** A paper (or the driving licence) shows up when it runs out within this many days, or already has. */
export const PAPER_EXPIRY_WARN_DAYS = 30;
/** Probation shows up when it ends within this many days, or already has and nobody confirmed it. */
export const PROBATION_WARN_DAYS = 7;
/** A leave request waiting longer than this many hours is counted (count only). */
export const LEAVE_WAITING_HOURS = 48;
const HOUR_MS = 3600_000;
const DAY_MS = 86_400_000;

export type TodayTone = 'late' | 'due' | 'info';

/** The row keys in the order of the plan's table (4.1): this is the order inside one tone. */
export const TODAY_ROW_KEYS = [
  'joining_soon',
  'not_signed_in',
  'week1_test_due',
  'week1_training',
  'esi_due',
  'papers_missing',
  'paper_expiring',
  'probation_ending',
  'confirmed_pay_waiting',
  'policies_unsigned',
  'wording_drafts',
  'final_pay_due',
  'exit_letters_due',
  'discipline_overdue',
  'grievances_open',
  'complaints_open',
  'leave_waiting',
  'training_overdue',
  'insurance_renewal',
  'insurance_not_enrolled',
] as const;
export type TodayRowKey = (typeof TODAY_ROW_KEYS)[number];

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
  /** A second number where the row needs one (grievances past due; policies among the wording drafts; renewal days). */
  detail: number | null;
  /** At most `TODAY_PEOPLE_PER_ROW`, soonest first; [] for count-only rows. */
  people: TodayPerson[];
}

export interface HrToday {
  /** The IST day, yyyy-mm-dd. */
  asOf: string;
  rows: TodayRow[];
  people: { working: number; joiningSoon: number; notSignedInYet: number; onProbation: number; leftThisMonth: number };
  byRole: { role: string; working: number; notSignedInYet: number }[];
  attendance: { signedIn: number; onLeave: number; notIn: number; off: number } | null;
  hiring: { openings: number; openSeats: number; byStage: Record<string, number> };
  month: { month: string; joined: number; left: number; attritionPercent: number | null; absenteeismPercent: number | null };
}

const TONE_RANK: Record<TodayTone, number> = { late: 0, due: 1, info: 2 };
const KEY_RANK = new Map<string, number>(TODAY_ROW_KEYS.map((k, i) => [k, i]));

/** The IST day (yyyy-mm-dd) of an instant. */
export function istDayText(now: Date): string {
  return istDate(now).toISOString().slice(0, 10);
}

/** A date column (held at UTC midnight) as yyyy-mm-dd. */
export function dayText(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Whole calendar days from the IST `today` to `date` (negative when `date` is before today); null without a date. */
export function daysLeft(date: Date | null, today: Date): number | null {
  if (!date) return null;
  return Math.round((date.getTime() - today.getTime()) / DAY_MS);
}

/** Joining soon: not left, and the joining date is after the IST today. A person with no date is not "soon". */
export function isJoiningSoon(person: { status: string; joinedOn: Date | null }, today: Date): boolean {
  return person.status !== 'deactivated' && person.joinedOn !== null && person.joinedOn.getTime() > today.getTime();
}

/** Working: signed in at least once (`active`) and the joining date is today or earlier (or not recorded). */
export function isWorking(person: { status: string; joinedOn: Date | null }, today: Date): boolean {
  return person.status === 'active' && !isJoiningSoon(person, today);
}

/** Login made, never signed in, and the joining day has come. */
export function isNotSignedInYet(person: { status: string; joinedOn: Date | null }, today: Date): boolean {
  return person.status === 'pending_invite' && !isJoiningSoon(person, today);
}

/**
 * The colour of a row from the days left of everyone on it (not only the five shown): anything already past is
 * `late`; within `dueWithinDays` is `due`; otherwise `rest`.
 */
export function pickTone(daysLefts: readonly (number | null)[], rest: TodayTone, dueWithinDays?: number): TodayTone {
  if (daysLefts.some((d) => d !== null && d < 0)) return 'late';
  if (dueWithinDays !== undefined && daysLefts.some((d) => d !== null && d <= dueWithinDays)) return 'due';
  return rest;
}

/** Soonest first (no date last), then by name, then by code so the order never flips between calls. */
export function sortPeople(people: readonly TodayPerson[]): TodayPerson[] {
  return [...people].sort((a, b) => {
    const da = a.daysLeft ?? Number.POSITIVE_INFINITY;
    const db = b.daysLeft ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da < db ? -1 : 1;
    return a.name.localeCompare(b.name) || a.code.localeCompare(b.code);
  });
}

/** A row about people: the count covers all of them, the list is the first few, soonest first. */
export function peopleRow(key: TodayRowKey, tone: TodayTone, all: readonly TodayPerson[], detail: number | null = null): TodayRow | null {
  if (all.length === 0) return null;
  return { key, tone, count: all.length, detail, people: sortPeople(all).slice(0, TODAY_PEOPLE_PER_ROW) };
}

/** A row that is only a number (no names). */
export function countRow(key: TodayRowKey, tone: TodayTone, count: number, detail: number | null = null): TodayRow | null {
  if (!(count > 0)) return null;
  return { key, tone, count, detail, people: [] };
}

/** Late first, then due, then information; inside a tone, the order of `TODAY_ROW_KEYS`. Rows with no count are dropped. */
export function orderRows(rows: readonly (TodayRow | null)[]): TodayRow[] {
  return rows
    .filter((r): r is TodayRow => r !== null && r.count > 0)
    .sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || (KEY_RANK.get(a.key) ?? 0) - (KEY_RANK.get(b.key) ?? 0));
}

/** The cut-off instant for "waiting more than 48 hours". */
export function leaveWaitingBefore(now: Date): Date {
  return new Date(now.getTime() - LEAVE_WAITING_HOURS * HOUR_MS);
}

/** The IST day `days` after `today`, held at UTC midnight like a date column. */
export function addDays(today: Date, days: number): Date {
  return new Date(today.getTime() + days * DAY_MS);
}

/** The earliest of the dates that are not null; null when none. */
/**
 * The exit rows of Home count only people whose exit was actually started (a StaffExit row not yet closed),
 * the same people the HR Exits page and Finance's Settlements list show. A deactivated account with no exit
 * record has no final pay to work out (CEO check 13 Dec 2026). Amounts are never read here.
 */
export function withOpenExit<T extends { id: string }>(rows: readonly T[], openExitStaffIds: ReadonlySet<string>): T[] {
  return rows.filter((r) => openExitStaffIds.has(r.id));
}

export function earliest(dates: readonly (Date | null)[]): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d.getTime() < best.getTime())) best = d;
  return best;
}

/** The funnel stages shown on Today, in order (candidates who were rejected or withdrew are not in it). */
export const HIRING_FUNNEL_STAGES = ['applied', 'screening', 'interview', 'selected', 'offer_sent', 'offer_accepted', 'joined'] as const;

/** The funnel with every stage present (0 when nobody is there), from a `stage -> count` map. */
export function funnel(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(HIRING_FUNNEL_STAGES.map((s) => [s, counts[s] ?? 0]));
}

/** Seats still open across approved openings: headcount less the people who already joined for each one (never below 0). */
export function seatsOpen(openings: readonly { id: string; headcount: number }[], joinedByOpening: ReadonlyMap<string, number>): { openings: number; openSeats: number } {
  let seats = 0;
  let withSeats = 0;
  for (const o of openings) {
    const left = Math.max(o.headcount - (joinedByOpening.get(o.id) ?? 0), 0);
    if (left > 0) withSeats += 1;
    seats += left;
  }
  return { openings: withSeats, openSeats: seats };
}
