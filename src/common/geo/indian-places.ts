import { calculateHaversineDistanceMeters } from './geo.util';
import { INDIAN_PLACES } from './indian-places.data';

export interface IndianPlace {
  name: string;
  city: string;
  /** 1 = a suburb everyone knows, 2 = a part of one (a phase, a stage), 3 = a small area. */
  rank: number;
  latitude: number;
  longitude: number;
}

let all: IndianPlace[] | null = null;

/** Every named area we know, read once. */
export function indianPlaces(): readonly IndianPlace[] {
  all ??= Object.entries(INDIAN_PLACES).flatMap(([city, rows]) =>
    rows.split('\n').filter(Boolean).map((row) => {
      const [name = '', rank, latitude, longitude] = row.split('|');
      return { name, city, rank: Number(rank), latitude: Number(latitude), longitude: Number(longitude) };
    }),
  );
  return all;
}

/** "J.P. Nagar 1st phase", "jp nagar" and "JP  Nagar" read the same. */
export const placeKey = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

const kmBetween = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) =>
  calculateHaversineDistanceMeters(a.latitude, a.longitude, b.latitude, b.longitude) / 1000;

/** Areas with this name: names that start with it first, then the well-known ones, then the nearest. */
export function findPlaces(query: string, near: { latitude: number; longitude: number } | null, limit: number): IndianPlace[] {
  const key = placeKey(query);
  if (key.length < 2) return [];
  return indianPlaces()
    .filter((p) => placeKey(p.name).includes(key))
    .map((p) => ({ p, starts: placeKey(p.name).startsWith(key) ? 0 : 1, km: near ? kmBetween(near, p) : 0 }))
    // In the same city as the person first: there is a "Gandhi Nagar" everywhere.
    .sort((a, b) => Number(a.km > 60) - Number(b.km > 60) || a.starts - b.starts || a.p.rank - b.p.rank || a.km - b.km || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map(({ p }) => p);
}

/** Named areas around a point, nearest first. */
export function placesAround(point: { latitude: number; longitude: number }, withinKm: number): { name: string; rank: number; km: number }[] {
  return indianPlaces()
    // A rough box first: the exact distance only for those inside it.
    .filter((p) => Math.abs(p.latitude - point.latitude) * 111 <= withinKm && Math.abs(p.longitude - point.longitude) * 100 <= withinKm * 1.15)
    .map((p) => ({ name: p.name, rank: p.rank, km: Math.round(kmBetween(point, p) * 10) / 10 }))
    .filter((p) => p.km <= withinKm)
    .sort((a, b) => a.km - b.km);
}
