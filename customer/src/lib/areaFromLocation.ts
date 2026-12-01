import type { Area, Pin } from '@/api/types';

/** An area further than this from the phone's location is not offered (the person picks by hand). */
export const MAX_AREA_DISTANCE_KM = 8;

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * "Locate me" fills the area and pin code (Agastya, 1 Dec): the phone's own
 * address lookup gives the pin code when it can; the area is the listed area
 * with that pin code nearest to the person, else simply the nearest listed
 * area within MAX_AREA_DISTANCE_KM. Nothing is guessed beyond that.
 */
export function areaFromLocation(areas: Area[], pin: Pin, postalCode?: string | null): { area: string | null; pincode: string | null } {
  const code = postalCode && /^\d{6}$/.test(postalCode.trim()) ? postalCode.trim() : null;
  const located = areas.filter((a) => Number.isFinite(a.latitude) && Number.isFinite(a.longitude));
  const byDistance = (list: Area[]) =>
    list.map((a) => ({ a, km: distanceKm(pin, a) })).sort((x, y) => x.km - y.km)[0] ?? null;
  const samePin = code ? byDistance(located.filter((a) => a.pincode === code)) ?? (areas.find((a) => a.pincode === code) ? { a: areas.find((a) => a.pincode === code)!, km: 0 } : null) : null;
  if (samePin) return { area: samePin.a.name, pincode: code };
  const nearest = byDistance(located);
  if (nearest && nearest.km <= MAX_AREA_DISTANCE_KM) return { area: nearest.a.name, pincode: code ?? nearest.a.pincode ?? null };
  return { area: null, pincode: code };
}
