import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import type { CustomerAccount, ProfileSummary, Shift } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { addDays } from '@/components/form';
import { routes } from '@/navigation/routes';
import { t2 } from '../i18n';
import { MAX_TRADES, OTHER_TRADE, validateJobSeeker, type JobSeekerDraft, type TradeRow } from '@/screens/RegisterJobSeeker/form';

/**
 * The pure rules of the connected job seeker screens (LiveJ1Register, LiveJ2Home, LiveJ8Me): the date
 * of birth typed as day, month and year, the start date, what is still missing on each step, and plain
 * words for what the server refuses. The answers themselves stay in the old form's `JobSeekerDraft`,
 * so the request is built by the old `toJobSeekerForm` and is exactly what the old app sends.
 */

type T = Parameters<typeof errorText>[0];

// ------------------------------------------------------------------ date of birth

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** The oldest date of birth the old form takes. */
export const OLDEST_DOB = '1946-01-01';

const two = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" from the day, month name and year a person typed; "" when it is not a real date. */
export function dobKey(day: string, month: string, year: string): string {
  const d = day.trim();
  const y = year.trim();
  const m = MONTHS.findIndex((name) => name === month) + 1;
  if (!/^\d{1,2}$/.test(d) || !/^\d{4}$/.test(y) || m < 1) return '';
  const key = `${y}-${two(m)}-${two(Number(d))}`;
  const parsed = new Date(`${key}T00:00:00.000Z`);
  // 30 February is not a date: it must read back as the same day.
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== key) return '';
  return key;
}

/** The day, month name and year of a saved "YYYY-MM-DD" (all empty when there is none). */
export function dobParts(key: string): { day: string; month: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return { day: '', month: '', year: '' };
  return { day: String(Number(m[3])), month: MONTHS[Number(m[2]) - 1] ?? '', year: m[1] ?? '' };
}

/** A date of birth the form can take: a real date, not in the future, not before 1946. */
export function dobUsable(key: string, todayKey: string): boolean {
  return key !== '' && key <= todayKey && key >= OLDEST_DOB;
}

// ------------------------------------------------------------------ when he can start

/** Six fixed steps, each saved as a real date, so the office can count who is ready when (owner, 26 Dec 2026). */
export const STARTS = ['Now', 'In 3 days', 'In 1 week', 'In 15 days', 'In 1 month', 'In 2 months'] as const;
export type StartChoice = (typeof STARTS)[number];
const START_DAYS: Record<StartChoice, number> = { Now: 0, 'In 3 days': 3, 'In 1 week': 7, 'In 15 days': 15, 'In 1 month': 30, 'In 2 months': 60 };

export function isStartChoice(value: string): value is StartChoice {
  return STARTS.some((choice) => choice === value);
}

/** The date sent as `availableFrom` (India time): today, or so many days from it. */
export function startDate(choice: StartChoice, todayKey: string): string {
  return addDays(todayKey, START_DAYS[choice]);
}

/** Which choice a saved date is today; "" when it is none of them (an answer saved on an earlier day). */
export function startChoiceOf(availableFrom: string, todayKey: string): StartChoice | '' {
  return STARTS.find((choice) => startDate(choice, todayKey) === availableFrom) ?? '';
}

/** The last day the calendar offers: three months from today (31 January gives 30 April). */
export function lastStartDay(todayKey: string): string {
  const [y = 0, m = 1, d = 1] = todayKey.split('-').map(Number);
  const days = new Date(Date.UTC(y, m + 3, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + 2, Math.min(d, days))).toISOString().slice(0, 10);
}

/** A start date the sign-up takes: today, or a day up to three months ahead. */
export function usableStart(availableFrom: string, todayKey: string): boolean {
  return availableFrom >= todayKey && availableFrom <= lastStartDay(todayKey);
}

// ------------------------------------------------------------------ the choices this form offers

/** How far from home, in km (the remade design's choices; the server takes any whole number above 0). */
export const TRAVEL_KM: readonly number[] = [3, 5, 8, 10, 15, 20];

