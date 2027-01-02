import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { DetailsLockReason, DetailsValue, InterviewType, JobSeekerHome, Journey, ProfileDetails, ProfileHome, TradeYears } from '@/api/types';
import { useOfflineCopy } from '@/lib/useOfflineQuery';
import type { ScreenName } from '../nav';
import { asLoad, toLoad, useAct, type Act, type Load, type Words } from './core';
import { useJourney, type Application } from './useApplications';
import { daysFrom } from './when';
import { directionsUrl } from './words';

/** One profile's home as the server answers it, with the copy saved on the phone when there is no internet. */
export function useHome<K extends ProfileHome['kind']>(profileId: string, kind: K): Load<Extract<ProfileHome, { kind: K }>> & { /** The copy on the phone shows, saved then (ms). */ savedAt: number | null } {
  type H = Extract<ProfileHome, { kind: K }>;
  const api = useCustomerApi();
  const query = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const copy = useOfflineCopy(profileId ? `home-${profileId}` : null, query);
  const load = toLoad(query, (home) => (home.kind === kind ? (home as H) : null), { ready: profileId !== '' });
  if (load.data || !copy.data || copy.data.kind !== kind) return { ...load, savedAt: null };
  return { ...load, data: copy.data as H, loading: false, error: null, savedAt: copy.offlineSince };
}

// ------------------------------------------------------------------ what the person saved

export interface SeekerFacts {
  name: string | null;
  works: { name: string; years: number | null }[];
  area: string | null;
  travelKm: number | null;
  /** Least and most pay, paise. */
  payMinPaise: number | null;
  payMaxPaise: number | null;
  daily: boolean;
  shift: string | null;
  jobType: string | null;
  languages: string[];
  availableFrom: string | null;
  wantedExtras: string[];
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).flatMap((x) => text(x) ?? []) : []);

/** Only what the server sent; a detail the person never gave is null. */
export function seekerFacts(details: ProfileDetails | null): SeekerFacts {
  const v = details?.values ?? {};
  const rows: unknown[] = Array.isArray(v.trades) ? v.trades : [];
  return {
    name: text(v.name),
    works: rows.flatMap((row) => {
      if (typeof row !== 'object' || row === null) return [];
      const { trade, otherName, years } = row as Partial<TradeYears>;
      const name = trade === 'other' ? text(otherName) : text(trade);
      return name ? [{ name, years: typeof years === 'number' ? years : null }] : [];
    }),
    area: text(v.locality),
    travelKm: count(v.travelDistanceKm),
    payMinPaise: count(v.minSalary),
    payMaxPaise: count(v.maxSalary),
    daily: v.salaryPeriod === 'daily',
    shift: text(v.shiftPreference),
    jobType: text(v.jobType),
    languages: texts(v.spokenLanguages),
    availableFrom: text(v.availableFrom)?.slice(0, 10) ?? null,
    wantedExtras: texts(v.wantedExtras),
  };
}

/** Why a detail cannot be changed here: then "Ask us to change" (`useTeamMessage`). */
export const LOCK_WORDS: Readonly<Record<DetailsLockReason, string>> = {
  id_verified: 'Checked from your ID. Message us to change it.',
  id_checking: 'We are checking your ID now. You can change this after that.',
  paid: 'This was fixed when you paid. Message us to change it.',
  agreement_signed: 'This was fixed when you signed the agreement. Message us to change it.',
  owner_only: 'Only the owner of the business can change this.',
};

const DETAIL_WORDS: Words = { FIELD_LOCKED: ['This cannot be changed here any more. Message us and we will change it.', true], UNDER_18: 'Laboura is for people of 18 years or older.' };

export interface DetailsNow extends Load<ProfileDetails> {
  /** Null: it can be changed. */
  lockOf: (field: string) => string | null;
  /** Saved, but our team looks at it first. */
  waiting: (field: string) => boolean;
  /** Only what changed, by the server's names. */
  save: Act<[changes: Record<string, DetailsValue>], ProfileDetails>;
}

