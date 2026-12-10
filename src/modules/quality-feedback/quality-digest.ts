import { Prisma } from '@prisma/client';
import { QUALITY_PASS_MARK, QUALITY_QUESTIONS } from '../screens-team-lead/quality';

/** The few facts of one audit the digests need. */
export interface DigestRow {
  score: number;
  criticalFails: string[];
  answers: Prisma.JsonValue;
  formVersion: number | null;
}

export interface MissedPoint {
  key: string;
  label: string;
  missed: number;
  of: number;
}

export interface Digest {
  count: number;
  average: number | null;
  criticalFails: number;
  passMark: number;
  mostMissed: MissedPoint[];
}

export function averageOf(scores: number[]): number | null {
  return scores.length ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null;
}

/** The questions answered No or Partly most often in these audits, most first (three at most). */
export function mostMissedOf(rows: DigestRow[]): MissedPoint[] {
  const counts = new Map<string, { missed: number; of: number }>();
  for (const r of rows) {
    if (r.formVersion !== 2 || !r.answers || typeof r.answers !== 'object' || Array.isArray(r.answers)) continue;
    const answers = r.answers as Record<string, string>;
    for (const q of QUALITY_QUESTIONS) {
      const answer = answers[q.key];
      if (!answer || answer === 'na') continue;
      const entry = counts.get(q.key) ?? { missed: 0, of: 0 };
      entry.of += 1;
      if (answer === 'no' || answer === 'partly') entry.missed += 1;
      counts.set(q.key, entry);
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c.missed > 0)
    .sort((a, b) => b[1].missed - a[1].missed || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([key, c]) => ({ key, label: QUALITY_QUESTIONS.find((q) => q.key === key)?.label ?? key, missed: c.missed, of: c.of }));
}

/** Count, average (a critical fail is stored as 0), fails and the points missed most, for one period. */
export function digestOf(rows: DigestRow[]): Digest {
  return {
    count: rows.length,
    average: averageOf(rows.map((r) => r.score)),
    criticalFails: rows.filter((r) => r.criticalFails.length > 0).length,
    passMark: QUALITY_PASS_MARK,
    mostMissed: mostMissedOf(rows),
  };
}

/** "Last week: 3 reviews, average 82 (pass 80). Most missed: B3. 0 fails." Never a comment, never a phone number. */
export function digestText(period: 'week' | 'month', d: Digest): string {
  const when = period === 'week' ? 'Last week' : 'Last month';
  const reviews = `${d.count} ${d.count === 1 ? 'review' : 'reviews'}`;
  const missed = d.mostMissed.length ? ` Most missed: ${d.mostMissed[0].key} (${d.mostMissed[0].label}).` : '';
  const fails = `${d.criticalFails} ${d.criticalFails === 1 ? 'fail' : 'fails'}.`;
  return `${when}: ${reviews}, average ${d.average ?? '—'} (pass ${d.passMark}).${missed} ${fails}`;
}
