import { distanceWording, DISTANCE_UNKNOWN_TEXT } from '../vacancy/travel-distance';
import { derivedCentres, seekersWithAreaCentrePin, SHARED_PIN_PEOPLE } from './pin-source';

/** Owner, 26 Dec 2026: the distance on a person row says how good the two pins are, and never invents a number. */
describe('distance wording', () => {
  it('both pins real: the straight line to 0.1 km', () => {
    expect(distanceWording({ km: 6.2 })).toEqual({ kind: 'exact', km: 6.2, text: '6.2 km straight line' });
    expect(distanceWording({ km: 3 }).text).toBe('3.0 km straight line');
  });

  it('his pin is an area centre: about N km, naming what it measures', () => {
    expect(distanceWording({ km: 6.2, homePinIsAreaCentre: true })).toEqual({ kind: 'area', km: 6.2, text: 'about 6 km (his area to the shop)' });
    expect(distanceWording({ km: 5.6, homePinIsAreaCentre: true }).text).toBe('about 6 km (his area to the shop)');
    expect(distanceWording({ km: 0.3, homePinIsAreaCentre: true }).text).toBe('under 1 km (his area to the shop)');
  });

  it('the nearest place is a preferred area: it is an area centre by nature, and it is named', () => {
    expect(distanceWording({ km: 2.7, fromPreferredArea: 'Banashankari' }).text).toBe('about 3 km (his preferred area Banashankari to the shop)');
  });

  it('no pin on either side: "Distance not known, ask his area", with no number', () => {
    for (const km of [null, Number.NaN, -1]) {
      expect(distanceWording({ km, homePinIsAreaCentre: true })).toEqual({ kind: 'unknown', km: null, text: DISTANCE_UNKNOWN_TEXT });
    }
    expect(DISTANCE_UNKNOWN_TEXT).toBe('Distance not known, ask his area');
  });
});

describe('is his pin only the centre of his area?', () => {
  const areas = [
    { nameKey: 'jp nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
    { nameKey: 'jp nagar 8th phase', pincode: '560078', latitude: 12.8921, longitude: 77.5772 },
  ];
  const seeker = (id: string, latitude: number | null, longitude: number | null, locality: string | null = 'JP Nagar', pincode: string | null = '560078') => ({ id, latitude, longitude, locality, pincode });

  it('the pin the server saves from his area is an area centre', () => {
    expect(derivedCentres(areas, { locality: 'jp  nagar', pincode: null })).toEqual([{ latitude: 12.9063, longitude: 77.5857 }]);
    const out = seekersWithAreaCentrePin([seeker('a', 12.9063, 77.5857)], areas);
    expect([...out]).toEqual(['a']);
  });

  it('the middle of the listed areas with his PIN code is an area centre too', () => {
    const middle = { lat: (12.9063 + 12.8921) / 2, lon: (77.5857 + 77.5772) / 2 };
    expect(seekersWithAreaCentrePin([seeker('a', middle.lat, middle.lon, 'Somewhere else')], areas).has('a')).toBe(true);
  });

  it('a pin that is nowhere near any centre, alone, is treated as a real place', () => {
    expect(seekersWithAreaCentrePin([seeker('a', 12.9301, 77.6102)], areas).has('a')).toBe(false);
  });

  it(`${SHARED_PIN_PEOPLE} or more people on the very same pin means it is a centre, not a home`, () => {
    const same = [seeker('a', 12.9301, 77.6102), seeker('b', 12.9301, 77.6102)];
    expect(seekersWithAreaCentrePin(same, areas).size).toBe(0);
    const three = [...same, seeker('c', 12.9301, 77.6102), seeker('d', 12.95, 77.64)];
    const out = seekersWithAreaCentrePin(three, areas);
    expect([...out].sort()).toEqual(['a', 'b', 'c']);
  });

  it('a person with no pin is never flagged', () => {
    expect(seekersWithAreaCentrePin([seeker('a', null, null)], areas).size).toBe(0);
  });
});
