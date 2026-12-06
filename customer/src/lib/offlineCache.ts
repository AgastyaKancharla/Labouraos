import { Directory, File, Paths } from 'expo-file-system';
import type { MessageKey } from '@/i18n';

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

/** Sign-out: no one else on this phone sees the last screens (every saved copy, also from earlier app runs). */
export function clearCached(): void {
  memory.clear();
  try {
    const dir = new Directory(Paths.cache);
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name.startsWith(PREFIX)) entry.delete();
    }
  } catch {
    // No files (tests, web): memory was enough.
  }
}

/** "10 min" / "3 hours": how long ago the saved copy was made, for "No internet. Showing what you saw … ago." */
export function offlineAgo(savedAt: number, now: number, t: (key: MessageKey, params?: Record<string, string | number>) => string): string {
  const minutes = Math.max(1, Math.round((now - savedAt) / 60_000));
  return minutes < 60 ? t('offline.minutes', { count: minutes }) : t('offline.hours', { count: Math.round(minutes / 60) });
}
