/**
 * Travel distance, in ONE place (owner, 21 Dec 2026, "Preferred work areas"): a job counts as within a job seeker's
 * travel distance when the vacancy is within `travelDistanceKm` of his HOME pin OR of ANY of his preferred work areas
 * (each area's centre, `Area.latitude/longitude`; an area without a centre is skipped). The distance shown and sorted
 * is the smallest of those. With no preferred areas (and for every job seeker saved before this rule) it is exactly the
 * old home-only rule. Matching, the Matches tab preview and the Laboura Field candidate card all call this.
 *
 * Owner, 28 Dec 2026: each place has its OWN km (home = `travelDistanceKm`; a work place = `preferredAreaKm`, falling
 * back to `travelDistanceKm`), and `anywhereInCity` puts every job in his own city within distance.
 */

import type { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from '../area/area.service';

export type TravelOrigin = {
  kind: 'home' | 'preferred';
  /** The area's name for a preferred origin; `null` for home. */
  area: string | null;
  latitude: number;
  longitude: number;
  /** This place's own km; absent = `travelDistanceKm`. */
  km?: number;
};

export type PreferredAreaCentre = { name: string; latitude: number | null; longitude: number | null; km?: number };

/**
 * Owner, 1 Jan 2027: a job matches within 20 km. "If someone is telling that they can travel more, then we will link them; people
 * who are not telling, it is just 20 km." So: a person who was never asked counts as 20 km; one who said more (a longer travel
 * distance, "anywhere in the city", or that he will move) matches that far; one who said less is still listed up to 20 km, marked as
 * over his limit. A place not known cannot be measured and is not cut. A pair linked by hand or where both said yes may be booked.
 */
export const DEFAULT_MATCH_KM = 20;

/** How far from one of his places a job may be: 20 km, or what he said when that is more. */
export const matchKm = (own: number | null | undefined): number => Math.max(DEFAULT_MATCH_KM, own ?? 0);

/** His places that are near enough to the vacancy to match; `tooFar` when he has places and none of them is. */
export function originsInMatchRange(
  origins: readonly TravelOrigin[], vacancyLat: number, vacancyLon: number, travelKm: number | null, anywhere = false,
): { near: TravelOrigin[]; tooFar: boolean } {
  const near = anywhere ? [...origins] : origins.filter((o) => distanceInKm(o.latitude, o.longitude, vacancyLat, vacancyLon) <= matchKm(o.km ?? travelKm));
  return { near, tooFar: origins.length > 0 && near.length === 0 };
}

/** He said he will move, or he needs a stay and the job gives one: the one case a job may be further than that. */
export const mayMove = (s: { willingToRelocate?: boolean | null; needsAccommodation?: boolean | null }, v: { extras?: string[] | null }): boolean =>
  s.willingToRelocate === true || (s.needsAccommodation === true && Boolean(v.extras?.includes('accommodation')));

/** Great-circle distance in km (haversine). */
export function distanceInKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Home first, then each preferred area that has a centre. */
export function travelOrigins(
  home: { latitude: number | null; longitude: number | null },
  preferredAreas: readonly PreferredAreaCentre[] | null | undefined,
): TravelOrigin[] {
  const out: TravelOrigin[] = [];
  if (home.latitude !== null && home.longitude !== null) {
    out.push({ kind: 'home', area: null, latitude: home.latitude, longitude: home.longitude });
  }
  for (const area of preferredAreas ?? []) {
    if (area.latitude === null || area.longitude === null) continue;
    out.push({ kind: 'preferred', area: area.name, latitude: area.latitude, longitude: area.longitude, ...(area.km ? { km: area.km } : {}) });
  }
  return out;
}

/** The origin closest to the vacancy and its distance (home wins a tie), or null when there is no origin. */
export function nearestTravelOrigin(
  origins: readonly TravelOrigin[],
  vacancyLat: number,
  vacancyLon: number,
): { distanceKm: number; origin: TravelOrigin } | null {
  let best: { distanceKm: number; origin: TravelOrigin } | null = null;
  for (const origin of origins) {
    const distanceKm = distanceInKm(origin.latitude, origin.longitude, vacancyLat, vacancyLon);
    if (best === null || distanceKm < best.distanceKm) best = { distanceKm, origin };
  }
  return best;
}

export type TravelReach = { distanceKm: number; origin: TravelOrigin; limitKm: number | null; within: boolean };

/**
 * Is the vacancy within reach, and from which place? Each origin is measured against its own km (else `fallbackKm`).
 * The place shown is the nearest one that reaches it; when none does, the one that misses by the least. With one km
 * for every place this is exactly the nearest origin, as before.
 */
export function travelReach(
  origins: readonly TravelOrigin[],
  vacancyLat: number,
  vacancyLon: number,
  fallbackKm: number | null,
  anywhere = false,
): TravelReach | null {
  if (anywhere) {
    const nearest = nearestTravelOrigin(origins, vacancyLat, vacancyLon);
    return nearest && { ...nearest, limitKm: nearest.origin.km ?? fallbackKm, within: true };
  }
  let best: TravelReach | null = null;
  const excess = (r: TravelReach) => (r.limitKm === null ? r.distanceKm : r.distanceKm - r.limitKm);
  for (const origin of origins) {
    const distanceKm = distanceInKm(origin.latitude, origin.longitude, vacancyLat, vacancyLon);
    const limitKm = origin.km ?? fallbackKm;
    const reach = { distanceKm, origin, limitKm, within: limitKm !== null && distanceKm <= limitKm };
    const better = best === null
      || (reach.within !== best.within ? reach.within : reach.within ? distanceKm < best.distanceKm : excess(reach) < excess(best));
    if (better) best = reach;
  }
  return best;
}

/** "Anywhere in the city" counts only for a vacancy in his own city. */
export function anywhereApplies(
  seeker: { anywhereInCity?: boolean | null; city?: string | null },
  vacancyCity: string | null | undefined,
): boolean {
  return seeker.anywhereInCity === true && !!seeker.city && !!vacancyCity
    && seeker.city.trim().toLowerCase() === vacancyCity.trim().toLowerCase();
}

/**
 * `preferredAreaKm` as saved: whole km 1-500 keyed by area name key, only for places on his list. A place left out
 * (or an unreadable value) uses `travelDistanceKm`.
 */
export function cleanPreferredAreaKm(value: unknown, preferredLocalities: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out;
  const wanted = new Set(preferredLocalities.map(areaNameKey));
  for (const [name, km] of Object.entries(value)) {
    const key = areaNameKey(name);
    if (wanted.has(key) && typeof km === 'number' && Number.isInteger(km) && km >= 1 && km <= 500) out[key] = km;
  }
  return out;
}

/** The saved per-place km under the names on his list (what the screens show); a place with none is left out. */
export function areaKmByName(stored: unknown, preferredLocalities: readonly string[]): Record<string, number> {
  const km = cleanPreferredAreaKm(stored, preferredLocalities);
  return Object.fromEntries(preferredLocalities.flatMap((name) => (km[areaNameKey(name)] ? [[name, km[areaNameKey(name)]]] : [])));
}

/** Wording on a card: "3.2 km from Banashankari (work place)"; home reads "3.2 km". */
export function distanceLabel(distanceKm: number, origin: TravelOrigin | null): string {
  return origin?.kind === 'preferred' && origin.area ? `${distanceKm} km from ${origin.area} (work place)` : `${distanceKm} km`;
}

/**
 * The centres of the areas named in `preferredLocalities`, keyed by the area's `nameKey` (one query for everyone passed).
 * A name that is not in our Area list, or an area without a centre, is simply absent: it is skipped, never an error.
 */
export async function loadPreferredAreaCentres(
  prisma: Pick<PrismaService, 'area'>,
  seekers: ReadonlyArray<{ preferredLocalities?: readonly string[] | null }>,
): Promise<Map<string, PreferredAreaCentre>> {
  const keys = new Set<string>();
  for (const seeker of seekers) for (const name of seeker.preferredLocalities ?? []) if (name.trim()) keys.add(areaNameKey(name));
  const out = new Map<string, PreferredAreaCentre>();
  if (keys.size === 0) return out;
  const rows = await prisma.area.findMany({
    where: { nameKey: { in: [...keys] }, latitude: { not: null }, longitude: { not: null } },
    select: { name: true, nameKey: true, latitude: true, longitude: true },
  });
  for (const row of rows) out.set(row.nameKey, { name: row.name, latitude: row.latitude, longitude: row.longitude });
  return out;
}

/** The centres of one person's preferred areas, in the order he gave them. */
export function preferredCentresOf(
  preferredLocalities: readonly string[] | null | undefined,
  centres: ReadonlyMap<string, PreferredAreaCentre>,
  areaKm?: unknown,
): PreferredAreaCentre[] {
  const km = cleanPreferredAreaKm(areaKm, preferredLocalities ?? []);
  const out: PreferredAreaCentre[] = [];
  for (const name of preferredLocalities ?? []) {
    const centre = centres.get(areaNameKey(name));
    const own = km[areaNameKey(name)];
    if (centre) out.push(own ? { ...centre, km: own } : centre);
  }
  return out;
}

/**
 * How a distance is worded for an agent (owner, 26 Dec 2026, vacancy work card). The number is always the straight line the
 * matching engine already worked out (`distanceKm`); only the words around it change with how good the two pins are:
 * - both pins real: "6.2 km straight line";
 * - his pin is an area centre (or the centre of one of his preferred areas): "about 6 km (his area to the shop)";
 * - no pin: "Distance not known, ask his area". A number is never made up.
 */
export type DistanceKind = 'exact' | 'area' | 'unknown';
export interface DistanceWording {
  kind: DistanceKind;
  /** The straight-line km to 0.1, or null when not known. */
  km: number | null;
  /** What the screen prints, big, on each person row. */
  text: string;
}

export const DISTANCE_UNKNOWN_TEXT = 'Distance not known, ask his area';

export function distanceWording(input: {
  /** Straight-line km (0.1) from the engine; null when either pin is missing. */
  km: number | null;
  /** The nearest origin is one of his preferred work areas (an area centre by nature): its name. */
  fromPreferredArea?: string | null;
  /** His home pin is the centre of his area or PIN code, not a place he lives at. */
  homePinIsAreaCentre?: boolean;
}): DistanceWording {
  const { km } = input;
  if (km === null || !Number.isFinite(km) || km < 0) return { kind: 'unknown', km: null, text: DISTANCE_UNKNOWN_TEXT };
  const preferred = input.fromPreferredArea?.trim();
  if (preferred || input.homePinIsAreaCentre) {
    const rounded = Math.round(km);
    const about = km < 0.5 ? 'under 1 km' : `about ${rounded} km`;
    return { kind: 'area', km, text: preferred ? `${about} from ${preferred} (work place)` : `${about} (his area to the shop)` };
  }
  return { kind: 'exact', km, text: `${km.toFixed(1)} km straight line` };
}
