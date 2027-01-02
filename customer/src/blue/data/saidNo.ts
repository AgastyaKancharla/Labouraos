import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { secureStorage, type KeyValueStore } from '@/lib/storage';

/**
 * "Not this person" and "No, thanks" while the server has no place for it (`payToApply` off): kept on this phone only, as the
 * server's own random references. Nobody else is told, and nothing is a hit.
 */
const KEY = 'laboura_said_no';
/** The newest ones are kept. */
const MOST = 300;
let list: string[] | null = null;
const NONE: string[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** For tests. */
export const forgetSaidNo = (): void => {
  list = null;
};

export function useSaidNo(storage: KeyValueStore = secureStorage): { has: (id: string) => boolean; set: (id: string, no: boolean) => void } {
  const now = useSyncExternalStore(subscribe, () => list ?? NONE, () => NONE);
  useEffect(() => {
    if (list) return;
    void storage
      .getItem(KEY)
      .catch(() => null)
      .then((raw) => {
        if (list) return;
        try {
          const saved: unknown = raw ? JSON.parse(raw) : [];
          list = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
        } catch {
          list = [];
        }
        tell();
      });
  }, [storage]);
  return {
    has: (id) => now.includes(id),
    set: useCallback(
      (id: string, no: boolean) => {
        list = [...(list ?? []).filter((x) => x !== id), ...(no ? [id] : [])].slice(-MOST);
        tell();
        void storage.setItem(KEY, JSON.stringify(list)).catch(() => undefined);
      },
      [storage],
    ),
  };
}
