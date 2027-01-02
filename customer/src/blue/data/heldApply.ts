import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { secureStorage, type KeyValueStore } from '@/lib/storage';

/**
 * The job a person tapped Apply on before the payment and the ID check (plan 2.3). It stays on this phone, one for each profile,
 * until it can be sent. Only the job's id and the time: no name, no business. With `payToApply` the server keeps it instead.
 */
export interface HeldJob {
  jobId: string;
  at: number;
}
const KEY = 'laboura_held_apply';
/** A job waits for a payment that is matched by hand, but not for ever. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

let all: Record<string, HeldJob> | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

async function load(storage: KeyValueStore): Promise<Record<string, HeldJob>> {
  if (all) return all;
  const raw = await storage.getItem(KEY).catch(() => null);
  if (all) return all;
  let saved: Record<string, HeldJob> = {};
  try {
    saved = raw ? (JSON.parse(raw) as Record<string, HeldJob>) : {};
  } catch {
    /* A broken copy: nothing is held. */
  }
  all = Object.fromEntries(Object.entries(saved).filter(([, job]) => typeof job?.jobId === 'string' && Date.now() - job.at < KEEP_MS));
  tell();
  return all;
}

async function keep(profileId: string, job: HeldJob | null, storage: KeyValueStore): Promise<void> {
  const next = { ...(await load(storage)) };
  if (job) next[profileId] = job;
  else delete next[profileId];
  all = next;
  tell();
  await storage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

/** For tests. */
export const forgetHeld = (): void => {
  all = null;
};

export function useHeldJob(profileId: string, storage: KeyValueStore = secureStorage) {
  const held = useSyncExternalStore(subscribe, () => all?.[profileId] ?? null, () => null);
  useEffect(() => {
    void load(storage);
  }, [storage]);
  return {
    held,
    hold: useCallback((jobId: string) => keep(profileId, { jobId, at: Date.now() }, storage), [profileId, storage]),
    drop: useCallback(() => keep(profileId, null, storage), [profileId, storage]),
  };
}
