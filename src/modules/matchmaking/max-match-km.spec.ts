import { assessFit, PreviewSeeker, PreviewVacancy } from '../matches/match-preview.rules';
import { TRADE_CATALOGUE } from '../trade/trade-catalogue';
import { makeTradeResolver } from '../trade/related-trades';
import { MAX_MATCH_KM } from '../vacancy/travel-distance';
import { deskFit } from './desk-fit';

/** Owner, 1 Jan 2027: "the business and job seeker will match only around 20 km, not more than that". */
describe('nobody further than 20 km matches', () => {
  const resolver = makeTradeResolver(TRADE_CATALOGUE);
  const policy = { salaryDaysPerMonth: 26, adultMinimumAge: 18 };
  const now = new Date('2027-01-01T06:00:00Z');
  const KM = 1 / 111.195; // one km of latitude
  const shop = { latitude: 12.97, longitude: 77.59 };
  const vacancy = {
    id: 'v', businessId: 'b', tradeSkill: 'Cook', city: 'Bengaluru', ...shop, locality: null, salaryMinPaise: 2_000_000, salaryMaxPaise: 2_500_000, salaryPeriod: 'monthly',
    shift: 'day', shiftStartTime: null, shiftEndTime: null, ageMin: null, ageMax: null, genderRequirement: null, languagesRequired: [], licencesRequired: [], extras: ['accommodation'],
    business: { pincode: null, locality: null },
  } as unknown as PreviewVacancy;
  const seeker = (over: object) => ({
    id: 's', status: 'active', city: 'Bengaluru', trades: [{ trade: 'Cook', yearsExperience: 2 }], latitude: null, longitude: null, travelDistanceKm: 50, anywhereInCity: true, preferredAreas: [],
    willingToRelocate: true, needsAccommodation: true, minSalary: 1_500_000, maxSalary: 2_000_000, salaryPeriod: 'monthly', guaranteeFloorPaise: null, dateOfBirth: new Date('1995-01-01'), gender: null,
    shiftPreference: 'day', languages: [], certificates: [], drivingLicenceType: null, liveOffers: 0, rejectedByBusinessIds: [], pincode: null, locality: null, ...over,
  }) as unknown as PreviewSeeker;
  const home = (km: number) => ({ latitude: shop.latitude + km * KM, longitude: shop.longitude });
  const both = (s: PreviewSeeker) => [deskFit(s, vacancy, policy, now, resolver), assessFit(s, vacancy, policy, now, resolver)] as const;

  it('19 km matches; 21 km does not, also with a 50 km limit, anywhere in the city and a job with stay', () => {
    expect(MAX_MATCH_KM).toBe(20);
    expect(both(seeker(home(19)))[0]).toMatchObject({ distanceKm: 19, label: 'full' });
    const [desk, tab] = both(seeker(home(21)));
    expect(desk).toBeNull();
    expect(tab).toEqual({ reason: 'distance' });
  });

  it('a work place within 20 km counts, measured from there; a place not known is not cut', () => {
    const [desk] = both(seeker({ ...home(60), anywhereInCity: false, preferredAreas: [{ name: 'Koramangala', ...home(4), km: 2 }] }));
    expect(desk).toMatchObject({ distanceKm: 4, fromArea: 'Koramangala' });
    expect(both(seeker({}))[0]).toMatchObject({ distanceKm: null });
  });
});
