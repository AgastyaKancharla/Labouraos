import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { interestQueryKeys, nextPage, type AlmostJobs, type Interest, type JobsWaiting, type SuitableJobsPage } from '@/api/interest';
import type { ScreenName } from '../nav';
import { line, problemOf, toLoad, useAct, type Act, type Line, type Load, type Problem } from './core';
import { useSaidNo } from './saidNo';
import { JOB_WORDS, once, toJob, useKeepLooking, useMore, type Job } from './interest';
import { switchOf, useFlags } from './useFlags';

/** Why no job is listed, in words, and the page that puts it right. Null page: "Message us". */
export const JOBS_WAITING: Readonly<Record<JobsWaiting, { title: Line; body: Line; to: ScreenName }>> = {
  consent: { title: line('Your permission is needed first'), body: line('Say that we may show your profile to businesses. Then you see the jobs.'), to: 'J07-ProfileReady' },
  details: { title: line('Some of your details are missing'), body: line('We need your work and your area. If your work is new to us, our team adds it first.'), to: 'J46-EditProfile' },
  placed: { title: line('You have a job'), body: line('Other jobs do not show while you have a job from Laboura.'), to: 'J31-Applications' },
  offer_open: { title: line('Your interview comes first'), body: line('Other jobs do not show while an interview waits for you.'), to: 'J31-Applications' },
  paused: { title: line('Jobs are not showing for you now'), body: line('Message us to know why and what to do next.'), to: 'H04-Chat' },
  other: { title: line('Jobs are not showing for you now'), body: line('Message us to know why and what to do next.'), to: 'H04-Chat' },
};

/** What one answer keeps away (J16), and the detail to change. */
export function almostLine(a: AlmostJobs): { text: Line; change: 'minSalary' | 'travelDistanceKm' | 'shiftPreference' } {
  const n = a.jobs;
  if (a.reason === 'pay') return { text: line(n === 1 ? '1 job near you pays up to {pay} a month. You asked for more.' : '{n} jobs near you pay up to {pay} a month. You asked for more.', { n, pay: `₹${Math.round((a.payUpToPaise ?? 0) / 100).toLocaleString('en-IN')}` }), change: 'minSalary' };
  if (a.reason === 'distance') return { text: line(n === 1 ? '1 job is {km} km away, farther than you said.' : '{n} jobs are farther than you said. The nearest is {km} km away.', { n, km: a.nearestKm ?? 0 }), change: 'travelDistanceKm' };
  return { text: line(n === 1 ? '1 job near you has another shift.' : '{n} jobs near you have another shift.', { n }), change: 'shiftPreference' };
}

export interface JobFilter {
  /** Names of works; empty = all. */
  trades?: readonly string[];
  /** Least pay a month, in rupees. */
  minPay?: number | null;
  maxKm?: number | null;
  shift?: string | null;
  extras?: readonly string[];
  /** Words of the search box: in the work, the job's name or the area. */
  words?: string;
  sort?: 'near' | 'pay' | null;
}

/** Filter and sort on the phone, over what is loaded (J13, J15): the server has no search. A detail that was not sent never hides a job by distance. */
export function filterJobs(jobs: readonly Job[], f: JobFilter): Job[] {
  const q = f.words?.trim().toLowerCase() ?? '';
  const trades = (f.trades ?? []).map((x) => x.toLowerCase());
  const rows = jobs.filter(
    (j) =>
      (trades.length === 0 || trades.includes(j.trade.toLowerCase())) &&
      (!f.minPay || (j.salaryMaxPaise ?? j.salaryMinPaise ?? 0) >= f.minPay * 100) &&
      (!f.maxKm || j.distanceKm === null || j.distanceKm <= f.maxKm) &&
      (!f.shift || f.shift === 'any' || j.shift === null || j.shift === f.shift || j.shift === 'any') &&
      (f.extras ?? []).every((extra) => j.extras.includes(extra)) &&
      (!q || [j.trade, j.roleTitle, j.area].some((text) => text?.toLowerCase().includes(q))),
  );
  if (f.sort === 'near') return [...rows].sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  if (f.sort === 'pay') return [...rows].sort((a, b) => (b.salaryMaxPaise ?? b.salaryMinPaise ?? 0) - (a.salaryMaxPaise ?? a.salaryMinPaise ?? 0));
  return rows;
}

