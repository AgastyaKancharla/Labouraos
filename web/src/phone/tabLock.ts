/**
 * One console tab owns the phone (10 Dec 2026). A second tab of the same browser would log in to the
 * calling system as the same user and take the calls away from the first one, so it waits instead:
 * the first tab holds a browser lock for as long as it is open; a later tab is told it is "another tab"
 * and takes over by itself when the first one closes. Browsers without the Web Locks API (and the
 * test browser) are treated as owning the phone, as before.
 */
export const PHONE_LOCK_NAME = 'laboura-browser-phone';

export interface LockManagerLike {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<void>): Promise<unknown>;
  request(name: string, callback: () => Promise<void>): Promise<unknown>;
}

export function hasTabLock(locks: LockManagerLike | undefined | null = typeof navigator === 'undefined' ? undefined : (navigator as { locks?: LockManagerLike }).locks): boolean {
  return Boolean(locks && typeof locks.request === 'function');
}

/** Asks for the phone. Calls `onOwner` when this tab has it (maybe later), `onOther` first when another tab has it. Returns the release. */
export function claimPhoneTab(
  onOwner: () => void,
  onOther: () => void,
  locks: LockManagerLike | undefined | null = typeof navigator === 'undefined' ? undefined : (navigator as { locks?: LockManagerLike }).locks,
): () => void {
  if (!locks || typeof locks.request !== 'function') {
    onOwner();
    return () => undefined;
  }
  let released = false;
  let release: (() => void) | null = null;
  const hold = () =>
    new Promise<void>((resolve) => {
      release = resolve;
      if (released) resolve();
    });
  void locks
    .request(PHONE_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (released) return;
      if (lock) {
        onOwner();
        await hold();
        return;
      }
      onOther();
      await locks.request(PHONE_LOCK_NAME, async () => {
        if (released) return;
        onOwner();
        await hold();
      });
    })
    .catch(() => {
      // The browser refused the lock (a private mode, a sandbox): treat this tab as the only one.
      if (!released) onOwner();
    });
  return () => {
    released = true;
    release?.();
  };
}
