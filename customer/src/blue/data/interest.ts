import { useCallback, useEffect } from 'react';
import type { AppNote, Interest, SuitableJob, SuitablePerson } from '@/api/interest';
import type { Words } from './core';

/** What the lists of jobs and of people share. */

/** A job and a person as the pages read them: every field is there. */
export type Job = Required<SuitableJob>;
export type Person = Required<SuitablePerson>;
export const toJob = (j: SuitableJob): Job => ({ matchPercent: null, experienceYears: null, openings: null, startDate: null, postedAt: null, ...j, fits: j.fits === true, notes: j.notes ?? [] });
export const toPerson = (p: SuitablePerson): Person => ({
  matchPercent: null, wantedPayPaise: null, verified: false, appliedAt: null, photoBlurredUrl: null, picked: false, availableFrom: null, wants: [], ...p, fits: p.fits === true, notes: p.notes ?? [],
});
export type { AppNote, Interest };

/** A row that moved to another page meanwhile shows once. */
export function once<R>(rows: readonly R[], key: (row: R) => string): R[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const JOB_WORDS: Words = {
  SIGN_UP_NOT_FINISHED: 'Finish the payment and the ID check first. Your application was not sent.',
  PAY_FIRST: 'The registration fee comes first. Your application was not sent.',
  ID_FIRST: 'Your ID check comes first. Your application was not sent.',
  WORK_NOT_ADDED: 'Add this work to your profile first. Then you can apply.',
  NO_LONGER_SUITABLE: 'This job is closed, or it does not suit your details any more. Your application was not sent.',
  VACANCY_NOT_FOUND: 'This job is closed, or it does not suit your details any more. Your application was not sent.',
  ALREADY_BOTH: 'You both said yes already, so it cannot be taken back here. You can still say no to the interview.',
};
export const PERSON_WORDS: Words = {
  SIGN_UP_NOT_FINISHED: 'This person cannot take an interview yet. Nothing was sent.',
  NO_LONGER_SUITABLE: 'This person does not suit this vacancy any more, or has another job. Nothing was sent.',
  ALREADY_BOTH: 'You both said yes already, so it cannot be taken back here.',
  VACANCY_NOT_FOUND: 'We could not find this vacancy. It may be closed.',
};

interface Pages {
  data?: { pages: readonly unknown[] };
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
}

/** Opens the following pages while the wanted row is not there yet. True while it still looks. */
export function useKeepLooking(list: Pages, wanted: boolean): boolean {
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = list;
  const looking = wanted && hasNextPage && !isFetchNextPageError;
  // Counted too: a page that comes back at once never shows as "fetching", and the next one must still be asked for.
  const loaded = list.data?.pages.length ?? 0;
  useEffect(() => {
    if (looking && !isFetching) void fetchNextPage();
  }, [looking, isFetching, loaded, fetchNextPage]);
  return looking || (wanted && isFetching);
}

/** "Show more", without asking twice. */
export function useMore(list: Pages): () => void {
  const { hasNextPage, isFetching, fetchNextPage } = list;
  return useCallback(() => {
    if (hasNextPage && !isFetching) void fetchNextPage();
  }, [hasNextPage, isFetching, fetchNextPage]);
}
