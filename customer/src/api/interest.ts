/**
 * "Jobs for me", "People for my vacancy" and "Interested" (25 Dec 2026). The server may have it switched
 * off: GET /config `jobsAndPeople` is then false or missing, and the calls answer 404 (FEATURE_OFF, or a
 * plain 404 from an older server).
 *
 * Only the fields below are read. Anything else a server might send (a name, an address, a number, a
 * code) is dropped here and never reaches a screen.
 */
import type { ApiClient } from './client';
import type { ApiError } from './errors';
import type { ProfileHome } from './types';

// ------------------------------------------------------------ app types

/** Who said "Interested": nobody, the person using the app, the other side, or both. */
export type Interest = 'none' | 'you' | 'other_side' | 'both';
const INTERESTS: readonly Interest[] = ['none', 'you', 'other_side', 'both'];

/** Why no jobs are listed. `other` = a reason this app does not know yet. */
export type JobsWaiting = 'consent' | 'details' | 'placed' | 'offer_open' | 'paused' | 'other';
const JOBS_WAITING: readonly JobsWaiting[] = ['consent', 'details', 'placed', 'offer_open', 'paused'];

/** Why no people are listed. `other` = a reason this app does not know yet. */
export type PeopleWaiting = 'not_confirmed' | 'not_approved' | 'fee_due' | 'paused' | 'full' | 'closed' | 'other';
const PEOPLE_WAITING: readonly PeopleWaiting[] = ['not_confirmed', 'not_approved', 'fee_due', 'paused', 'full', 'closed'];

/** Where a job or a person is outside what was asked for (owner, 28 Dec 2026: it is shown all the same). */
export type MatchNote =
  | { code: 'distance'; distanceKm: number; limitKm: number }
  | { code: 'pay'; payUpToPaise: number; wantedPaise: number }
  | { code: 'shift'; shift: string }
  | { code: 'start'; date: string };

/** A job that suits the person. The business is not named: its name comes when the interview is fixed. */
export interface SuitableJob {
  id: string;
  trade: string;
  roleTitle: string | null;
  businessKind: string | null;
  area: string | null;
  /** Pay for a month, in paise. */
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  shift: string | null;
  workingHours: string | null;
  weeklyOff: string | null;
  extras: string[];
  distanceKm: number | null;
  interest: Interest;
  /** Only ever `false`: an open job in the person's work that is outside what they asked. An older server sends neither. */
  fits?: boolean;
  notes?: MatchNote[];
}

export interface SuitableJobsPage {
  page: number;
  pageSize: number;
  total: number;
  waiting: JobsWaiting | null;
  /** False = a preview: the sign-up is not finished, so "Interested" is not possible yet. */
  canSayInterested: boolean;
  jobs: SuitableJob[];
  /** With no job: the open jobs in the person's own work that one answer keeps away. */
  almost?: AlmostJobs[];
  /** With no open job in the person's work: open jobs of other works. "Interested" needs the work to be added first. An older server does not send it. */
  otherOpenings?: SuitableJob[];
}

export interface AlmostJobs {
  reason: 'pay' | 'distance' | 'shift';
  jobs: number;
  payUpToPaise: number | null;
  nearestKm: number | null;
}

/** A person who suits a vacancy: the first name only, and no way to reach them. */
export interface SuitablePerson {
  /** The server's own reference for this person and vacancy (not an ID of the person). */
  ref: string;
  firstName: string;
  age: number | null;
  trade: string;
  yearsExperience: number | null;
  languages: string[];
  distanceKm: number | null;
  shift: string | null;
  interest: Interest;
  fits?: boolean;
  notes?: MatchNote[];
  /** What he wants besides the pay. An older server does not send it. */
  wants?: string[];
}

export interface SuitablePeoplePage {
  page: number;
  pageSize: number;
  total: number;
  waiting: PeopleWaiting | null;
  people: SuitablePerson[];
}

/** How many people one live vacancy has. Counts only. `suit` leaves out the people both sides said yes to. */
export interface PeopleCount {
  vacancyId: string;
  suit: number;
  theyInterested: number;
  youInterested: number;
  both: number;
}

/** Part of CustomerApi. "Say" and "take back" may be sent again safely: the server answers the state after it. */
export interface InterestApi {
  /** GET …/suitable-jobs: the jobs that suit me, nearest first. */
  suitableJobs(profileId: string, page: number): Promise<SuitableJobsPage>;
  sayInterestedInJob(profileId: string, jobId: string): Promise<Interest>;
  takeBackInterestInJob(profileId: string, jobId: string): Promise<Interest>;
  /** GET …/vacancies/:id/suitable-people: the people who suit one of my vacancies. */
  suitablePeople(profileId: string, vacancyId: string, page: number): Promise<SuitablePeoplePage>;
  /** GET …/people-counts: null from an older server. */
  peopleCounts(profileId: string): Promise<PeopleCount[] | null>;
  sayInterestedInPerson(profileId: string, vacancyId: string, ref: string): Promise<Interest>;
  takeBackInterestInPerson(profileId: string, vacancyId: string, ref: string): Promise<Interest>;
}

