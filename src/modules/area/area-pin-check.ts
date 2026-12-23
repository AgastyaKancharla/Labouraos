import { calculateHaversineDistanceMeters } from '../../common/geo/geo.util';
import { pincodePlace } from '../../common/geo/pincode-place';

/** An area's pin more than this far from the middle of its own PIN code is suspect (a PIN code is a few km wide; 35 km leaves room for rural PIN codes). */
export const AREA_PIN_FAR_KM = 35;

export type AreaPinCheck =
  | { status: 'ok' }
  | { status: 'no_pin' }
  | { status: 'far_from_pincode'; distanceKm: number; suggested: { latitude: number; longitude: number } };

/** Pure: is the area's pin missing, or far from where its PIN code is? Never changes anything. */
export function checkAreaPin(area: { pincode?: string | null; latitude?: number | null; longitude?: number | null }): AreaPinCheck {
  const { latitude, longitude } = area;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || (latitude === 0 && longitude === 0)) return { status: 'no_pin' };
  const place = pincodePlace(area.pincode);
  if (!place) return { status: 'ok' };
  const distanceKm = calculateHaversineDistanceMeters(latitude, longitude, place.latitude, place.longitude) / 1000;
  if (distanceKm <= AREA_PIN_FAR_KM) return { status: 'ok' };
  return { status: 'far_from_pincode', distanceKm: Math.round(distanceKm), suggested: { latitude: place.latitude, longitude: place.longitude } };
}
