import { bookable, PreviewSeeker, PreviewVacancy, previewFit, seekerReadiness, vacancyReadiness } from './match-preview.rules';

/** Matches tab (owner, 19 Dec 2026): preview fit and readiness labels. */
describe('match preview rules', () => {
  const NOW = new Date('2026-12-19T08:00:00Z');
  const policy = { salaryDaysPerMonth: 26, adultMinimumAge: 18 };
  const seeker = (over: Partial<PreviewSeeker> = {}): PreviewSeeker => ({
    id: 's', status: 'active', minSalary: 15_000_00, salaryPeriod: 'monthly', guaranteeFloorPaise: null,
    latitude: 12.9, longitude: 77.58, travelDistanceKm: 10, pincode: '560078', locality: 'JP Nagar',
    dateOfBirth: new Date('1995-01-01'), gender: 'male', shiftPreference: 'any', drivingLicenceType: null, certificates: [],
    trades: [{ trade: 'Cook' }], languages: [{ language: 'Kannada', speaks: true }], liveOffers: 0, rejectedByBusinessIds: [], ...over,
  });
  const vacancy = (over: Partial<PreviewVacancy> = {}): PreviewVacancy => ({
    id: 'v', status: 'open', businessId: 'b', tradeSkill: ' cook ', salaryMinPaise: 14_000_00, salaryMaxPaise: 18_000_00, salaryPeriod: 'monthly',
    latitude: 12.91, longitude: 77.59, locality: null, ageMin: null, ageMax: null, genderRequirement: null, languagesRequired: [], licencesRequired: [],
    shift: 'day', business: { verificationStatus: 'verified', firstHireRequired: true, firstHirePaidAt: NOW, firstHirePlan: 'starter', pincode: '560078', locality: 'JP Nagar' }, ...over,
  });

  it('fits on trade, salary, distance and shift, and says why', () => {
    const fit = previewFit(seeker(), vacancy(), policy, NOW)!;
    expect(fit.why[0]).toBe('Same trade');
    expect(fit.why).toContain('Salary fits');
    expect(fit.why).toContain('Day shift');
    expect(fit.distanceKm).toBeLessThan(3);
    expect(fit.missing).toEqual([]);
  });

  it('does not fit another trade, a salary far below his ask, too far, the wrong shift, or a business that said no', () => {
    expect(previewFit(seeker(), vacancy({ tradeSkill: 'Driver' }), policy, NOW)).toBeNull();
    expect(previewFit(seeker(), vacancy({ salaryMaxPaise: 12_000_00, salaryMinPaise: 12_000_00 }), policy, NOW)).toBeNull();
    expect(previewFit(seeker({ travelDistanceKm: 1 }), vacancy({ latitude: 13.1 }), policy, NOW)).toBeNull();
    expect(previewFit(seeker({ shiftPreference: 'night' }), vacancy(), policy, NOW)).toBeNull();
    expect(previewFit(seeker({ rejectedByBusinessIds: ['b'] }), vacancy(), policy, NOW)).toBeNull();
    expect(previewFit(seeker({ dateOfBirth: new Date('2010-01-01') }), vacancy(), policy, NOW)).toBeNull();
  });

  it('a salary within 10% is a near miss; missing details are listed instead of hiding him', () => {
    expect(previewFit(seeker(), vacancy({ salaryMaxPaise: 14_000_00 }), policy, NOW)!.salaryNearMiss).toBe(true);
    const fit = previewFit(seeker({ latitude: null, longitude: null, pincode: null, locality: null, shiftPreference: null, dateOfBirth: null }), vacancy({ latitude: null }), policy, NOW)!;
    expect(fit.missing).toEqual(['location', 'shift', 'date of birth']);
    expect(previewFit(seeker({ latitude: null }), vacancy({ latitude: null }), policy, NOW)!.why).toContain('Same PIN code');
  });

  it('readiness labels: every saved job seeker has one; only ready + ready is bookable', () => {
    expect(seekerReadiness({ status: 'lead', liveOffers: 0 })).toBe('consent_left');
    expect(seekerReadiness({ status: 'consented', liveOffers: 0 })).toBe('pay_and_id_left');
    expect(seekerReadiness({ status: 'pending_activation', liveOffers: 0 })).toBe('pay_and_id_left');
    expect(seekerReadiness({ status: 'paid_waiting_id', liveOffers: 0 })).toBe('id_left');
    expect(seekerReadiness({ status: 'active', liveOffers: 1 })).toBe('has_offer');
    expect(seekerReadiness({ status: 'refunded', liveOffers: 0 })).toBe('past');
    expect(vacancyReadiness(vacancy(), NOW)).toBe('ready');
    expect(vacancyReadiness(vacancy({ status: 'awaiting_confirmation' }), NOW)).toBe('owner_not_confirmed');
    expect(vacancyReadiness(vacancy({ business: { ...vacancy().business, firstHirePaidAt: null } }), NOW)).toBe('business_499_left');
    expect(vacancyReadiness(vacancy({ business: { ...vacancy().business, verificationStatus: 'pending_visit' } }), NOW)).toBe('business_check_left');
    expect(bookable('ready', 'ready')).toBe(true);
    expect(bookable('pay_and_id_left', 'ready')).toBe(false);
    expect(bookable('ready', 'business_499_left')).toBe(false);
  });
});
