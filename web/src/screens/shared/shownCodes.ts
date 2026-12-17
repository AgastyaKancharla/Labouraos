import { useSyncExternalStore } from 'react';
import { sessionStore } from '../../auth/session';

/**
 * Login codes a senior has tapped "Show code" for (owner, 17 Dec 2026: "it is there for 10-20 seconds and it goes …
 * keep it as long as the code works, and give me an option to close it"). Revealing moves the request off the
 * server's waiting list, so the card used to vanish at the next 10-second refresh. A shown code is kept here until the
 * code stops working (its own expiry) or the senior taps ×. In memory only (this tab): never stored anywhere.
 */
export interface ShownCode<R extends { id: string; expiresAt: string }> {
  request: R;
  code: string;
}

const shown = new Map<string, ShownCode<{ id: string; expiresAt: string }>>();
const listeners = new Set<() => void>();
let snapshot: ShownCode<{ id: string; expiresAt: string }>[] = [];

function changed() {
  snapshot = [...shown.values()];
  for (const listen of listeners) listen();
}

// Review on #464: a shown code belongs to the person who revealed it. When the signed-in person changes (or signs out)
// in this tab, every shown code is dropped, so it never shows under another approver's scope.
let shownFor: string | null = sessionStore.get()?.staff.id ?? null;
sessionStore.subscribe(() => {
  const now = sessionStore.get()?.staff.id ?? null;
  if (now === shownFor) return;
  shownFor = now;
  if (shown.size) {
    shown.clear();
    changed();
  }
});

function subscribe(listen: () => void) {
  listeners.add(listen);
  return () => listeners.delete(listen);
}

/** Keep a revealed code on screen until it expires or is closed. */
export function keepShownCode<R extends { id: string; expiresAt: string }>(request: R, code: string) {
  shownFor = sessionStore.get()?.staff.id ?? null;
  shown.set(request.id, { request, code });
  changed();
  // Gone when the code stops working. (A wrong device clock that already reads past the expiry keeps it until ×.)
  const wait = Date.parse(request.expiresAt) - Date.now();
  if (wait > 0) setTimeout(() => closeShownCode(request.id), Math.min(wait, 2_147_000_000));
}

/** × on the card, or the code ran out. */
export function closeShownCode(id: string) {
  if (shown.delete(id)) changed();
}

/** Every code still shown (not expired, not closed). */
export function useShownCodes<R extends { id: string; expiresAt: string }>(): ShownCode<R>[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot) as ShownCode<R>[];
}

/** The waiting requests, plus the ones whose code is shown right now (kept in the order they came). */
export function withShownCodes<R extends { id: string; expiresAt: string }>(waiting: readonly R[] | undefined, kept: ShownCode<R>[]): R[] {
  const list = [...(waiting ?? [])];
  for (const s of kept) if (!list.some((r) => r.id === s.request.id)) list.push(s.request);
  return list;
}

/** Tests: start each one with no shown codes. */
export function clearShownCodes() {
  if (shown.size === 0) return;
  shown.clear();
  changed();
}

/** Tests: what is shown right now. */
export function shownCodesNow() {
  return snapshot;
}
