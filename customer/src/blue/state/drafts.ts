import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { Pin } from '@/api/types';
import { clearDraft, draftKey, type BlueDraftKind } from '@/lib/drafts';
import { secureStorage, type KeyValueStore } from '@/lib/storage';

/**
 * What a person typed in a sign-up, shared by all its pages and saved on this phone while they type, so a call or a closed
 * app loses nothing. It is deleted when the form is sent and on sign-out (AuthProvider). Never put a code, an Aadhaar
 * number or a tick of a permission in here: a permission is asked again.
 */
export interface JobSeekerDraft {
  name: string;
  /** As typed: "14 / 08 / 2002". */
  birth: string;
  gender: 'male' | 'female' | 'other' | null;
  /** A picture on this phone (file://). */
  photoUri: string | null;
  /** English names of the kinds of work, the first is the main one. `own`: typed by the person. */
  works: { name: string; years: number; own?: boolean }[];
  languages: string[];
  area: string;
  pin: Pin | null;
  km: number;
  /** Rupees in a month; null = not moved yet. */
  pay: number | null;
  shift: 'day' | 'night' | 'any' | null;
  jobType: 'full_time' | 'part_time' | null;
  /** When they can start: 'now', 'week', 'month', or a day YYYY-MM-DD. */
  start: string | null;
  referralCode: string;
}

export interface BusinessDraft {
  ownerName: string;
  ownerRole: 'owner' | 'manager' | null;
  name: string;
  kind: string | null;
  otherKind: string;
  size: string | null;
  address: string;
  area: string;
  pin: Pin | null;
  pinLater: boolean;
  photoUri: string | null;
}

export interface PartnerDraft {
  name: string;
  /** What they do. */
  role: string | null;
  otherRole: string;
  area: string;
  pin: Pin | null;
}

export interface VacancyDraft {
  work: string | null;
  people: number;
  payMin: number | null;
  payMax: number | null;
  years: number;
  shift: 'day' | 'night' | 'any' | null;
  from: string;
  to: string;
  gives: string[];
  languages: string[];
  note: string;
}

interface Drafts {
  job_seeker: JobSeekerDraft;
  business: BusinessDraft;
  referral_partner: PartnerDraft;
  vacancy: VacancyDraft;
}
export type DraftOf = keyof Drafts;

export const EMPTY: Drafts = {
  job_seeker: { name: '', birth: '', gender: null, photoUri: null, works: [], languages: [], area: '', pin: null, km: 5, pay: null, shift: null, jobType: null, start: null, referralCode: '' },
  business: { ownerName: '', ownerRole: null, name: '', kind: null, otherKind: '', size: null, address: '', area: '', pin: null, pinLater: false, photoUri: null },
  referral_partner: { name: '', role: null, otherRole: '', area: '', pin: null },
  vacancy: { work: null, people: 1, payMin: null, payMax: null, years: 0, shift: null, from: '', to: '', gives: [], languages: [], note: '' },
};

const KEY: Record<DraftOf, BlueDraftKind> = { job_seeker: 'blue_job_seeker', business: 'blue_business', referral_partner: 'blue_referral_partner', vacancy: 'blue_vacancy' };

interface Held<T> {
  value: T;
  ready: boolean;
}
const held: { [K in DraftOf]?: Held<Drafts[K]> } = {};
const waiting = new Map<DraftOf, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const START = Object.fromEntries(Object.entries(EMPTY).map(([kind, value]) => [kind, { value, ready: false }])) as { [K in DraftOf]: Held<Drafts[K]> };
const look = <K extends DraftOf>(kind: K): Held<Drafts[K]> => (held[kind] as Held<Drafts[K]> | undefined) ?? START[kind];
function keep<K extends DraftOf>(kind: K, next: Held<Drafts[K]>) {
  (held as Record<DraftOf, Held<unknown>>)[kind] = next;
  tell();
}

async function load<K extends DraftOf>(kind: K, storage: KeyValueStore) {
  const raw = await storage.getItem(draftKey(KEY[kind])).catch(() => null);
  if (look(kind).ready) return;
  let saved: Partial<Drafts[K]> = {};
  try {
    saved = raw ? (JSON.parse(raw) as Partial<Drafts[K]>) : {};
  } catch {
    /* A broken copy: start fresh. */
  }
  // What was typed while the saved copy was being read wins.
  const typed = look(kind).value === START[kind].value ? {} : look(kind).value;
  keep(kind, { value: { ...EMPTY[kind], ...saved, ...typed }, ready: true });
}

/** Another person on this phone, or signed out: nothing typed stays in memory (the saved copies go in AuthProvider). */
export function forgetDrafts(): void {
  waiting.forEach((timer) => clearTimeout(timer));
  waiting.clear();
  (Object.keys(held) as DraftOf[]).forEach((kind) => delete held[kind]);
  tell();
}

/**
 * `const { draft, patch, ready, clear } = useSignUpDraft('job_seeker')`; `patch({ name })` changes it on every page at once.
 * `ready` is false for a moment while the saved copy is read.
 */
export function useSignUpDraft<K extends DraftOf>(kind: K, storage: KeyValueStore = secureStorage) {
  const now = useSyncExternalStore(subscribe, () => look(kind), () => look(kind));
  useEffect(() => {
    if (!look(kind).ready) void load(kind, storage);
  }, [kind, storage, now.ready]);
  const patch = useCallback(
    (change: Partial<Drafts[K]>) => {
      const next = { ...look(kind).value, ...change };
      keep(kind, { value: next, ready: look(kind).ready });
      clearTimeout(waiting.get(kind));
      waiting.set(
        kind,
        setTimeout(() => {
          waiting.delete(kind);
          void storage.setItem(draftKey(KEY[kind]), JSON.stringify(look(kind).value)).catch(() => undefined);
        }, 250),
      );
    },
    [kind, storage],
  );
  const clear = useCallback(async () => {
    clearTimeout(waiting.get(kind));
    waiting.delete(kind);
    keep(kind, { value: EMPTY[kind], ready: true });
    await clearDraft(KEY[kind], storage);
  }, [kind, storage]);
  return { draft: now.value, ready: now.ready, patch, clear };
}
