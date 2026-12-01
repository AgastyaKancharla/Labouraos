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

/** Reloads the page for a stale build unless it already did so in the last minute. Returns whether it reloads. */
export function reloadForNewVersion(error: unknown, now: number = Date.now(), reload: () => void = () => window.location.reload()): boolean {
  if (!isStaleBuildError(error)) return false;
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

/** Wraps a screen loader: a stale-build failure reloads the page (and waits) instead of crashing the screen. */
export function withNewVersionReload<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((error: unknown) => {
      if (reloadForNewVersion(error)) return new Promise<T>(() => {});
      throw error;
    });
}