export const interestQueryKeys = {
  jobs: (profileId: string) => ['suitable-jobs', profileId] as const,
  counts: (profileId: string) => ['suitable-people', profileId, 'counts'] as const,
  people: (profileId: string, vacancyId: string) => ['suitable-people', profileId, vacancyId] as const,
};

/** The page after this one, or undefined when everything is loaded. */
export function nextPage(last: { page: number; pageSize: number; total: number }, rows: number): number | undefined {
  return rows > 0 && last.page * last.pageSize < last.total ? last.page + 1 : undefined;
}

// ------------------------------------------------------------ wire → app

type Wire = Record<string, unknown>;

const rec = (v: unknown): Wire => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Wire) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const words = (v: unknown): string[] => list(v).flatMap((x) => str(x) ?? []);

function toInterest(v: unknown, otherwise: Interest = 'none'): Interest {
  return INTERESTS.find((x) => x === v) ?? otherwise;
}

/** A reason this app does not know is still a reason: nothing is listed then. */
function toWaiting<W extends string>(known: readonly W[], v: unknown): W | 'other' | null {
  if (v === null || v === undefined) return null;
  return known.find((x) => x === v) ?? 'other';
}

function toNote(raw: unknown): MatchNote[] {
  const n = rec(raw);
  if (n.code === 'distance') {
    const distanceKm = num(n.distanceKm);
    const limitKm = num(n.limitKm);
    return distanceKm === null || limitKm === null ? [] : [{ code: 'distance', distanceKm, limitKm }];
  }
  if (n.code === 'pay') {
    const payUpToPaise = num(n.payUpToPaise);
    const wantedPaise = num(n.wantedPaise);
    return payUpToPaise === null || wantedPaise === null ? [] : [{ code: 'pay', payUpToPaise, wantedPaise }];
  }
  if (n.code === 'shift') {
    const shift = str(n.shift);
    return shift === null ? [] : [{ code: 'shift', shift }];
  }
  const date = n.code === 'start' ? str(n.date) : null;
  return date !== null && !Number.isNaN(Date.parse(date)) ? [{ code: 'start', date }] : [];
}

/** Everything is a fit unless the server says `false`. */
const toFit = (w: Wire): { fits?: false; notes?: MatchNote[] } => (w.fits === false ? { fits: false, notes: list(w.notes).flatMap(toNote) } : {});

function toJob(raw: unknown): SuitableJob[] {
  const j = rec(raw);
  const id = str(j.id);
  if (!id) return [];
  return [
    {
      id,
      trade: str(j.trade) ?? '',
      roleTitle: str(j.roleTitle),
      businessKind: str(j.businessKind),
      area: str(j.area),
      salaryMinPaise: num(j.salaryMinPaise),
      salaryMaxPaise: num(j.salaryMaxPaise),
      shift: str(j.shift),
      workingHours: str(j.workingHours),
      weeklyOff: str(j.weeklyOff),
      extras: words(j.extras),
      distanceKm: num(j.distanceKm),
      interest: toInterest(j.interest),
      ...toFit(j),
    },
  ];
}

function toPerson(raw: unknown): SuitablePerson[] {
  const p = rec(raw);
  const ref = str(p.ref);
  if (!ref) return [];
  return [
    {
      ref,
      firstName: str(p.firstName) ?? '',
      age: num(p.age),
      trade: str(p.trade) ?? '',
      yearsExperience: num(p.yearsExperience),
      languages: words(p.languages),
      distanceKm: num(p.distanceKm),
      shift: str(p.shift),
      interest: toInterest(p.interest),
      ...(Array.isArray(p.wants) ? { wants: words(p.wants) } : {}),
      ...toFit(p),
    },
  ];
}

function toAlmost(raw: unknown): AlmostJobs[] {
  const a = rec(raw);
  const jobs = num(a.jobs);
  if ((a.reason !== 'pay' && a.reason !== 'distance' && a.reason !== 'shift') || !jobs) return [];
  return [{ reason: a.reason, jobs, payUpToPaise: num(a.payUpToPaise), nearestKm: num(a.nearestKm) }];
}

