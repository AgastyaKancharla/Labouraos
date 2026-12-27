import { formatTimeIST } from '../../../../lib/format/date';

export const count = (n: number) => n.toLocaleString('en-IN');

/** "7 h 15 min", "1 h", "45 min", "0". */
export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return m === 0 ? '0' : `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')} min`;
}

export const timeRange = (from: string, to: string | null) => `${formatTimeIST(from)}–${to ? formatTimeIST(to) : 'now'}`;

/** "499 + 99 = 598" */
export const sumLine = (parts: readonly number[], total: number) => `${parts.map(count).join(' + ')} = ${count(total)}`;