/** The travel control (owner, 28 Dec 2026): 1 to 30 km on the slider, or a whole city or State. 500 is the server's most. */
export const TRAVEL_START_KM = 8;
export const TRAVEL_SLIDER_MAX = 30;
export const WHOLE_BENGALURU_KM = 40;
export const WHOLE_KARNATAKA_KM = 500;

/** "Whole Bengaluru" or "Whole Karnataka" for those two distances; null for any other. */
export function wholeWords(km: number | null | undefined): string | null {
  if (km === WHOLE_BENGALURU_KM) return t2('Whole Bengaluru');
  return km === WHOLE_KARNATAKA_KM ? t2('Whole Karnataka') : null;
}

/** A travel distance as words: "8 km", "Whole Bengaluru". */
export function distanceWords(km: number): string {
  return wholeWords(km) ?? t2('{n} km', { n: km });
}

/** Within 60 km of the middle of Bengaluru: only then is "Whole Bengaluru" offered. */
export function nearBengaluru(home: { latitude: number; longitude: number } | null | undefined): boolean {
  if (!home) return false;
  const north = (home.latitude - 12.9716) * 111;
  const east = (home.longitude - 77.5946) * 111 * Math.cos((12.9716 * Math.PI) / 180);
  return Math.hypot(north, east) <= 60;
}

/** The shifts this form offers. Rotational (it changes week by week) is not "any": a person may take a fixed night but not a changing one. */
export const SHIFT_CHOICES: readonly Shift[] = ['day', 'night', 'rotational', 'any'];

// ------------------------------------------------------------------ money typed in rupees

/** Typed rupees to paise (₹16,000 is 1_600_000); null when nothing is typed. */
export function paiseOf(typed: string): number | null {
  const digits = typed.replace(/\D/g, '').slice(0, 6);
  return digits && Number(digits) > 0 ? Number(digits) * 100 : null;
}

/** Paise back to what goes in the box: "16000". */
export function rupeesTyped(paise: number | null): string {
  return paise ? String(Math.round(paise / 100)) : '';
}

// ------------------------------------------------------------------ the work rows

const EMPTY_ROW: TradeRow = { trade: '', otherName: '', years: null };

/** The rows that name a work (the old form keeps one empty row when nothing is picked). */
export function pickedTrades(d: Pick<JobSeekerDraft, 'trades'>): TradeRow[] {
  return d.trades.filter((row) => row.trade !== '');
}

/** What the draft keeps for these rows: never an empty list, so the old form's rules still ask for a work. */
export function tradeRows(rows: TradeRow[]): TradeRow[] {
  return rows.length > 0 ? rows : [{ ...EMPTY_ROW }];
}

/** The name shown for a row: the listed work, or the one he typed. */
export function tradeLabel(row: TradeRow): string {
  return row.trade === OTHER_TRADE ? row.otherName.trim() : row.trade;
}

/** Tap a listed work: picked works are removed, new ones added up to the most the server takes. `full` = nothing changed. */
export function toggleTrade(rows: TradeRow[], name: string): { rows: TradeRow[]; full: boolean } {
  if (rows.some((row) => row.trade === name)) return { rows: rows.filter((row) => row.trade !== name), full: false };
  if (rows.length >= MAX_TRADES) return { rows, full: true };
  return { rows: [...rows, { trade: name, otherName: '', years: null }], full: false };
}

/**
 * A work typed in his own words. A name that is in the list picks the listed work; otherwise it is the
 * one "other" row the old form has (typing another name changes that row).
 */
export function addOwnTrade(rows: TradeRow[], typed: string, listed: readonly string[]): { rows: TradeRow[]; full: boolean } {
  const own = typed.trim().replace(/\s+/g, ' ');
  if (own.length < 2) return { rows, full: false };
  const same = listed.find((name) => name.toLowerCase() === own.toLowerCase());
  if (same) return rows.some((row) => row.trade === same) ? { rows, full: false } : toggleTrade(rows, same);
  if (rows.some((row) => row.trade === OTHER_TRADE)) {
    return { rows: rows.map((row) => (row.trade === OTHER_TRADE ? { ...row, otherName: own } : row)), full: false };
  }
  if (rows.length >= MAX_TRADES) return { rows, full: true };
  return { rows: [...rows, { trade: OTHER_TRADE, otherName: own, years: null }], full: false };
}

// ------------------------------------------------------------------ what is still missing

