import type { AppOpenJob } from '../vacancy/matching.service';

/** Search, filters and order of "All jobs" in the new app (docs/customer-app-api.md §30.8). Plain functions over the cards a job seeker may see. */
export const JOB_SORTS = ['match', 'nearest', 'pay', 'newest'] as const;
export type JobSort = (typeof JOB_SORTS)[number];
export const SHIFT_FILTERS = ['day', 'night'] as const;

export interface OpenJobQuery {
  words: string[];
  works: string[];
  area: string | null;
  maxKm: number | null;
  minPayPaise: number | null;
  shift: (typeof SHIFT_FILTERS)[number] | null;
  extras: string[];
  sort: JobSort;
  page: number;
}

const text = (value: unknown, max = 80): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const list = (value: unknown): string[] => (Array.isArray(value) ? value.join(',') : text(value, 400)).split(',').map((part) => part.trim().toLowerCase()).filter(Boolean).slice(0, 20);
const whole = (value: unknown, max: number): number | null => {
  const n = typeof value === 'string' && /^\d{1,9}$/.test(value) ? Number(value) : null;
  return n !== null && n > 0 && n <= max ? n : null;
};

/** What a phone sends, or the name of the field that cannot be read. An empty field is no filter. */
export function readOpenJobQuery(q: Record<string, unknown>): OpenJobQuery | { bad: string } {
  const given = (key: string) => q[key] !== undefined && q[key] !== '';
  const maxKm = whole(q.maxKm, 500);
  const minPayPaise = whole(q.minPayPaise, 999_999_999);
  const page = given('page') ? whole(q.page, 1000) : 1;
  if (given('maxKm') && maxKm === null) return { bad: 'maxKm' };
  if (given('minPayPaise') && minPayPaise === null) return { bad: 'minPayPaise' };
  if (page === null) return { bad: 'page' };
  const sort = given('sort') ? text(q.sort) : 'match';
  if (!(JOB_SORTS as readonly string[]).includes(sort)) return { bad: 'sort' };
  const shift = given('shift') ? text(q.shift) : null;
  if (shift !== null && !(SHIFT_FILTERS as readonly string[]).includes(shift)) return { bad: 'shift' };
  return {
    words: text(q.q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6), works: list(q.work), area: text(q.area).toLowerCase() || null,
    maxKm, minPayPaise, shift: shift as OpenJobQuery['shift'], extras: list(q.extras), sort: sort as JobSort, page,
  };
}

const matchesWords = (job: AppOpenJob, words: string[], alsoCalled: ReadonlyMap<string, string>) => {
  if (words.length === 0) return true;
  const where = [job.trade, job.roleTitle, job.category, job.area, job.businessKind?.replace(/_/g, ' '), alsoCalled.get(job.trade)].filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => where.includes(word));
};

export function filterJobs(
  jobs: readonly AppOpenJob[], q: OpenJobQuery, alsoCalled: ReadonlyMap<string, string> = new Map(), skip: 'works' | 'area' | null = null,
): AppOpenJob[] {
  return jobs.filter((job) =>
    matchesWords(job, q.words, alsoCalled)
    && (skip === 'works' || q.works.length === 0 || q.works.includes(job.trade.toLowerCase()))
    && (skip === 'area' || q.area === null || job.area?.toLowerCase() === q.area)
    // A job with no place on the map cannot be said to be near.
    && (q.maxKm === null || (job.distanceKm !== null && job.distanceKm <= q.maxKm))
    && (q.minPayPaise === null || job.salaryMaxPaise >= q.minPayPaise)
    // A job that says no shift, or any, stays in; a rotational one has nights too, so it is neither.
    && (q.shift === null || job.shiftKind === null || job.shiftKind === 'any' || job.shiftKind === q.shift)
    && q.extras.every((extra) => job.extras.includes(extra)));
}

const points = (job: AppOpenJob) => Object.values(job.parts).filter((fits) => fits === true).length;
const far = (job: AppOpenJob) => job.distanceKm ?? Number.MAX_SAFE_INTEGER;
const newest = (a: AppOpenJob, b: AppOpenJob) => (b.postedAt ?? '').localeCompare(a.postedAt ?? '');

export function sortJobs(jobs: readonly AppOpenJob[], sort: JobSort): AppOpenJob[] {
  const by: Record<JobSort, (a: AppOpenJob, b: AppOpenJob) => number> = {
    match: (a, b) => points(b) - points(a) || far(a) - far(b) || newest(a, b),
    nearest: (a, b) => far(a) - far(b) || newest(a, b),
    pay: (a, b) => b.salaryMaxPaise - a.salaryMaxPaise || far(a) - far(b),
    newest: (a, b) => newest(a, b) || far(a) - far(b),
  };
  return [...jobs].sort((a, b) => by[sort](a, b) || a.vacancyId.localeCompare(b.vacancyId));
}

/** How many jobs each work or area has, most first. */
export function countBy(jobs: readonly AppOpenJob[], key: (job: AppOpenJob) => string | null): Array<{ name: string; jobs: number }> {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const name = key(job);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, n]) => ({ name, jobs: n })).sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
}
