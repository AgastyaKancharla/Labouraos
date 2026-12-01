import { photosFromPin } from './business-checks.service';
import { businessPin, metresFromPin } from '../../common/geo/geo.util';

describe('1 Dec (owner): photos taken far from the business pin warn the Team Lead', () => {
  const pin = { latitude: 12.9063, longitude: 77.5857, mapsLatitude: null, mapsLongitude: null };

  it('uses the registered location, else the Maps point', () => {
    expect(businessPin(pin)).toEqual({ latitude: 12.9063, longitude: 77.5857 });
    expect(businessPin({ latitude: null, longitude: null, mapsLatitude: 1, mapsLongitude: 2 })).toEqual({ latitude: 1, longitude: 2 });
    expect(businessPin({ latitude: null, longitude: null })).toBeNull();
    expect(metresFromPin(pin, { latitude: null, longitude: null })).toBeNull();
  });

  it('warns above 200 m and lists each photo with who took it', () => {
    const result = photosFromPin(
      {
        ...pin,
        visits: [{ latitude: 12.8702949, longitude: 77.5808955, visitedAt: new Date('2026-12-01T08:41:47Z'), staffId: 's1' }],
        ownerPhotos: [
          { kind: 'owner_selfie', takenAt: new Date('2026-12-01T08:45:00Z'), latitude: null, longitude: null },
          { kind: 'shop_board', takenAt: new Date('2026-12-01T08:46:00Z'), latitude: 12.9064, longitude: 77.5858 },
        ],
      },
      new Map([['s1', 'fa test']]),
    );
    expect(result.warn).toBe(true);
    expect(result.warnAboveMeters).toBe(200);
    expect(result.farthestMeters).toBeGreaterThan(3900);
    expect(result.photos.map((p) => [p.what, p.by])).toEqual([['visit_photo', 'fa test'], ['shop_photo', null]]);
  });

  it('an older far visit still warns behind many nearby ones (farthest listed first)', () => {
    const near = Array.from({ length: 6 }, (_, i) => ({ latitude: 12.9064, longitude: 77.5858, visitedAt: new Date(Date.UTC(2026, 11, 1, 10, i)), staffId: null }));
    const old = { latitude: 12.8702949, longitude: 77.5808955, visitedAt: new Date('2026-11-20T08:00:00Z'), staffId: null };
    const result = photosFromPin({ ...pin, visits: [...near, old], ownerPhotos: [] }, new Map());
    expect(result.warn).toBe(true);
    expect(result.photos).toHaveLength(5);
    expect(result.photos[0].at).toBe('2026-11-20T08:00:00.000Z');
    expect(result.photos[1].meters).toBeLessThan(200);
  });

  it('does not warn within 200 m or without a pin', () => {
    const near = photosFromPin({ ...pin, visits: [{ latitude: 12.9070, longitude: 77.5860, visitedAt: new Date(), staffId: null }], ownerPhotos: [] }, new Map());
    expect(near.warn).toBe(false);
    const noPin = photosFromPin({ latitude: null, longitude: null, mapsLatitude: null, mapsLongitude: null, visits: [{ latitude: 1, longitude: 1, visitedAt: new Date(), staffId: null }], ownerPhotos: [] }, new Map());
    expect(noPin).toMatchObject({ pinSet: false, warn: false, farthestMeters: null, photos: [] });
  });
});