/** The steps of the connected sign-up, in the remade order. */
export const STEP = { age: 0, work: 1, years: 2, home: 3, travel: 4, salary: 5, when: 6, you: 7, languages: 8, permission: 9, done: 10 } as const;

export interface StepProblem {
  step: number;
  text: string;
}

/** What is still missing on one step, in plain words (null: nothing). The rules are the old form's own. */
export function stepProblem(step: number, d: JobSeekerDraft, todayKey: string): string | null {
  const e = validateJobSeeker(d);
  const keys = Object.keys(e);
  switch (step) {
    case STEP.age:
      return d.ageConfirmed && d.dateOfBirth ? null : 'Please add your date of birth.';
    case STEP.work:
      if (keys.some((k) => /^trade\d+$/.test(k))) return 'Please pick the work you do.';
      if (keys.some((k) => k.startsWith('tradeOther'))) return 'Type the name of your work.';
      if (d.trades.length > MAX_TRADES) return t2('Pick up to {n} kinds of work.', { n: MAX_TRADES });
      return null;
    case STEP.years: {
      const years = keys.filter((k) => k.startsWith('years'));
      if (years.some((k) => e[k] === 'jobSeeker.yearsTooMany')) return 'Years of work cannot be more than 50.';
      return years.length > 0 ? 'Set the years for each work, or tap "I am new".' : null;
    }
    case STEP.home:
      if (e.area) return 'Pick your area from the list.';
      return e.pincode ? 'Type the 6-digit PIN code of your area.' : null;
    case STEP.travel:
      // Any whole number of km up to the server's most.
      return d.travelKm === null || !Number.isInteger(d.travelKm) || d.travelKm < 1 || d.travelKm > WHOLE_KARNATAKA_KM ? 'Please pick how far you can travel.' : null;
    case STEP.salary:
      if (e.salaryMin) return 'Please add the lowest pay you will take.';
      if (e.salaryMax === 'jobSeeker.maxBelowMin') return 'The salary you hope for cannot be less than your lowest salary.';
      return e.salaryMax ? 'Please add the pay you hope for.' : null;
    case STEP.when:
      if (e.shift || !SHIFT_CHOICES.some((shift) => shift === d.shift)) return 'Please pick when you can work.';
      if (!usableStart(d.availableFrom, todayKey)) return 'Please pick when you can start.';
      return e.jobType ? 'Please pick the kind of job.' : null;
    case STEP.you:
      if (e.fullName) return 'Please add your full name.';
      return e.gender ? 'Please pick your gender.' : null;
    case STEP.languages:
      return e.languagesSpoken ? 'Please pick at least one language.' : null;
    default:
      return null;
  }
}

/** The first step with something missing, checked again right before the form is sent. */
export function firstProblem(d: JobSeekerDraft, todayKey: string): StepProblem | null {
  for (let step: number = STEP.age; step <= STEP.languages; step += 1) {
    const text = stepProblem(step, d, todayKey);
    if (text) return { step, text };
  }
  return null;
}

// ------------------------------------------------------------------ what the server refused

export const ALREADY_WITH_TEAM = "This number is already with Laboura's team. Talk to them and they will help you go on.";
export const PARTNER_CODE_REFUSED = 'This partner code does not work. Check it with the person who gave it, or leave it empty.';
export const NOT_SAVED = 'We could not save your details. Please check your answers and try again.';
export const CANNOT_FINISH_HERE = 'Sorry, we could not finish this right now, and nothing was saved. Ask for a call and we will help you.';

/** The server names the field it refused in English, for staff. Each one leads to its step and to our own words. */
const REFUSED: readonly (readonly [RegExp, number, string])[] = [
  [/dateofbirth/i, STEP.age, 'Please check your date of birth.'],
  [/yearsexperience/i, STEP.years, 'Please check the years for each work.'],
  [/trade/i, STEP.work, 'Please check the work you picked.'],
  [/locality|pincode|latitude|longitude/i, STEP.home, 'Please check your area and PIN code.'],
  [/traveldistance/i, STEP.travel, 'Please pick how far you can go.'],
  [/salary/i, STEP.salary, 'Please check the salary you typed.'],
  [/availablefrom|shiftpreference|jobtype/i, STEP.when, 'Please check when you can work and the kind of job.'],
  [/language/i, STEP.languages, 'Please pick the languages you speak.'],
  [/aadhaar/i, STEP.you, 'Do not type an Aadhaar number here. Please check your name.'],
  [/\bname\b|gender/i, STEP.you, 'Please check your name and gender.'],
];

