import { describe, expect, it } from 'vitest';
import { centreOfPincode } from './kit';

describe('centreOfPincode (owner, 18 Dec 2026: "set pin is not working")', () => {
  const areas = [
    { name: 'JP Nagar 7th Phase', pincode: '560078', latitude: 12.9, longitude: 77.58 },
    { name: 'JP Nagar 8th Phase', pincode: '560078', latitude: 12.92, longitude: 77.6 },
    { name: 'Added today', pincode: '560078', latitude: 0, longitude: 0 },
    { name: 'Jayanagar', pincode: '560041', latitude: 12.93, longitude: 77.58 },
  ];
  it('a full PIN code gives the middle of the listed areas with that PIN code (areas with no centre left out)', () => {
    expect(centreOfPincode(areas, '560078')).toEqual({ latitude: 12.91, longitude: 77.59 });
  });
  it('nothing for a part PIN code or one not on the list', () => {
    expect(centreOfPincode(areas, '56007')).toBeNull();
    expect(centreOfPincode(areas, '560099')).toBeNull();
  });
});
