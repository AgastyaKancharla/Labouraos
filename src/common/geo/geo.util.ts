/**
 * Calculates great-circle distance between two points on Earth using the Haversine formula.
 * @returns distance in meters
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371e3; // Earth's mean radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaPhi = toRad(lat2 - lat1);
  const deltaLambda = toRad(lon2 - lon1);

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export const DEFAULT_GEOFENCE_RADIUS_METERS = 500;

/**
 * 1 Dec (owner): a visit or shop photo taken more than this far from the business's pin
 * shows the Team Lead a warning (Businesses to check, Visit proof) and opens a visit flag.
 * Override with PHOTO_PIN_WARNING_METERS.
 */
export const DEFAULT_PHOTO_PIN_WARNING_METERS = 200;

export function photoPinWarningMeters(): number {
  return Number(process.env.PHOTO_PIN_WARNING_METERS) || DEFAULT_PHOTO_PIN_WARNING_METERS;
}

type Pinned = { latitude?: number | null; longitude?: number | null; mapsLatitude?: number | null; mapsLongitude?: number | null };

/** The business's pin: the registered location, else the Google Maps link's point. */
export function businessPin(b: Pinned | null | undefined): { latitude: number; longitude: number } | null {
  if (!b) return null;
  if (typeof b.latitude === 'number' && typeof b.longitude === 'number') return { latitude: b.latitude, longitude: b.longitude };
  if (typeof b.mapsLatitude === 'number' && typeof b.mapsLongitude === 'number') return { latitude: b.mapsLatitude, longitude: b.mapsLongitude };
  return null;
}

/** Whole metres from the business's pin to a reading, or null when either is unknown. */
export function metresFromPin(b: Pinned | null | undefined, reading: { latitude?: number | null; longitude?: number | null } | null | undefined): number | null {
  const pin = businessPin(b);
  if (!pin || !reading || typeof reading.latitude !== 'number' || typeof reading.longitude !== 'number') return null;
  return Math.round(calculateHaversineDistanceMeters(pin.latitude, pin.longitude, reading.latitude, reading.longitude));
}
