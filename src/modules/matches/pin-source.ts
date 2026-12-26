import { pincodePlace } from '../../common/geo/pincode-place';
import { areaNameKey } from '../area/area.service';

/**
 * Is a job seeker's saved map pin a real place or only the centre of his area? (owner, 26 Dec 2026, vacancy work card).
 *
 * Nothing stores where a pin came from, and since 19 Dec 2026 the forms send no pin: the server saves the CENTRE of his
 * area (else of its PIN code). So the answer is worked out the same way the pin was made (`placeCoordinates`): the pin
 * counts as an area centre when it sits on the centre of his area, of the listed areas with his PIN code, or of the PIN
 * code itself (about 50 m), or when three or more job seekers share the very same pin (people do not share a home).
 * No new column: when a pin is saved from an area on purpose in future, this is the one place to read it from.
 */
export interface AreaCentreRow {
  nameKey: string;
  pincode: string | null;
  latitude: number;
  longitude: number;
}

/** About 50 m in degrees. */
const SAME_POINT = 0.0005;
/** This many people on one exact pin means it is a centre, not a home. */
export const SHARED_PIN_PEOPLE = 3;

interface SeekerPin {
  id: string;
  latitude: number | null;
  longitude: number | null;
  locality: string | null;
  pincode: string | null;
}

const near = (a: number, b: number) => Math.abs(a - b) <= SAME_POINT;
const pinKey = (lat: number, lon: number) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/** The centres a pin made from this area / PIN code would have (area, middle of the PIN code's areas, India Post point). */
export function derivedCentres(areas: readonly AreaCentreRow[], input: { locality: string | null; pincode: string | null }): Array<{ latitude: number; longitude: number }> {
  const out: Array<{ latitude: number; longitude: number }> = [];
  const key = input.locality ? areaNameKey(input.locality) : '';
  if (key) for (const a of areas) if (a.nameKey === key) out.push({ latitude: a.latitude, longitude: a.longitude });
  const pincode = (input.pincode ?? '').trim();
  if (/^\d{6}$/.test(pincode)) {
    const listed = areas.filter((a) => a.pincode === pincode);
    if (listed.length > 0) {
      out.push({
        latitude: listed.reduce((sum, a) => sum + a.latitude, 0) / listed.length,
        longitude: listed.reduce((sum, a) => sum + a.longitude, 0) / listed.length,
      });
    }
    const post = pincodePlace(pincode);
    if (post) out.push({ latitude: post.latitude, longitude: post.longitude });
  }
  return out;
}

/** The ids of the people (among `seekers`) whose pin is an area centre. */
export function seekersWithAreaCentrePin(seekers: readonly SeekerPin[], areas: readonly AreaCentreRow[]): Set<string> {
  const shared = new Map<string, number>();
  for (const s of seekers) {
    if (s.latitude === null || s.longitude === null) continue;
    const key = pinKey(s.latitude, s.longitude);
    shared.set(key, (shared.get(key) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const s of seekers) {
    if (s.latitude === null || s.longitude === null) continue;
    const { latitude, longitude } = s;
    if ((shared.get(pinKey(latitude, longitude)) ?? 0) >= SHARED_PIN_PEOPLE || derivedCentres(areas, s).some((c) => near(c.latitude, latitude) && near(c.longitude, longitude))) out.add(s.id);
  }
  return out;
}