/** My own details (J46, B35, R17): values, what is locked and why, and saving. */
export function useDetails(profileId: string): DetailsNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const queryKey = ['details', profileId];
  const load = asLoad<ProfileDetails>(useQuery({ queryKey, queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
  return {
    ...load,
    lockOf: (field) => {
      const why = load.data?.canEdit === false ? 'owner_only' : load.data?.locked[field];
      return why ? LOCK_WORDS[why] : null;
    },
    waiting: (field) => Boolean(load.data?.pending?.[field]),
    save: useAct(
      async (changes: Record<string, DetailsValue>) => {
        const next = await api.updateProfileDetails(profileId, changes);
        client.setQueryData(queryKey, next);
        return next;
      },
      // A work, an area or a distance changes the list of jobs; a name changes the home.
      { words: DETAIL_WORDS, after: () => [queryKeys.home(profileId), ['suitable-jobs', profileId], ['shop-check', profileId]].forEach((key) => void client.invalidateQueries({ queryKey: key })) },
    ),
  };
}

// ------------------------------------------------------------------ the home's card

export interface Meeting {
  startsAt: string;
  trade: string | null;
  business: string | null;
  address: string | null;
  map: string | null;
  interviewType: InterviewType | null;
  /** 0 today, 1 tomorrow. */
  inDays: number;
}

/** The next fixed interview, from the app's own matches or from staff. */
export function nextMeeting(home: JobSeekerHome | null, fixed: Match | null, now: number): Meeting | null {
  const at = fixed?.meeting?.startsAt;
  if (fixed && at) {
    const p = fixed.place;
    return { startsAt: at, trade: fixed.job.trade || null, business: p?.name ?? null, address: p?.address ?? p?.area ?? null, map: p ? directionsUrl(p) : null, interviewType: null, inDays: daysFrom(at, now) };
  }
  const iv = home?.interview;
  return iv ? { startsAt: iv.startsAt, trade: iv.trade ?? null, business: iv.businessName, address: iv.address || null, map: directionsUrl(iv), interviewType: iv.interviewType ?? null, inDays: daysFrom(iv.startsAt, now) } : null;
}

export interface JobFound {
  trade: string | null;
  business: string | null;
  joiningDate: string | null;
  salaryPaise: number | null;
  map: string | null;
  joined: boolean;
}

/** The job this person got, as the business said it. Null while only the person said so. */
export function jobFound(journey: Journey | null): JobFound | null {
  const steps = [...(journey?.entries ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const joined = steps.find((e) => e.kind === 'joined');
  const selected = steps.find((e) => e.kind === 'interview_done' && e.result === 'selected');
  const e = joined ?? selected;
  if (!e) return null;
  return { trade: e.trade ?? selected?.trade ?? null, business: e.businessName, joiningDate: joined?.joiningDate ?? selected?.joiningDate ?? null, salaryPaise: joined?.selectedSalaryPaise ?? selected?.selectedSalaryPaise ?? null, map: directionsUrl(e), joined: joined !== undefined };
}

/** Which Home shows (J10 to J10i). The first that is true wins: what stops the person, then the nearest thing to do. */
export type SeekerHomeName = Extract<ScreenName, 'J10-Home' | 'J10b-HomeApplied' | 'J10c-HomePicked' | 'J10d-HomeInterview' | 'J10e-HomeGotTheJob' | 'J10f-HomeMoneyBack' | 'J10h-HomeChecking' | 'J10i-HomePaid'>;
export function seekerHome({ home, meeting, job, applications }: { home: JobSeekerHome; meeting: Meeting | null; job: JobFound | null; applications: readonly Application[] }): SeekerHomeName {
  if (meeting && meeting.inDays <= 1) return 'J10d-HomeInterview';
  if (job || home.guarantee.status === 'placed') return 'J10e-HomeGotTheJob';
  if (home.refund?.status === 'due') return 'J10f-HomeMoneyBack';
  if (applications.some((a) => a.state === 'invited' || a.state === 'offer' || a.state === 'pick_time')) return 'J10c-HomePicked';
  if (home.payment.status === 'confirming') return 'J10h-HomeChecking';
  if (home.payment.status === 'paid' && home.steps.idCheck !== 'done') return 'J10i-HomePaid';
  if (meeting) return 'J10d-HomeInterview';
  return applications.some((a) => a.group === 'waiting') ? 'J10b-HomeApplied' : 'J10-Home';
}

export interface SeekerNow {
  home: ReturnType<typeof useHome<'job_seeker'>>;
  details: DetailsNow;
  facts: SeekerFacts;
  journey: Load<Journey>;
  job: JobFound | null;
  /** The gold tag: only the server's own ID check. */
  verified: boolean;
  /** The fee the server names; null on an older server. Before the first Apply nothing asks for it. */
  feePaise: number | null;
  /** "Nothing more to pay". */
  paidInFull: boolean;
  /** Blocks everything else, in this order: X05, X06. Null: nothing does. */
  first: ScreenName | null;
}

export function useSeeker(profileId: string): SeekerNow {
  const home = useHome(profileId, 'job_seeker');
  const details = useDetails(profileId);
  const journey = useJourney(profileId);
  const h = home.data;
  return {
    home,
    details,
    facts: seekerFacts(details.data),
    journey,
    job: jobFound(journey.data),
    verified: h?.steps.idCheck === 'done',
    feePaise: h?.money?.feePaise ?? null,
    paidInFull: h?.money ? h.money.state === 'full' : h?.payment.status === 'paid',
    first: h?.guarantee.status === 'deactivated' ? 'X05-OnHold' : h?.legal?.needsReconsent ? 'X06-NewTerms' : null,
  };
}
