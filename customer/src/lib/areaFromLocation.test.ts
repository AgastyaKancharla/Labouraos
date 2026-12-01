import { areaFromLocation } from './areaFromLocation';

const areas = [
  { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
  { name: 'Jayanagar', pincode: '560041', latitude: 12.925, longitude: 77.5938 },
  { name: 'Koramangala', pincode: '560034', latitude: 12.9352, longitude: 77.6245 },
];

describe('Locate me fills area and pin code', () => {
  it('uses the phone pin code to pick the area', () => {
    expect(areaFromLocation(areas, { latitude: 12.93, longitude: 77.62 }, '560078')).toEqual({ area: 'JP Nagar', pincode: '560078' });
  });
  it('without a pin code, takes the nearest listed area and its pin code', () => {
    expect(areaFromLocation(areas, { latitude: 12.907, longitude: 77.586 }, null)).toEqual({ area: 'JP Nagar', pincode: '560078' });
  });
  it('far from every area: no area, keeps the phone pin code', () => {
    expect(areaFromLocation(areas, { latitude: 13.5, longitude: 78.5 }, '563101')).toEqual({ area: null, pincode: '563101' });
  });
  it('ignores a malformed pin code', () => {
    expect(areaFromLocation(areas, { latitude: 13.5, longitude: 78.5 }, 'abc')).toEqual({ area: null, pincode: null });
  });
});