export interface JobsNow extends Load<Job[]> {
  jobs: Job[];
  /** Jobs of other works. Applying needs the work added first: `problem.code` is WORK_NOT_ADDED. */
  otherOpenings: Job[];
  /** Of all pages; only the person's own works. */
  total: number | null;
  /** Why nothing is listed. */
  waiting: (typeof JOBS_WAITING)[JobsWaiting] | null;
  almost: AlmostJobs[];
  /** Businesses that want this person. Always complete: the server puts them on page 1. */
  invites: Job[];
  more: { has: boolean; loading: boolean; load: () => void; error: Problem | null };
  /** False: the sign-up is not finished; `beforeApply(home)` says which page comes first. */
  canApply: boolean;
  /** Sends the application (or the yes to an invite). `both`: the business said yes too. */
  apply: Act<[jobId: string], Interest>;
  /** Takes it back, as long as the business has not said yes. */
  takeBack: Act<[jobId: string], Interest>;
  /** "No, thanks" to a business that picked this person, and its Undo (`no: false`). Never a hit. */
  sayNo: Act<[jobId: string, no: boolean], void>;
}

/** The open jobs for this person, and applying. Never the business's name: it comes with a fixed interview. */
export function useJobs(profileId: string): JobsNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const now = useFlags();
  const on = switchOf(now, 'jobs');
  const queryKey = interestQueryKeys.jobs(profileId);
  const list = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => api.suitableJobs(profileId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: SuitableJobsPage) => nextPage(last, last.jobs.length),
    enabled: on === true && profileId !== '',
  });
  const own = now.flags.payToApply;
  const saidNo = useSaidNo();
  const first = list.data?.pages[0] ?? null;
  const jobs = once(list.data?.pages.flatMap((page) => page.jobs) ?? [], (j) => j.id)
    .map(toJob)
    .filter((j) => own || !saidNo.has(`job:${j.id}`));

  /** The answer shows at once, before the list is asked again. */
  const keep = (jobId: string, interest: Interest): Interest => {
    const put = (rows: SuitableJobsPage['jobs']) => rows.map((row) => (row.id === jobId ? { ...row, interest } : row));
    client.setQueryData<InfiniteData<SuitableJobsPage, number>>(queryKey, (old) => old && { ...old, pages: old.pages.map((page) => ({ ...page, jobs: put(page.jobs), ...(page.otherOpenings ? { otherOpenings: put(page.otherOpenings) } : {}) })) });
    return interest;
  };
  const options = { words: JOB_WORDS, after: () => void client.invalidateQueries({ queryKey }) };
  const load = toLoad(list, () => jobs, { on, ready: profileId !== '', reason: 'Jobs open here soon' });
  return {
    ...load,
    jobs,
    otherOpenings: (first?.otherOpenings ?? []).map(toJob),
    total: first ? first.total : null,
    waiting: first?.waiting ? JOBS_WAITING[first.waiting] : null,
    almost: first?.almost ?? [],
    invites: jobs.filter((j) => j.interest === 'other_side'),
    more: { has: list.hasNextPage, loading: list.isFetchingNextPage, load: useMore(list), error: list.isFetchNextPageError ? problemOf(list.error) : null },
    canApply: first?.canSayInterested === true,
    apply: useAct(async (jobId: string) => keep(jobId, await api.sayInterestedInJob(profileId, jobId)), options),
    takeBack: useAct(async (jobId: string) => keep(jobId, await api.takeBackInterestInJob(profileId, jobId)), options),
    sayNo: useAct(async (jobId: string, no: boolean) => {
      if (own) await api.sayNoToJob(profileId, jobId, no);
      else saidNo.set(`job:${jobId}`, no);
    }, options),
  };
}

/** One job by its id (J17, J18, J44), also when an alert opened it: the next pages are asked until it is found. `gone`: "This job is closed". */
export function useJob(profileId: string, jobId: string | undefined): { job: Job | null; loading: boolean; gone: boolean; error: Problem | null; retry: () => void; list: JobsNow } {
  const list = useJobs(profileId);
  const job = jobId ? ([...list.jobs, ...list.otherOpenings].find((j) => j.id === jobId) ?? null) : null;
  const looking = useKeepLooking(
    { data: list.data ? { pages: list.jobs } : undefined, hasNextPage: list.more.has, isFetching: list.more.loading || list.refreshing, isFetchNextPageError: list.more.error !== null, fetchNextPage: async () => list.more.load() },
    Boolean(jobId) && !job && list.data !== null,
  );
  const error = job ? null : (list.error ?? list.more.error);
  return { job, loading: !job && !error && (list.loading || looking), gone: !job && !error && list.available && list.data !== null && !looking, error, retry: list.error ? list.retry : list.more.load, list };
}
