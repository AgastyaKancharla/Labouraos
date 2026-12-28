import {
  distanceInKm, distanceLabel, loadPreferredAreaCentres, nearestTravelOrigin, preferredCentresOf, travelOrigins,
  anywhereApplies, cleanPreferredAreaKm, travelReach,
} from './travel-distance';

/** Owner, 21 Dec 2026: a job is within his travel distance of his HOME or any preferred work area; the smallest distance counts. */
describe('travel distance helper', () => {
  const home = { latitude: 12.9716, longitude: 77.5946 }; // central Bengaluru
  const banashankari = { name: 'Banashankari', latitude: 12.9255, longitude: 77.5468 };
  const whitefield = { name: 'Whitefield', latitude: 12.9698, longitude: 77.75 };
  const vacancyNearBanashankari = { latitude: 12.93, longitude: 77.55 };
  const vacancyFarFromBoth = { latitude: 13.2, longitude: 77.2 };

  it('home only: exactly the old distance, labelled with no area', () => {
    const origins = travelOrigins(home, []);
    expect(origins).toHaveLength(1);
    const nearest = nearestTravelOrigin(origins, vacancyNearBanashankari.latitude, vacancyNearBanashankari.longitude)!;
    expect(nearest.origin.kind).toBe('home');
    expect(nearest.distanceKm).toBeCloseTo(distanceInKm(home.latitude, home.longitude, vacancyNearBanashankari.latitude, vacancyNearBanashankari.longitude), 9);
    expect(distanceLabel(3.2, nearest.origin)).toBe('3.2 km');
  });

  it('a preferred area that is closer wins, and is named', () => {
    const origins = travelOrigins(home, [banashankari, whitefield]);
    const nearest = nearestTravelOrigin(origins, vacancyNearBanashankari.latitude, vacancyNearBanashankari.longitude)!;
    expect(nearest.origin).toMatchObject({ kind: 'preferred', area: 'Banashankari' });
    expect(nearest.distanceKm).toBeLessThan(1);
    expect(nearest.distanceKm).toBeLessThan(distanceInKm(home.latitude, home.longitude, vacancyNearBanashankari.latitude, vacancyNearBanashankari.longitude));
    expect(distanceLabel(0.7, nearest.origin)).toBe('0.7 km from Banashankari (work place)');
  });

  it('home stays the nearest when it is closer than every preferred area (and on a tie)', () => {
    const nearHome = nearestTravelOrigin(travelOrigins(home, [whitefield]), 12.972, 77.595)!;
    expect(nearHome.origin.kind).toBe('home');
    const tie = nearestTravelOrigin(travelOrigins(home, [{ name: 'Same place', ...home }]), 13, 77.6)!;
    expect(tie.origin.kind).toBe('home');
  });

  it('an area without a centre is skipped; no preferred areas gives the old result; far from everything is far', () => {
    const origins = travelOrigins(home, [{ name: 'Unplaced', latitude: null, longitude: null }, { name: 'Half', latitude: 12.9, longitude: null }]);
    expect(origins).toEqual([{ kind: 'home', area: null, latitude: home.latitude, longitude: home.longitude }]);
    expect(travelOrigins(home, undefined)).toEqual(origins);
    const far = nearestTravelOrigin(travelOrigins(home, [banashankari, whitefield]), vacancyFarFromBoth.latitude, vacancyFarFromBoth.longitude)!;
    expect(far.distanceKm).toBeGreaterThan(30);
  });

  it('no home pin: his preferred areas still count; nothing at all gives no origin', () => {
    const noHome = travelOrigins({ latitude: null, longitude: null }, [banashankari]);
    expect(noHome.map((o) => o.kind)).toEqual(['preferred']);
    expect(nearestTravelOrigin(travelOrigins({ latitude: null, longitude: null }, []), 12.9, 77.5)).toBeNull();
  });

  it('finds the centres by area name (case and spaces ignored), skipping unknown names', async () => {
    const findMany = jest.fn().mockResolvedValue([{ name: 'Banashankari', nameKey: 'banashankari', latitude: 12.9255, longitude: 77.5468 }]);
    const centres = await loadPreferredAreaCentres({ area: { findMany } } as never, [{ preferredLocalities: ['  BANASHANKARI ', 'Nowhere'] }, { preferredLocalities: [] }]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0].where.nameKey.in.sort()).toEqual(['banashankari', 'nowhere']);
    expect(preferredCentresOf(['banashankari', 'Nowhere'], centres)).toEqual([{ name: 'Banashankari', latitude: 12.9255, longitude: 77.5468 }]);
    // Nobody with a preferred area: no query at all.
    const none = jest.fn();
    expect((await loadPreferredAreaCentres({ area: { findMany: none } } as never, [{ preferredLocalities: [] }])).size).toBe(0);
    expect(none).not.toHaveBeenCalled();
  });
});

/** Owner, 28 Dec 2026: each place has its own km; "anywhere in the city". */
describe('travel distance helper: a km per place', () => {
  const home = { latitude: 12.9716, longitude: 77.5946 };
  const work = { name: 'Banashankari', latitude: 12.9255, longitude: 77.5468 };
  const nearWork = [12.955, 77.5468] as const; // about 3.3 km from the work place, more from home

  it('with no own km every place uses travelDistanceKm, as before', () => {
    const origins = travelOrigins(home, [work]);
    const reach = travelReach(origins, ...nearWork, 10)!;
    expect(reach).toMatchObject({ within: true, limitKm: 10 });
    expect(reach.distanceKm).toBe(nearestTravelOrigin(origins, ...nearWork)!.distanceKm);
    expect(travelReach(origins, ...nearWork, 2)!.within).toBe(false);
  });

  it('a work place is measured against its own km', () => {
    const tight = travelOrigins(home, preferredCentresOf(['Banashankari'], new Map([['banashankari', work]]), { Banashankari: 1 }));
    expect(travelReach(tight, ...nearWork, 2)!.within).toBe(false);
    const wide = travelOrigins(home, preferredCentresOf(['Banashankari'], new Map([['banashankari', work]]), { Banashankari: 5 }));
    expect(travelReach(wide, ...nearWork, 2)).toMatchObject({ within: true, limitKm: 5, origin: { area: 'Banashankari' } });
  });

  it('anywhere in the city counts only in his own city', () => {
    const me = { anywhereInCity: true, city: 'Bengaluru' };
    expect(anywhereApplies(me, 'bengaluru')).toBe(true);
    expect(anywhereApplies(me, 'Mysuru')).toBe(false);
    expect(anywhereApplies({ anywhereInCity: false, city: 'Bengaluru' }, 'Bengaluru')).toBe(false);
    expect(travelReach(travelOrigins(home, []), 13.2, 77.2, 3, true)!.within).toBe(true);
  });

  it('keeps only whole km for places on his list', () => {
    expect(cleanPreferredAreaKm({ Banashankari: 5, Gone: 3 }, ['Banashankari'])).toEqual({ banashankari: 5 });
    expect(cleanPreferredAreaKm({ Banashankari: 0 }, ['Banashankari'])).toEqual({});
    expect(cleanPreferredAreaKm(null, ['Banashankari'])).toEqual({});
  });
});