export type RegisterProblem =
  | { kind: 'already'; text: string }
  | { kind: 'under18' }
  /** The account already has a job seeker profile: open it. */
  | { kind: 'exists' }
  | { kind: 'step'; step: number; text: string }
  | { kind: 'other'; text: string };

/** A refused sign-up in plain words. The server's own English message is for staff and is never shown. */
export function registerProblem(t: T, err: unknown): RegisterProblem {
  if (!isApiError(err) || err.isNetworkError) return { kind: 'other', text: errorText(t, err) };
  const code = err.code;
  const field = err.field<unknown>('field');
  const said = `${typeof field === 'string' ? field : ''} ${err.messages.join(' ')}`;
  if (code === 'UNDER_18' || /at least \d+ years old/i.test(said)) return { kind: 'under18' };
  if (code === 'PROFILE_EXISTS') return { kind: 'exists' };
  if (field === 'referralCode' || code === 'REFERRAL_UNUSABLE') return { kind: 'step', step: STEP.permission, text: PARTNER_CODE_REFUSED };
  // A record the team made on a call: 409 "Already registered — open it" (never joined to a PIN account).
  if (/already registered/i.test(said) || (err.status === 409 && code === 'VALIDATION_FAILED')) return { kind: 'already', text: ALREADY_WITH_TEAM };
  if (code === 'VALIDATION_FAILED') {
    const hit = REFUSED.find(([pattern]) => pattern.test(said));
    return hit ? { kind: 'step', step: hit[1], text: hit[2] } : { kind: 'other', text: NOT_SAVED };
  }
  // A server that still wants a code for a sign-up: this build cannot send one.
  if (code === 'STEP_UP_REQUIRED' || (code !== null && code.startsWith('OTP_'))) return { kind: 'other', text: CANNOT_FINISH_HERE };
  return { kind: 'other', text: errorText(t, err) };
}

/** A failed call in the app's own words; a refusal written for staff becomes a plain "try again". */
export function plainError(t: T, err: unknown): string {
  if (isApiError(err) && !err.isNetworkError && err.code === 'VALIDATION_FAILED') return t('common.error');
  return errorText(t, err);
}

// ------------------------------------------------------------------ the signed-in person

/** The account's job seeker profile: the open one when it is a job seeker, else the first one it has. */
export function jobSeekerProfile(account: CustomerAccount | null, active: ProfileSummary | null): ProfileSummary | null {
  if (active?.kind === 'job_seeker') return active;
  return account?.profiles.find((p) => p.kind === 'job_seeker') ?? null;
}

export interface MyJobSeeker {
  account: CustomerAccount | null;
  /** The signed-in person's own job seeker profile; null while the account loads and when there is none. */
  profile: ProfileSummary | null;
  loading: boolean;
  /** The account could not be loaded. */
  error: unknown;
  retry: () => void;
}

/** For the connected Home and Me: the person's job seeker profile. With none (or signed out) they go to the start. */
export function useMyJobSeeker(): MyJobSeeker {
  const router = useRouter();
  const { status, account, accountError, activeProfile, refreshAccount } = useAuth();
  const profile = jobSeekerProfile(account, activeProfile);
  const missing = status === 'signed_out' || (status === 'signed_in' && account !== null && profile === null);
  useEffect(() => {
    if (missing) router.replace(routes.start);
  }, [missing, router]);
  const failed = !missing && profile === null && Boolean(accountError);
  return {
    account,
    profile,
    loading: !missing && profile === null && !failed,
    error: failed ? accountError : null,
    retry: () => void refreshAccount(),
  };
}

/** The mobile number as the app shows it: the last 4 digits only ("+91 ••••••4321"). */
export function maskedPhone(account: CustomerAccount | null): string | null {
  return account?.phoneLast4 ? `+91 ••••••${account.phoneLast4}` : null;
}
