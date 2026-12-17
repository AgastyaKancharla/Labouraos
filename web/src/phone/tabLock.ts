/**
 * One console tab owns the phone (10 Dec 2026). A second tab of the same browser would log in to the
 * calling system as the same user and take the calls away from the first one, so it waits instead:
 * the first tab holds a browser lock for as long as it is open; a later tab is told it is "another tab"
 * and takes over by itself when the first one closes. Browsers without the Web Locks API (and the
 * test browser) are treated as owning the phone, as before.
 */
export const PHONE_LOCK_NAME = 'laboura-browser-phone';

/**
 * Owner, 18 Dec 2026: the phone is one per PERSON, not one per browser. Each tab keeps its own sign-in, so two agents can be
 * signed in to two tabs of one Chrome; each has a phone of their own and must never wait for the other.
 */
export function phoneLockName(staffId: string | null | undefined): string {
  return staffId ? `${PHONE_LOCK_NAME}:${staffId}` : PHONE_LOCK_NAME;
}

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
  name: string = PHONE_LOCK_NAME,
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
    .request(name, { ifAvailable: true }, async (lock) => {
      if (released) return;
      if (lock) {
        onOwner();
        await hold();
        return;
      }
      onOther();
      await locks.request(name, async () => {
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

/**
 * Owner, 18 Dec 2026: a console left open in another tab must never keep the phone away. The waiting tab has a
 * "Use the phone here" button: it asks every other tab of this browser (BroadcastChannel) to let the phone go; the tab
 * that has it gives it up at once (or right after its call ends) and the asking tab, first in line, takes it.
 */
export const PHONE_CHANNEL_NAME = 'laboura-browser-phone';

export interface PhoneChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

function openChannel(name: string = PHONE_CHANNEL_NAME): PhoneChannelLike | null {
  try {
    return typeof BroadcastChannel === 'undefined' ? null : (new BroadcastChannel(name) as unknown as PhoneChannelLike);
  } catch {
    return null;
  }
}

/** Ask the tab that has the phone to let it go. */
export function askForPhoneHere(name: string = PHONE_CHANNEL_NAME, open: (name: string) => PhoneChannelLike | null = openChannel): void {
  const channel = open(name);
  if (!channel) return;
  channel.postMessage({ type: 'take-over' });
  channel.close();
}

/** Calls `handler` when another tab asks for the phone. Returns the stop. */
export function onPhoneWanted(handler: () => void, name: string = PHONE_CHANNEL_NAME, open: (name: string) => PhoneChannelLike | null = openChannel): () => void {
  const channel = open(name);
  if (!channel) return () => undefined;
  channel.onmessage = (event) => {
    const data = event.data as { type?: string } | null;
    if (data && data.type === 'take-over') handler();
  };
  return () => {
    channel.onmessage = null;
    channel.close();
  };
}
