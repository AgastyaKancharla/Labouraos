import type { MessageKey } from '@/i18n';

/**
 * "in 3 hours", "in 2 days", "in 20 min" — how long until a time (Indeed shows
 * "Interview starts in 4 hours"; app v3, 6 Dec 2026). Null once it has passed.
 */
export function countdown(iso: string | null | undefined, now: number = Date.now()): { key: MessageKey; params: { count: number } } | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return { key: 'time.inMinutes', params: { count: minutes } };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { key: 'time.inHours', params: { count: hours } };
  return { key: 'time.inDays', params: { count: Math.floor(hours / 24) } };
}
