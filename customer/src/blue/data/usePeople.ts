import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { interestQueryKeys, nextPage, type Interest, type PeopleCount, type PeopleWaiting, type SuitablePeoplePage } from '@/api/interest';
import type { ScreenName } from '../nav';
import { asLoad, line, problemOf, toLoad, useAct, type Act, type Line, type Load, type Problem } from './core';
import { useSaidNo } from './saidNo';
import { once, PERSON_WORDS, toPerson, useKeepLooking, useMore, type Person } from './interest';
import { switchOf, useFlags } from './useFlags';

/** Why nobody is listed, and where it is put right. */
export const PEOPLE_WAITING: Readonly<Record<PeopleWaiting, { title: Line; body: Line; to: ScreenName }>> = {
  not_confirmed: { title: line('This vacancy is not live yet'), body: line('No one can see it. Make it live to find people.'), to: 'B15-OneJob' },
  not_approved: { title: line('Our team looks at this vacancy first'), body: line('People show here after that. Message us if it takes long.'), to: 'H04-Chat' },
  fee_due: { title: line('People are not showing for this vacancy now'), body: line('Message us to know why and what to do next.'), to: 'H04-Chat' },
  paused: { title: line('Your business is on hold'), body: line('Message us to know why and what to do next.'), to: 'H04-Chat' },
  full: { title: line('This vacancy is full'), body: line('It has the people it needs, so no more people show here.'), to: 'B14-Jobs' },
  closed: { title: line('This vacancy is closed'), body: line('People show only for a live vacancy.'), to: 'B14-Jobs' },
  other: { title: line('People are not showing for this vacancy now'), body: line('Message us to know why and what to do next.'), to: 'H04-Chat' },
};

export interface PeopleNow extends Load<Person[]> {
  people: Person[];
  /** People who applied (B17): they said yes first. */
  applied: Person[];
  /** People who suit and did not apply (B17b). */
  suit: Person[];
  total: number | null;
  waiting: (typeof PEOPLE_WAITING)[PeopleWaiting] | null;
  more: { has: boolean; loading: boolean; load: () => void; error: Problem | null };
  /** Still opening pages to find everyone who applied. */
  looking: boolean;
  /** "Call for interview" on someone who applied (answers `both`), or a free invite. */
  sayYes: Act<[ref: string], Interest>;
  takeBack: Act<[ref: string], Interest>;
  /** "Not this person" (X) and its Undo (`no: false`). They leave this vacancy's list; nobody is told. */
  sayNo: Act<[ref: string, no: boolean], void>;
}

/**
 * The people for one vacancy. `applicants`: how many applied (from `usePeopleCounts`): pages are opened until they are all found,
 * because the server does not list them first. An account may open 60 pages an hour, so never give it for more than one vacancy.
 */
export function usePeople(profileId: string, vacancyId: string, { applicants = 0 }: { applicants?: number } = {}): PeopleNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const now = useFlags();
  const on = switchOf(now, 'jobs');
  const ready = profileId !== '' && vacancyId !== '';
  const queryKey = interestQueryKeys.people(profileId, vacancyId);
  const list = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => api.suitablePeople(profileId, vacancyId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: SuitablePeoplePage) => nextPage(last, last.people.length),
    enabled: on === true && ready,
    staleTime: 2 * 60_000,
  });
  // With `payToApply` the server has its own list of who applied: complete, in one call, and without who was said no to.
  const own = now.flags.payToApply;
  const appliedList = useQuery({ queryKey: interestQueryKeys.applied(profileId, vacancyId), queryFn: () => api.appliedPeople(profileId, vacancyId, 'match'), enabled: on === true && ready && own, staleTime: 2 * 60_000 });
  const saidNo = useSaidNo();
  const first = list.data?.pages[0] ?? null;
  const here = (p: Person) => own || !saidNo.has(`${vacancyId}:${p.ref}`);
  const all = once(list.data?.pages.flatMap((page) => page.people) ?? [], (p) => p.ref).map(toPerson);
  const people = all.filter(here);
  const found = all.filter((p) => p.interest === 'other_side' || p.interest === 'both');
  const applied = own ? (appliedList.data?.people ?? []).map(toPerson) : found.filter(here);
  const looking = useKeepLooking(list, !own && list.data !== undefined && found.length < applicants) || (own && appliedList.isLoading);
  const keep = (ref: string, interest: Interest): Interest => {
    client.setQueryData<InfiniteData<SuitablePeoplePage, number>>(queryKey, (old) => old && { ...old, pages: old.pages.map((page) => ({ ...page, people: page.people.map((row) => (row.ref === ref ? { ...row, interest } : row)) })) });
    return interest;
  };
  // Only the counts and the matches are asked again: the list itself was just put right, and asking it costs one of the 60.
  const options = {
    words: PERSON_WORDS,
    after: () => {
      void client.invalidateQueries({ queryKey: interestQueryKeys.counts(profileId) });
      void client.invalidateQueries({ queryKey: ['matches', profileId] });
      if (own) void client.invalidateQueries({ queryKey: interestQueryKeys.applied(profileId, vacancyId) });
    },
  };
  return {
    ...toLoad(list, () => people, { on, ready, reason: 'People open here soon' }),
    people,
    applied,
    suit: people.filter((p) => (p.interest === 'none' || p.interest === 'you') && !applied.some((a) => a.ref === p.ref)),
    total: first ? first.total : null,
    waiting: first?.waiting ? PEOPLE_WAITING[first.waiting] : null,
    more: { has: list.hasNextPage, loading: list.isFetchingNextPage, load: useMore(list), error: list.isFetchNextPageError ? problemOf(list.error) : null },
    looking,
    sayYes: useAct(async (ref: string) => keep(ref, await api.sayInterestedInPerson(profileId, vacancyId, ref)), options),
    takeBack: useAct(async (ref: string) => keep(ref, await api.takeBackInterestInPerson(profileId, vacancyId, ref)), options),
    sayNo: useAct(
      async (ref: string, no: boolean) => {
        if (own) await api.sayNoToPerson(profileId, vacancyId, ref, no);
        else saidNo.set(`${vacancyId}:${ref}`, no);
      },
      {
        words: PERSON_WORDS,
        after: () => {
          if (own) void client.invalidateQueries({ queryKey });
        },
      },
    ),
  };
}

/** How many people each live vacancy has. Numbers only, cheap to ask. Null data: an older server does not count. */
export function usePeopleCounts(profileId: string): Load<PeopleCount[] | null> & { of: (vacancyId: string) => PeopleCount | null; applied: number } {
  const api = useCustomerApi();
  const on = switchOf(useFlags(), 'jobs');
  const query = useQuery({ queryKey: interestQueryKeys.counts(profileId), queryFn: () => api.peopleCounts(profileId), enabled: on === true && profileId !== '', staleTime: 60_000 });
  const load = asLoad<PeopleCount[] | null>(query, { on, ready: profileId !== '', reason: 'People open here soon' });
  return { ...load, of: (vacancyId) => load.data?.find((c) => c.vacancyId === vacancyId) ?? null, applied: (load.data ?? []).reduce((sum, c) => sum + c.theyInterested + c.both, 0) };
}
