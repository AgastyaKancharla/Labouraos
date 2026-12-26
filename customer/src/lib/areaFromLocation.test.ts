import { areaFromLocation, usableAreas } from './areaFromLocation';

const areas = [
  { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
  { name: 'Jayanagar', pincode: '560041', latitude: 12.925, longitude: 77.5938 },
  { name: 'Koramangala', pincode: '560034', latitude: 12.9352, longitude: 77.6245 },
];

describe('Locate me fills area and pin code', () => {
  it('uses the phone pin code to pick the area', () => {
    expect(areaFromLocation(areas, { latitude: 12.918, longitude: 77.592 }, '560078')).toMatchObject({ area: 'JP Nagar', pincode: '560078' });
  });
  it("a pin code shared by several areas does not move the person kilometres away: the phone's own name for the place wins", () => {
    // Owner's phone, 26 Dec 2026: at JP Nagar 8th Phase it said BTM Layout 2nd Stage, the only area listed for 560076.
    const btm = [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }];
    const home = { latitude: 12.8805, longitude: 77.5785 };
    expect(areaFromLocation(btm, home, '560076', 'JP Nagar 8th Phase')).toEqual({ area: 'JP Nagar 8th Phase', pincode: '560076', pin: { latitude: 12.88, longitude: 77.58 } });
    // The phone knows only the city: no area is made up, the person picks.
    expect(areaFromLocation(btm, home, '560076', 'Bengaluru')).toEqual({ area: null, pincode: '560076', pin: null });
  });
  it('without a pin code, takes the nearest listed area and its pin code', () => {
    expect(areaFromLocation(areas, { latitude: 12.907, longitude: 77.586 }, null)).toEqual({ area: 'JP Nagar', pincode: '560078', pin: { latitude: 12.9063, longitude: 77.5857 } });
  });
  it('far from every area: no area, keeps the phone pin code', () => {
    expect(areaFromLocation(areas, { latitude: 13.5, longitude: 78.5 }, '563101')).toEqual({ area: null, pincode: '563101', pin: null });
  });
  it('ignores a malformed pin code', () => {
    expect(areaFromLocation(areas, { latitude: 13.5, longitude: 78.5 }, 'abc')).toEqual({ area: null, pincode: null, pin: null });
  });
  it("an area that is not in the list, anywhere in India: the phone's own name for it, and its place to about a kilometre", () => {
    expect(areaFromLocation(areas, { latitude: 13.340881, longitude: 74.742142 }, '576101', 'Udupi')).toEqual({ area: 'Udupi', pincode: '576101', pin: { latitude: 13.34, longitude: 74.74 } });
  });
  it('the listed area with the name the phone gives comes before another one with the same pin code', () => {
    expect(areaFromLocation(areas, { latitude: 12.926, longitude: 77.594 }, '560011', 'jayanagar')).toMatchObject({ area: 'Jayanagar', pincode: '560011' });
  });
  it("the office's half-typed areas (no PIN code or no place) are not offered", () => {
    expect(usableAreas([...areas, { name: ',madavara', pincode: null, latitude: null, longitude: null }, { name: 'ANEKAL', pincode: '562106', latitude: null, longitude: null }])).toEqual(areas);
    expect(usableAreas(undefined)).toEqual([]);
  });
});
