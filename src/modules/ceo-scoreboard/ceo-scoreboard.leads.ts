import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';

/**
 * The CEO's lead detail (owner, 23 Dec 2026): of the people who contacted us in the chosen days, who has been touched, who
 * has not, how long ago they first reached us, how they reached us, and what they want. Pure counting of people (never
 * rupees, never a phone number); the service reads the data and hands each lead over as a `LeadRow`.
 *
 * Every split below adds up to `total` exactly; the parts that cannot be known are counted as "not known", never dropped.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** How the person FIRST reached us inside the chosen days. */
export const LEAD_SOURCES = ['chat', 'missed_call', 'answered_call'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** How long before today they first reached us: today, yesterday, 2 to 7 days ago, older. */
export const LEAD_AGE_GROUPS = ['today', 'yesterday', 'days_2_7', 'older'] as const;
export type LeadAgeGroup = (typeof LEAD_AGE_GROUPS)[number];

export type LeadKind = 'job_seeker' | 'business';

export interface LeadRow {
  /** First time they reached us inside the chosen days. */
  firstAt: Date;
  source: LeadSource;
  /** A staff member replied on WhatsApp, called, or answered their call, at or after `firstAt`. */
  touched: boolean;
  /** Job seeker or business, when their number is matched to a record or the chat says so; null = not known yet. */
  kind: LeadKind | null;
  /** The trade they want (a job seeker's main trade, a business's latest vacancy trade, or a listed trade named in the chat); null = not known yet. */
  trade: string | null;
}

export interface LeadBreakdown {
  total: number;
  touched: number;
  notTouched: number;
  /** The leads nobody has answered yet, and when the longest-waiting one first reached us (null when none wait). */
  needsUsNow: { count: number; oldestWaitingSince: string | null };
  /** Always the four groups, in this order. */
  byAge: { group: LeadAgeGroup; total: number; touched: number; notTouched: number }[];
  /** Always the three ways, in this order; counts add up to `total`. */
  bySource: { source: LeadSource; count: number }[];
  /** jobSeeker + business + notKnown = total. */
  byType: { jobSeeker: number; business: number; notKnown: number };
  /** The trades wanted, biggest first; the listed counts + notKnown = total. */
  byTrade: { trades: { trade: string; count: number }[]; notKnown: number };
}

/** The group a first contact belongs to, counted in IST days back from the IST day of `now`. */
export function ageGroup(firstAt: Date, now: Date): LeadAgeGroup {
  const back = Math.round((istStartOfDay(istDayKey(now)).getTime() - istStartOfDay(istDayKey(firstAt)).getTime()) / DAY_MS);
  if (back <= 0) return 'today';
  if (back === 1) return 'yesterday';
  if (back <= 7) return 'days_2_7';
  return 'older';
}

export function leadBreakdown(rows: LeadRow[], now: Date): LeadBreakdown {
  const byAge = new Map<LeadAgeGroup, { total: number; touched: number; notTouched: number }>(LEAD_AGE_GROUPS.map((g) => [g, { total: 0, touched: 0, notTouched: 0 }]));
  const bySource = new Map<LeadSource, number>(LEAD_SOURCES.map((s) => [s, 0]));
  const tradeCounts = new Map<string, { trade: string; count: number }>();
  let touched = 0;
  let jobSeeker = 0;
  let business = 0;
  let tradeKnown = 0;
  let oldest: Date | null = null;

  for (const r of rows) {
    const age = byAge.get(ageGroup(r.firstAt, now)) as { total: number; touched: number; notTouched: number };
    age.total += 1;
    if (r.touched) {
      touched += 1;
      age.touched += 1;
    } else {
      age.notTouched += 1;
      if (!oldest || r.firstAt < oldest) oldest = r.firstAt;
    }
    bySource.set(r.source, (bySource.get(r.source) ?? 0) + 1);
    if (r.kind === 'job_seeker') jobSeeker += 1;
    else if (r.kind === 'business') business += 1;
    if (r.trade) {
      tradeKnown += 1;
      const key = r.trade.trim().toLowerCase();
      const row = tradeCounts.get(key);
      if (row) row.count += 1;
      else tradeCounts.set(key, { trade: r.trade.trim(), count: 1 });
    }
  }

  const total = rows.length;
  return {
    total,
    touched,
    notTouched: total - touched,
    needsUsNow: { count: total - touched, oldestWaitingSince: oldest ? (oldest as Date).toISOString() : null },
    byAge: LEAD_AGE_GROUPS.map((group) => ({ group, ...(byAge.get(group) as { total: number; touched: number; notTouched: number }) })),
    bySource: LEAD_SOURCES.map((source) => ({ source, count: bySource.get(source) ?? 0 })),
    byType: { jobSeeker, business, notKnown: total - jobSeeker - business },
    byTrade: { trades: [...tradeCounts.values()].sort((a, b) => b.count - a.count || a.trade.localeCompare(b.trade)), notKnown: total - tradeKnown },
  };
}
