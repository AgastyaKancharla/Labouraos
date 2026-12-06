import { useEffect, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { loadCached, saveCached } from './offlineCache';

/**
 * Wraps a query with its last saved copy: the live answer when there is one,
 * else the copy from the phone (with when it was saved), so Home and My jobs
 * open without internet.
 */
export function useOfflineCopy<T>(cacheKey: string | null, query: UseQueryResult<T>): { data: T | undefined; offlineSince: number | null } {
  const [copy, setCopy] = useState<{ key: string; data: T; savedAt: number } | null>(null);
  useEffect(() => {
    if (!cacheKey) return;
    let live = true;
    void loadCached<T>(cacheKey).then((c) => {
      if (live && c) setCopy({ key: cacheKey, data: c.data, savedAt: c.savedAt });
    });
    return () => {
      live = false;
    };
  }, [cacheKey]);
  useEffect(() => {
    if (cacheKey && query.data !== undefined) saveCached(cacheKey, query.data);
  }, [cacheKey, query.data]);
  if (query.data !== undefined) return { data: query.data, offlineSince: null };
  if (query.isError && copy && copy.key === cacheKey) return { data: copy.data, offlineSince: copy.savedAt };
  return { data: undefined, offlineSince: null };
}
