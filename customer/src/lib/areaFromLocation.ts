import type { Area, Pin } from '@/api/types';

/** A listed area further than this from the phone is not "where you are" (the person picks by hand). */
export const MAX_AREA_DISTANCE_KM = 3;
/** The phone's own name for a place this wide says nothing about the area. */
const WHOLE_CITY = /^(bengaluru|bangalore|bangaluru)( (urban|rural|north|south|east|west))?$/i;

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** To about a kilometre: enough to measure the way to work, never a person's own house. */
export function roughPin(at: { latitude: number; longitude: number }): Pin {
  return { latitude: Number(at.latitude.toFixed(2)), longitude: Number(at.longitude.toFixed(2)) };
}

/**
 * The areas of the server's list that can be offered: with a PIN code and a place on the map. The office's list also holds
 * names typed on calls ("BAGALORE", ",madavara") with neither: nothing can be measured from those, and saving one fails.
 */
export function usableAreas(areas: readonly { name: string; pincode?: string | null; latitude?: number | null; longitude?: number | null }[] | null | undefined): Area[] {
  return (areas ?? []).flatMap((a) =>
    a.pincode && /^\d{6}$/.test(a.pincode) && typeof a.latitude === 'number' && typeof a.longitude === 'number'
      ? [{ name: a.name, pincode: a.pincode, latitude: a.latitude, longitude: a.longitude }]
      : [],
  );
}

export interface FoundArea {
  area: string | null;
  pincode: string | null;
  /** The listed area's own centre, else the phone's place to about a kilometre. */
  pin: Pin | null;
}

/**
 * "Use my location" fills the area and PIN code (Agastya, 1 and 26 Dec): the listed area with the name the phone gives, else
 * the phone's own name for the place, else the nearest listed area within MAX_AREA_DISTANCE_KM, one with the same PIN code
 * first. A PIN code alone proves no area: 560076 is JP Nagar 8th Phase and Arekere too, and the only area listed for it was
 * BTM Layout 2nd Stage, kilometres away (owner's phone, 26 Dec). Nothing is guessed beyond that.
 */
export function areaFromLocation(areas: Area[], pin: Pin, postalCode?: string | null, areaName?: string | null): FoundArea {
  const code = postalCode && /^\d{6}$/.test(postalCode.trim()) ? postalCode.trim() : null;
  const located = areas.filter((a) => Number.isFinite(a.latitude) && Number.isFinite(a.longitude));
  const nearestOf = (list: Area[]) => list.map((a) => ({ a, km: distanceKm(pin, a) })).sort((x, y) => x.km - y.km)[0] ?? null;
  const listed = (a: Area): FoundArea => ({ area: a.name, pincode: code ?? a.pincode, pin: { latitude: a.latitude, longitude: a.longitude } });
  const said = areaName?.trim() ?? '';
  const name = WHOLE_CITY.test(said) ? '' : said;
  const near = (list: Area[]) => {
    const best = nearestOf(list);
    return best && best.km <= MAX_AREA_DISTANCE_KM ? best.a : null;
  };
  const sameName = name ? near(located.filter((a) => a.name.toLowerCase() === name.toLowerCase())) : null;
  if (sameName) return listed(sameName);
  if (name && code) return { area: name.slice(0, 120), pincode: code, pin: roughPin(pin) };
  const nearest = (code ? near(located.filter((a) => a.pincode === code)) : null) ?? near(located);
  if (nearest) return listed(nearest);
  return { area: name ? name.slice(0, 120) : null, pincode: code, pin: name ? roughPin(pin) : null };
}
