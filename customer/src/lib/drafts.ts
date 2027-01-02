import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { secureStorage, type KeyValueStore } from '@/lib/storage';

/**
 * Registration forms save as the person types (guide: "Drafts save
 * automatically, so a dropped call loses nothing"). Drafts stay on this
 * phone only, in the encrypted store, and are deleted when the form is sent
 * and on sign-out.
 */
export type DraftKind = 'job_seeker' | 'business' | 'referral_partner' | 'vacancy' | 'vacancy_v2' | BlueDraftKind;
/** The blue app's own drafts (src/blue/state/drafts.ts). */
export type BlueDraftKind = 'blue_job_seeker' | 'blue_business' | 'blue_referral_partner' | 'blue_vacancy';
const KINDS: DraftKind[] = ['job_seeker', 'business', 'referral_partner', 'vacancy', 'vacancy_v2', 'blue_job_seeker', 'blue_business', 'blue_referral_partner', 'blue_vacancy'];
export const draftKey = (kind: DraftKind) => `laboura_draft_${kind}`;

export async function clearDraft(kind: DraftKind, storage: KeyValueStore = secureStorage): Promise<void> {
  await storage.removeItem(draftKey(kind));
}

export async function clearAllDrafts(storage: KeyValueStore = secureStorage): Promise<void> {
  await Promise.all(KINDS.map((k) => storage.removeItem(draftKey(k))));
}

/**
 * `const [form, setForm, ready] = useDraft('job_seeker', initial)` — like
 * useState, but restored from and saved to the phone (debounced 500 ms).
 */
export function useDraft<T extends object>(kind: DraftKind, initial: T, storage: KeyValueStore = secureStorage) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void storage.getItem(draftKey(kind)).then((raw) => {
      if (cancelled) return;
      if (raw) {
        try {
          setValue({ ...initial, ...(JSON.parse(raw) as Partial<T>) });
        } catch {
          /* corrupt draft: start fresh */
        }
      }
      loaded.current = true;
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
    // initial is only the starting shape; reading it once is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, storage]);

  // The latest value, so a save can happen at once when he leaves the screen or the app goes to the background.
  const latest = useRef(value);
  const dirty = useRef(false);
  const flush = () => {
    if (!loaded.current || !dirty.current) return;
    dirty.current = false;
    void storage.setItem(draftKey(kind), JSON.stringify(latest.current));
  };

  useEffect(() => {
    latest.current = value;
    if (!loaded.current) return;
    dirty.current = true;
    const timer = setTimeout(flush, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, storage, value]);

  // Owner, 22 Dec 2026: going back to check something lost the half-filled form, because the last 500 ms of typing
  // was dropped when the screen closed. Save now when the screen unmounts and when the app goes to the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') flush();
    });
    return () => {
      sub.remove();
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, storage]);

  return [value, setValue, ready] as const;
}
