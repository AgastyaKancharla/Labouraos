/** CEO Home section 8 "Quality and system" (approved design, 28 Dec 2026). Pure: the groups and sums behind the tiles. */

/** Meta's error codes shown on their own line, in the order of the screen; every other code is "other". */
export const MESSAGE_ERRORS = ['131048', 'WINDOW_CLOSED', '131026', '131049', '132001', '130429'] as const;

/** Failed WhatsApp messages by error code, biggest first, "other" last; the lines add up to the total. */
export function failedByCode(rows: readonly { errorCode: string | null }[]): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const code = (MESSAGE_ERRORS as readonly string[]).includes(r.errorCode ?? '') ? (r.errorCode as string) : 'other';
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => Number(a.code === 'other') - Number(b.code === 'other') || b.count - a.count || a.code.localeCompare(b.code));
}

/** The average of the checked calls, out of 100; a critical fail counts as 0. Null when none was checked. */
export function averageScore(scores: readonly { score: number; criticalFails: readonly string[] }[]): number | null {
  if (!scores.length) return null;
  return Math.round(scores.reduce((s, r) => s + (r.criticalFails.length ? 0 : r.score), 0) / scores.length);
}
