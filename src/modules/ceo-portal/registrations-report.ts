/**
 * Owner, 21 Dec 2026 (21:03): "how many people registered, how they registered, how long it took, their traits".
 * Pure: turns one row per registered job seeker into the report. Counts and minutes only; no rupee totals.
 */
export type RegistrationChannel = 'call' | 'whatsapp' | 'field_agent' | 'referral_partner' | 'app' | 'other';
export const CHANNELS: readonly RegistrationChannel[] = ['call', 'whatsapp', 'field_agent', 'referral_partner', 'app', 'other'];

export interface RegistrationRow {
  createdAt: Date;
  /** The earliest we heard from them: a missed call, a WhatsApp message or the registration itself. */
  firstContactAt: Date;
  firstContactKind: 'call' | 'whatsapp' | 'registration';
  referred: boolean;
  registrarRole: string | null;
  hasAppProfile: boolean;
  linkOpened: boolean;
  consentAt: Date | null;
  paid99At: Date | null;
  trade: string | null;
  area: string | null;
}

export function channelOf(r: Pick<RegistrationRow, 'referred' | 'registrarRole' | 'hasAppProfile' | 'firstContactKind'>): RegistrationChannel {
  if (r.referred) return 'referral_partner';
  if (r.registrarRole === 'field_agent') return 'field_agent';
  if (!r.registrarRole && r.hasAppProfile) return 'app';
  if (r.firstContactKind === 'whatsapp') return 'whatsapp';
  if (r.registrarRole === 'call_agent' || r.firstContactKind === 'call') return 'call';
  return 'other';
}

const IST_MS = 5.5 * 3600 * 1000;
/** The IST day (yyyy-mm-dd) of an instant. */
export function istDayKey(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}
/** The Monday (yyyy-mm-dd) of the IST week of an instant. */
export function istWeekKey(at: Date): string {
  const d = new Date(at.getTime() + IST_MS);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export function medianMinutes(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const m = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(m);
}

const minutesBetween = (from: Date, to: Date) => Math.max(0, (to.getTime() - from.getTime()) / 60000);
const norm = (v: string | null) => (v ?? '').trim().replace(/\s+/g, ' ');

function top(rows: Array<string | null>, limit: number) {
  const counts = new Map<string, number>();
  for (const raw of rows) {
    const name = norm(raw);
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([name, count]) => ({ name, count }));
}

export interface RegistrationsReport {
  granularity: 'day' | 'week';
  totals: { registered: number; openedLink: number; finishedConsent: number; paid99: number };
  medianMinutesToConsent: number | null;
  medianMinutesToPaid99: number | null;
  byChannel: Array<{ channel: RegistrationChannel; count: number }>;
  periods: Array<{ period: string; registered: number; byChannel: Record<RegistrationChannel, number> }>;
  topTrades: Array<{ name: string; count: number }>;
  topAreas: Array<{ name: string; count: number }>;
  /** Trade by area: the biggest pairs. */
  topTradeAreas: Array<{ trade: string; area: string; count: number }>;
}

export function buildRegistrationsReport(rows: readonly RegistrationRow[], granularity: 'day' | 'week'): RegistrationsReport {
  const key = granularity === 'week' ? istWeekKey : istDayKey;
  const periods = new Map<string, { registered: number; byChannel: Record<RegistrationChannel, number> }>();
  const channels = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<RegistrationChannel, number>;
  const toConsent: number[] = [];
  const toPaid: number[] = [];
  const pairs = new Map<string, { trade: string; area: string; count: number }>();
  for (const r of rows) {
    const channel = channelOf(r);
    channels[channel] += 1;
    const p = key(r.createdAt);
    const slot = periods.get(p) ?? { registered: 0, byChannel: Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<RegistrationChannel, number> };
    slot.registered += 1;
    slot.byChannel[channel] += 1;
    periods.set(p, slot);
    if (r.consentAt) toConsent.push(minutesBetween(r.firstContactAt, r.consentAt));
    if (r.paid99At) toPaid.push(minutesBetween(r.firstContactAt, r.paid99At));
    const trade = norm(r.trade);
    const area = norm(r.area);
    if (trade && area) {
      const k = `${trade.toLowerCase()}|${area.toLowerCase()}`;
      const row = pairs.get(k) ?? { trade, area, count: 0 };
      row.count += 1;
      pairs.set(k, row);
    }
  }
  return {
    granularity,
    totals: {
      registered: rows.length,
      openedLink: rows.filter((r) => r.linkOpened || r.consentAt || r.paid99At).length,
      finishedConsent: rows.filter((r) => r.consentAt).length,
      paid99: rows.filter((r) => r.paid99At).length,
    },
    medianMinutesToConsent: medianMinutes(toConsent),
    medianMinutesToPaid99: medianMinutes(toPaid),
    byChannel: CHANNELS.map((channel) => ({ channel, count: channels[channel] })),
    periods: [...periods.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([period, v]) => ({ period, ...v })),
    topTrades: top(rows.map((r) => r.trade), 10),
    topAreas: top(rows.map((r) => r.area), 10),
    topTradeAreas: [...pairs.values()].sort((a, b) => b.count - a.count || a.trade.localeCompare(b.trade)).slice(0, 10),
  };
}
