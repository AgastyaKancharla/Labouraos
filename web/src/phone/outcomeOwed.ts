import { useSyncExternalStore } from 'react';

/**
 * Outcome gate state shared between the full-screen outcome box (call agent console) and the phone bar (owner, 21 Dec 2026).
 * `owed` is true only while the gate is switched on and the agent owes the outcome of an answered call: the phone bar then
 * hides "Dismiss". `intent` is the person the agent tried to call while the outcome was owed (the server answered 409
 * OUTCOME_REQUIRED); the gate offers "Now call <name>" after the save, and only a press dials. Plain module state: no provider,
 * so the phone's own tests (no query client) keep working.
 */
export interface CallIntent {
  subjectType: string;
  subjectId: string;
  purpose: string;
  relatedType?: string | null;
  relatedId?: string | null;
  extraNumberId?: string | null;
}

interface Snapshot {
  owed: boolean;
  /** The gate is mounted and switched on (so a 409 is answered by the gate, not by opening the old call's page). */
  active: boolean;
  intent: CallIntent | null;
  /** An answered call whose outcome box was asked for on this page (never a navigation). */
  box: string | null;
}

let snap: Snapshot = { owed: false, active: false, intent: null, box: null };
const listeners = new Set<() => void>();

function set(next: Partial<Snapshot>) {
  const merged = { ...snap, ...next };
  if (merged.owed === snap.owed && merged.active === snap.active && merged.intent === snap.intent && merged.box === snap.box) return;
  snap = merged;
  listeners.forEach((l) => l());
}

export const outcomeGateStore = {
  get: () => snap,
  setOwed: (owed: boolean) => set({ owed }),
  setActive: (active: boolean) => set({ active, ...(active ? {} : { owed: false }) }),
  rememberIntent: (intent: CallIntent | null) => set({ intent }),
  openBox: (callRecordId: string) => set({ box: callRecordId }),
  closeBox: () => set({ box: null }),
  reset: () => {
    snap = { owed: false, active: false, intent: null, box: null };
    listeners.forEach((l) => l());
  },
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useOutcomeGateState(): Snapshot {
  return useSyncExternalStore(subscribe, outcomeGateStore.get, outcomeGateStore.get);
}

/** True while the call agent owes an outcome and the gate is on. */
export function useOutcomeOwed(): boolean {
  return useOutcomeGateState().owed;
}