export function toSuitableJobs(raw: unknown, page: number): SuitableJobsPage {
  const w = rec(raw);
  const waiting = toWaiting(JOBS_WAITING, w.waiting);
  const jobs = waiting === null ? list(w.jobs).flatMap(toJob) : [];
  return { page: num(w.page) ?? page, pageSize: num(w.pageSize) ?? jobs.length, total: num(w.total) ?? jobs.length, waiting, canSayInterested: w.canSayInterested === true, jobs, almost: list(w.almost).flatMap(toAlmost), ...(waiting === null && Array.isArray(w.otherOpenings) ? { otherOpenings: list(w.otherOpenings).flatMap(toJob) } : {}) };
}

export function toPeopleCounts(raw: unknown): PeopleCount[] {
  return list(rec(raw).vacancies).flatMap((row) => {
    const c = rec(row);
    const vacancyId = str(c.vacancyId);
    return vacancyId ? [{ vacancyId, suit: num(c.suit) ?? 0, theyInterested: num(c.theyInterested) ?? 0, youInterested: num(c.youInterested) ?? 0, both: num(c.both) ?? 0 }] : [];
  });
}

export function toSuitablePeople(raw: unknown, page: number): SuitablePeoplePage {
  const w = rec(raw);
  const waiting = toWaiting(PEOPLE_WAITING, w.waiting);
  const people = waiting === null ? list(w.people).flatMap(toPerson) : [];
  return { page: num(w.page) ?? page, pageSize: num(w.pageSize) ?? people.length, total: num(w.total) ?? people.length, waiting, people };
}

// ------------------------------------------------------------ live

export function liveInterestApi({ api, profilePath }: { api: ApiClient; profilePath: (profileId: string) => string }): InterestApi {
  const enc = encodeURIComponent;
  const jobs = (p: string) => `${profilePath(p)}/suitable-jobs`;
  const people = (p: string, v: string) => `${profilePath(p)}/vacancies/${enc(v)}/suitable-people`;
  const said = async (path: string) => toInterest(rec(await api.post<unknown>(path)).interest, 'you');
  const takenBack = async (path: string) => toInterest(rec(await api.delete<unknown>(path)).interest);
  return {
    suitableJobs: async (p, page) => toSuitableJobs(await api.get<unknown>(`${jobs(p)}?page=${page}`), page),
    sayInterestedInJob: (p, jobId) => said(`${jobs(p)}/${enc(jobId)}/interest`),
    takeBackInterestInJob: (p, jobId) => takenBack(`${jobs(p)}/${enc(jobId)}/interest`),
    suitablePeople: async (p, v, page) => toSuitablePeople(await api.get<unknown>(`${people(p, v)}?page=${page}`), page),
    peopleCounts: async (p) => {
      try {
        return toPeopleCounts(await api.get<unknown>(`${profilePath(p)}/people-counts`));
      } catch (err) {
        // An older server does not count, or the lists are switched off: the pages then show no number.
        if ((err as ApiError).status === 404) return null;
        throw err;
      }
    },
    sayInterestedInPerson: (p, v, ref) => said(`${people(p, v)}/${enc(ref)}/interest`),
    takeBackInterestInPerson: (p, v, ref) => takenBack(`${people(p, v)}/${enc(ref)}/interest`),
  };
}

// ------------------------------------------------------------ pretend data (local development and tests only)

interface MockCtx {
  wait: <T>(value: T | (() => T)) => Promise<T>;
  fail: (status: number, code: string, message: string, extra?: object) => ApiError;
  home: (profileId: string) => ProfileHome | undefined;
}

const MOCK_PAGE = 2;

const mockJob = (id: string, over: Partial<SuitableJob>): SuitableJob => ({
  id, trade: 'Cook', roleTitle: null, businessKind: 'restaurant_hotel', area: 'BTM Layout', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000,
  shift: 'day', workingHours: null, weeklyOff: null, extras: [], distanceKm: 1.4, interest: 'none', ...over,
});
const MOCK_JOBS: readonly SuitableJob[] = [
  mockJob('job-1', { extras: ['food'] }),
  mockJob('job-2', { area: 'JP Nagar', businessKind: 'bakery', distanceKm: 3.2, interest: 'other_side' }),
  mockJob('job-3', { area: 'Jayanagar', distanceKm: 9, fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 8 }] }),
];

const mockPerson = (ref: string, over: Partial<SuitablePerson>): SuitablePerson => ({
  ref, firstName: 'Kiran', age: 29, trade: 'Cook', yearsExperience: 3, languages: ['Kannada', 'Telugu'], distanceKm: 1.9, shift: 'day', interest: 'none', ...over,
});
const MOCK_PEOPLE: readonly SuitablePerson[] = [
  mockPerson('person-1', {}),
  mockPerson('person-2', { firstName: 'Suma', age: 31, yearsExperience: 6, languages: ['Kannada'], distanceKm: 2.7, interest: 'other_side' }),
  mockPerson('person-3', { firstName: 'Anil', age: 24, yearsExperience: 2, languages: ['Hindi'], distanceKm: 9, fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 8 }] }),
];

