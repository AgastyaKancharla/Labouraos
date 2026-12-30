import { useSyncExternalStore } from 'react';

/**
 * 28 Dec 2026: whether TeleCMI could be told that this agent takes calls. Written by TeleCmiPresence, read by the phone
 * bar (they sit in different parts of the page frame). In memory only.
 */
export interface PresenceWarning {
  retryNow: () => void;
}

let warning: PresenceWarning | null = null;
const listeners = new Set<() => void>();

export function setPresenceWarning(next: PresenceWarning | null): void {
  if (warning === next) return;
  warning = next;
  listeners.forEach((l) => l());
}

export function usePresenceWarning(): PresenceWarning | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => warning,
    () => null,
  );
}
