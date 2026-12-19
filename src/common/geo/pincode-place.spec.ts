import { cityOfPincode, pincodePlace, placeCoordinates } from './pincode-place';

describe('Karnataka PIN codes (owner, 19 Dec 2026: no map pin, whole Karnataka)', () => {
  it('knows Mysuru, Bengaluru and Belagavi PIN codes, and nothing outside Karnataka', () => {
    expect(pincodePlace('570001')).toMatchObject({ district: 'Mysuru', state: 'Karnataka' });
    expect(pincodePlace('570001')!.latitude).toBeCloseTo(12.31, 1);
    expect(pincodePlace('560111')).toMatchObject({ district: 'Bengaluru Urban' });
    expect(pincodePlace('590001')).toMatchObject({ district: 'Belagavi' });
    expect(pincodePlace('600001')).toBeNull();
    expect(pincodePlace('5700')).toBeNull();
    expect(pincodePlace(null)).toBeNull();
    expect(cityOfPincode('560078')).toBe('Bengaluru');
    expect(cityOfPincode('570001')).toBe('Mysuru');
  });

  it('takes a real sent point, else the area centre, else the PIN code centre; never (0, 0)', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { area: { findFirst, findMany } } as never;
    expect(await placeCoordinates(prisma, { latitude: 12.9, longitude: 77.6 })).toEqual({ latitude: 12.9, longitude: 77.6, source: 'sent' });
    expect(await placeCoordinates(prisma, { latitude: 0, longitude: 0, pincode: '570001' })).toMatchObject({ source: 'pincode' });
    findFirst.mockResolvedValueOnce({ latitude: 12.91, longitude: 77.58 });
    expect(await placeCoordinates(prisma, { locality: ' JP  Nagar ', pincode: '570001' })).toEqual({ latitude: 12.91, longitude: 77.58, source: 'area' });
    expect(findFirst.mock.calls.at(-1)[0].where.nameKey).toBe('jp nagar');
    expect(await placeCoordinates(prisma, { locality: 'Nowhere', pincode: '600001' })).toBeNull();
    // Codex review (19 Dec 2026): our listed areas with the PIN code beat the India Post point.
    findMany.mockResolvedValueOnce([{ latitude: 12.9784, longitude: 77.6408 }]);
    expect(await placeCoordinates(prisma, { locality: 'New Place', pincode: '560038' })).toEqual({ latitude: 12.9784, longitude: 77.6408, source: 'pincode' });
  });

  it('leaves out post offices placed far from their district (560008 had one 90 km away)', () => {
    const p = pincodePlace('560008')!;
    expect(p.latitude).toBeCloseTo(12.968, 2);
    expect(p.longitude).toBeCloseTo(77.643, 2);
  });
});