/** Pretend jobs and people; what was said stays for the session. */
export function mockInterestApi(ctx: MockCtx): InterestApi {
  const said: Record<string, Interest> = {};
  const now = (key: string, start: Interest) => said[key] ?? start;
  const say = (key: string, start: Interest): Interest => (said[key] = ['other_side', 'both'].includes(now(key, start)) ? 'both' : 'you');
  const takeBack = (key: string, start: Interest): Interest => {
    const before = now(key, start);
    if (before === 'both') throw ctx.fail(409, 'ALREADY_BOTH', 'Both sides already said Interested');
    return (said[key] = before === 'other_side' ? 'other_side' : 'none');
  };
  const cut = <T,>(rows: readonly T[], page: number) => rows.slice((page - 1) * MOCK_PAGE, page * MOCK_PAGE);

  const seeker = (p: string) => {
    const home = ctx.home(p);
    if (!home || home.kind !== 'job_seeker') throw ctx.fail(404, 'PROFILE_NOT_FOUND', 'Not found');
    return home;
  };
  const business = (p: string) => {
    const home = ctx.home(p);
    if (!home || home.kind !== 'business') throw ctx.fail(404, 'PROFILE_NOT_FOUND', 'Not found');
    return home;
  };
  const finished = (p: string) => {
    const home = seeker(p);
    return home.steps.idCheck === 'done' && home.payment.status === 'paid';
  };
  const job = (id: string) => {
    const row = MOCK_JOBS.find((x) => x.id === id);
    if (!row) throw ctx.fail(409, 'NO_LONGER_SUITABLE', 'No longer suitable');
    return row;
  };
  const person = (ref: string) => {
    const row = MOCK_PEOPLE.find((x) => x.ref === ref);
    if (!row) throw ctx.fail(409, 'NO_LONGER_SUITABLE', 'No longer suitable');
    return row;
  };
  const jobKey = (p: string, id: string) => `${p}/${id}`;
  const personKey = (p: string, v: string, ref: string) => `${p}/${v}/${ref}`;

  return {
    suitableJobs: (p, page) =>
      ctx.wait((): SuitableJobsPage => {
        const home = seeker(p);
        const waiting: JobsWaiting | null = home.steps.consent !== 'done' ? 'consent' : home.offer || home.interview ? 'offer_open' : home.guarantee.status === 'placed' ? 'placed' : null;
        const rows = waiting ? [] : MOCK_JOBS;
        return { page, pageSize: MOCK_PAGE, total: rows.length, waiting, canSayInterested: !waiting && finished(p), jobs: cut(rows, page).map((x) => ({ ...x, interest: now(jobKey(p, x.id), x.interest) })) };
      }),
    sayInterestedInJob: (p, id) =>
      ctx.wait(() => {
        if (!finished(p)) throw ctx.fail(409, 'SIGN_UP_NOT_FINISHED', 'Sign-up not finished');
        return say(jobKey(p, id), job(id).interest);
      }),
    takeBackInterestInJob: (p, id) =>
      ctx.wait(() => {
        seeker(p);
        return takeBack(jobKey(p, id), job(id).interest);
      }),
    suitablePeople: (p, v, page) =>
      ctx.wait((): SuitablePeoplePage => {
        const waiting: PeopleWaiting | null = business(p).tracker.approval !== 'approved' ? 'not_approved' : null;
        const rows = waiting ? [] : MOCK_PEOPLE;
        return { page, pageSize: MOCK_PAGE, total: rows.length, waiting, people: cut(rows, page).map((x) => ({ ...x, interest: now(personKey(p, v, x.ref), x.interest) })) };
      }),
    peopleCounts: (p) =>
      ctx.wait(() => {
        const open = business(p).tracker.approval === 'approved';
        return business(p).vacancies.filter((v) => v.status === 'open').map((v) => ({ vacancyId: v.id, suit: open ? MOCK_PEOPLE.filter((x) => now(personKey(p, v.id, x.ref), x.interest) !== 'both').length : 0, theyInterested: open ? MOCK_PEOPLE.filter((x) => now(personKey(p, v.id, x.ref), x.interest) === 'other_side').length : 0, youInterested: 0, both: 0 }));
      }),
    sayInterestedInPerson: (p, v, ref) =>
      ctx.wait(() => {
        business(p);
        return say(personKey(p, v, ref), person(ref).interest);
      }),
    takeBackInterestInPerson: (p, v, ref) =>
      ctx.wait(() => {
        business(p);
        return takeBack(personKey(p, v, ref), person(ref).interest);
      }),
  };
}
