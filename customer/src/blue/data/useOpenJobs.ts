import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { interestQueryKeys, nextPage } from '@/api/interest';
import type { JobBusiness, JobsSummary, OpenJob, OpenJobsPage, OpenJobsQuery } from '@/api/blue';
import { asLoad, problemOf, toLoad, type Load, type Problem } from './core';
import { once, toJob, useMore, type Job } from './interest';
import { useFlags, switchOf } from './useFlags';
import { JOBS_WAITING } from './useJobs';
import { toBlurredPin } from './when';

/** An open job of any work, also one the person does not have on the profile yet (`mine: false`). */
export type AnyJob = Job & Pick<OpenJob, 'category' | 'mine' | 'held'> & { about: string | null };
const toAny = (j: OpenJob): AnyJob => ({ ...toJob(j), category: j.category, mine: j.mine, held: j.held, about: j.about ?? null });

export type JobSearch = Omit<OpenJobsQuery, 'page'>;

export interface OpenJobsNow extends Load<AnyJob[]> {
  jobs: AnyJob[];
  /** With the filters, and without them. */
  total: number | null;
  open: number | null;
  works: OpenJobsPage['works'];
  areas: OpenJobsPage['areas'];
  waiting: (typeof JOBS_WAITING)[keyof typeof JOBS_WAITING] | null;
  more: { has: boolean; loading: boolean; load: () => void; error: Problem | null };
}

/**
 * All open jobs with the server's own search and filters (J12 to J16). `available: false` on a server without it: then
 * `filterJobs(useJobs(id).jobs, …)`. Applying is always `useApplications().applyTo`.
 */
export function useOpenJobs(profileId: string, search: JobSearch = {}): OpenJobsNow {
  const api = useCustomerApi();
  const on = switchOf(useFlags(), 'jobs');
  const list = useInfiniteQuery({
    queryKey: [...interestQueryKeys.jobs(profileId), 'open', search],
    queryFn: ({ pageParam }) => api.openJobs(profileId, { ...search, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last: OpenJobsPage) => nextPage(last, last.jobs.length),
    enabled: on === true && profileId !== '',
    placeholderData: (old) => old,
  });
  const first = list.data?.pages[0] ?? null;
  const jobs = once(list.data?.pages.flatMap((page) => page.jobs) ?? [], (j) => j.id).map(toAny);
  return {
    ...toLoad(list, () => jobs, { on, ready: profileId !== '', reason: 'Jobs open here soon' }),
    jobs,
    total: first?.total ?? null,
    open: first?.open ?? null,
    works: first?.works ?? [],
    areas: first?.areas ?? [],
    waiting: first?.waiting ? (JOBS_WAITING[first.waiting as keyof typeof JOBS_WAITING] ?? JOBS_WAITING.other) : null,
    more: { has: list.hasNextPage, loading: list.isFetchingNextPage, load: useMore(list), error: list.isFetchNextPageError ? problemOf(list.error) : null },
  };
}

const GONE = { VACANCY_NOT_FOUND: 'This job is closed now. Look at other jobs.' } as const;

/** One open job of any work, by its id. */
export function useOpenJob(profileId: string, jobId: string | undefined): Load<AnyJob> {
  const api = useCustomerApi();
  const on = switchOf(useFlags(), 'jobs');
  const query = useQuery({ queryKey: [...interestQueryKeys.jobs(profileId), 'one', jobId], queryFn: () => api.openJob(profileId, jobId ?? ''), enabled: on === true && profileId !== '' && Boolean(jobId), retry: false });
  return toLoad(query, toAny, { on, ready: Boolean(jobId), words: GONE });
}

/** The business behind a job, without its name (J18): what was checked, how many staff, its other jobs. */
export function useJobBusiness(profileId: string, jobId: string | undefined): Load<Omit<JobBusiness, 'jobsHere'> & { jobsHere: AnyJob[] }> {
  const api = useCustomerApi();
  const on = switchOf(useFlags(), 'jobs');
  const query = useQuery({ queryKey: [...interestQueryKeys.jobs(profileId), 'business', jobId], queryFn: () => api.jobBusiness(profileId, jobId ?? ''), enabled: on === true && profileId !== '' && Boolean(jobId), retry: false });
  return toLoad(query, (d) => ({ ...d, jobsHere: d.jobsHere.map(toAny) }), { on, ready: Boolean(jobId), words: GONE });
}

/**
 * How many jobs are open, by work, distance and pay: during the sign-up (J03 to J05). Real counts only. The place is rounded to about
 * 100 metres first and goes in the body of the call.
 */
export function useJobsSummary(at: { latitude: number; longitude: number } | null, { wanted = true }: { wanted?: boolean } = {}): Load<JobsSummary> & { near: (km: number, works?: readonly string[]) => number | null } {
  const api = useCustomerApi();
  const on = switchOf(useFlags(), 'jobs');
  const pin = at && toBlurredPin(at);
  const load = asLoad<JobsSummary>(useQuery({ queryKey: ['jobs-summary', pin], queryFn: () => api.jobsSummary(pin), enabled: on === true && wanted, staleTime: 5 * 60_000 }), { on, ready: wanted });
  return {
    ...load,
    near: (km, works) => {
      const d = load.data;
      if (!d) return null;
      // The server counts within 2, 5, 10 and 20 km: another distance takes the next smaller one, never more than there is.
      const step = [20, 10, 5, 2].find((x) => x <= km);
      if (!step) return null;
      if (!works?.length) return d.withinKm?.[String(step)] ?? null;
      const rows = d.works.filter((w) => works.includes(w.trade));
      return d.withinKm ? rows.reduce((sum, w) => sum + (w.withinKm?.[String(step)] ?? 0), 0) : null;
    },
  };
}
