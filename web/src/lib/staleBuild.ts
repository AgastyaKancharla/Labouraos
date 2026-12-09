/**
 * 1 Dec (live test): a screen opened after a new version went live crashed with "Something went
 * wrong". The open page still points at the old screen files, which the new version no longer has
 * ("Failed to fetch dynamically imported module"). On that error the page reloads once to pick up
 * the new version, which is what the user would do by hand. At most one reload a minute, so a
 * real outage still shows the error instead of reloading forever.
 */
const KEY = 'laboura_stale_build_reload_at';
const MIN_GAP_MS = 60_000;

export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(message);
}

/**
 * 9 Dec 2026: a live call must never be dropped by a reload. While the phone is ringing or live (`setCallInProgress(true)`,
 * from the phone provider) a stale-screen error does not reload: it is remembered, the bar says "A new version is ready. It
 * loads after this call.", and the page reloads once the call has ended. Only a real stale-screen error waits like this, so
 * a call that ends with nothing wrong never reloads the page.
 */
let callInProgress = false;
let waitingReload: (() => void) | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function isCallInProgress(): boolean {
  return callInProgress;
}

/** True while a new version is waiting for the call to end. */
export function isNewVersionWaiting(): boolean {
  return waitingReload !== null;
}

export function subscribeNewVersionWaiting(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The phone says whether a call is ringing or live. When it ends, a reload that waited for it runs. */
export function setCallInProgress(active: boolean): void {
  if (callInProgress === active) return;
  callInProgress = active;
  if (!active && waitingReload) {
    const run = waitingReload;
    waitingReload = null;
    tell();
    run();
  }
}

/** Forgets everything (tests). */
export function resetStaleBuildForTests(): void {
  callInProgress = false;
  waitingReload = null;
  listeners.clear();
}

function reloadOncePerMinute(now: number, reload: () => void): boolean {
  let last = 0;
  try {
    last = Number(window.sessionStorage.getItem(KEY) ?? 0) || 0;
    if (now - last < MIN_GAP_MS) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    // Storage blocked: the reload could not be remembered, so it might repeat forever. Show the error instead.
    return false;
  }
  reload();
  return true;
}

/**
 * Reloads the page for a stale build unless it already did so in the last minute. Returns whether the error is handled
 * (the page reloads now, or after the call that is running). During a call nothing reloads until the call ends.
 */
export function reloadForNewVersion(error: unknown, now: number = Date.now(), reload: () => void = () => window.location.reload()): boolean {
  if (!isStaleBuildError(error)) return false;
  if (callInProgress) {
    waitingReload = () => void reloadOncePerMinute(Date.now(), reload);
    tell();
    return true;
  }
  return reloadOncePerMinute(now, reload);
}

/** Wraps a screen loader: a stale-build failure reloads the page (and waits) instead of crashing the screen. */
export function withNewVersionReload<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((error: unknown) => {
      if (reloadForNewVersion(error)) return new Promise<T>(() => {});
      throw error;
    });
}
