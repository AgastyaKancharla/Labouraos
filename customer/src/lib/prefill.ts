import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileKind, ReusableDetails } from '@/api/types';

/**
 * "Welcome back: shall we use the same details?" (owner, 2 Dec 2026). A sign-up form opened with
 * `?from=<one of my profile ids>` fills its empty fields from that profile once the saved draft is
 * loaded; the person checks, changes and adds the rest. Returns the profile kind it came from (for
 * the "Filled in from your … profile" note), or null.
 */
export function usePrefill<T extends object>(ready: boolean, setDraft: (update: (d: T) => T) => void, apply: (d: T, details: ReusableDetails) => T): ProfileKind | null {
  const api = useCustomerApi();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [source, setSource] = useState<ProfileKind | null>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!ready || !from || done.current) return;
    done.current = true;
    let cancelled = false;
    api
      .reuseDetails(from)
      .then((details) => {
        if (cancelled) return;
        setDraft((d) => apply(d, details));
        setSource(details.kind);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // apply is a pure function of its arguments; reading it once is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, from, api, setDraft]);
  return source;
}

/** Text fields: keep what the person already typed; fill only the empty ones. */
export function fill(current: string, value: string | null | undefined): string {
  return current.trim() ? current : (value ?? '').trim();
}
