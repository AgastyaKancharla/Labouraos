import { File, Paths } from 'expo-file-system';

/**
 * App v3 (6 Dec 2026): the last Home and My jobs answers are kept on the phone,
 * in the app's own cache folder, so they open without internet ("Updated 10
 * min ago"). Cleared at sign-out. Where files cannot be used (tests, web) the
 * copy lives in memory only.
 */
const PREFIX = 'laboura-offline-';
const memory = new Map<string, string>();

function fileFor(key: string): File | null {
  try {
    return new File(Paths.cache, `${PREFIX}${key.replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
  } catch {
    return null;
  }
}

export interface CachedCopy<T> {
  data: T;
  /** When it was saved (ms since 1970). */
  savedAt: number;
}

export async function loadCached<T>(key: string): Promise<CachedCopy<T> | null> {
  let text = memory.get(key) ?? null;
  if (text === null) {
    try {
      const file = fileFor(key);
      if (file?.exists && typeof file.text === 'function') text = await file.text();
    } catch {
      text = null;
    }
  }
  if (!text) return null;
  try {
    return JSON.parse(text) as CachedCopy<T>;
  } catch {
    return null;
  }
}

export function saveCached<T>(key: string, data: T, now: number = Date.now()): void {
  const text = JSON.stringify({ data, savedAt: now });
  memory.set(key, text);
  try {
    const file = fileFor(key);
    if (file && typeof file.write === 'function') {
      if (!file.exists) file.create();
      file.write(text);
    }
  } catch {
    // Memory only: the copy is gone when the app closes.
  }
}

/** Sign-out: no one else on this phone sees the last screens. */
export function clearCached(): void {
  for (const key of memory.keys()) {
    try {
      fileFor(key)?.delete();
    } catch {
      // nothing to delete
    }
  }
  memory.clear();
}
