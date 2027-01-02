/** Which of our areas a job seeker's travel circles reach (straight line, as matching measures). */
export interface TravelPoint {
  latitude: number;
  longitude: number;
  km: number;
}

export interface AreaPoint {
  name: string;
  latitude: number;
  longitude: number;
}

export function kmBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** An area with no centre yet (0, 0) is never listed. */
export function hasCentre(a: { latitude: number; longitude: number }): boolean {
  return a.latitude !== 0 || a.longitude !== 0;
}

export function coveredAreas(areas: readonly AreaPoint[], points: readonly TravelPoint[], anywhere = false): AreaPoint[] {
  return areas.filter((a) => hasCentre(a) && (anywhere || points.some((p) => kmBetween(p.latitude, p.longitude, a.latitude, a.longitude) <= p.km)));
}
