/** "Lives: JP Nagar (10 km) · Wants work: Koramangala (5 km) · Anywhere in Bengaluru: no" (owner, 28 Dec 2026). */
export function whereLine(w: {
  locality?: string | null;
  travelDistanceKm?: number | null;
  preferredLocalities?: readonly string[] | null;
  preferredAreaKm?: Record<string, number> | null;
  anywhereInCity?: boolean | null;
}): string {
  const home = w.travelDistanceKm ?? null;
  const place = (name: string, km: number | null) => (km ? `${name} (${km} km)` : name);
  const work = (w.preferredLocalities ?? []).map((name) => place(name, w.preferredAreaKm?.[name] ?? home));
  return [
    `Lives: ${w.locality ? place(w.locality, home) : '—'}`,
    `Wants work: ${work.join(', ') || '—'}`,
    `Anywhere in Bengaluru: ${w.anywhereInCity ? 'yes' : 'no'}`,
  ].join(' · ');
}
