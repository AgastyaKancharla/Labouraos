import { bookable, PreviewSeeker, PreviewVacancy, previewFit, seekerReadiness, vacancyNotFieldChecked, vacancyReadiness } from './match-preview.rules';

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

  it('owner, 21 Dec 2026: a vacancy near a preferred work area fits and says which place; far from every place does not', () => {
    const banashankari = { name: 'Banashankari', latitude: 12.9255, longitude: 77.5468 };
    // Home is ~7 km from the vacancy; his travel distance is 3 km.
    const far = { latitude: 12.97, longitude: 77.62, travelDistanceKm: 3 };
    const near = { latitude: 12.93, longitude: 77.55 };
    expect(previewFit(seeker(far), vacancy(near), policy, NOW)).toBeNull();
    const fit = previewFit(seeker({ ...far, preferredAreas: [banashankari] }), vacancy(near), policy, NOW)!;
    expect(fit.distanceFromArea).toBe('Banashankari');
    expect(fit.why.find((w) => w.includes('km'))).toMatch(/km from Banashankari \(preferred\)$/);
    expect(fit.distanceKm).toBeLessThan(1);
    expect(previewFit(seeker({ ...far, preferredAreas: [banashankari] }), vacancy({ latitude: 13.3, longitude: 77.2 }), policy, NOW)).toBeNull();
    // An area with no centre never counts; no preferred areas is the old result (home, no area named).
    expect(previewFit(seeker({ ...far, preferredAreas: [{ name: 'Unplaced', latitude: null, longitude: null }] }), vacancy(near), policy, NOW)).toBeNull();
    expect(previewFit(seeker(), vacancy(), policy, NOW)!.distanceFromArea).toBeNull();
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
    // Owner, 21 Dec 2026 (decision 8): paid but not field-checked is Ready, with a warning; unpaid or rejected is not.
    const unchecked = { ...vacancy().business, verificationStatus: 'pending_visit' };
    expect(vacancyReadiness(vacancy({ business: unchecked }), NOW)).toBe('ready');
    expect(vacancyNotFieldChecked(vacancy({ business: unchecked }), NOW)).toBe(true);
    expect(vacancyNotFieldChecked(vacancy(), NOW)).toBe(false);
    expect(vacancyReadiness(vacancy({ business: { ...unchecked, firstHireRequired: false, firstHirePaidAt: null } }), NOW)).toBe('business_check_left');
    expect(vacancyReadiness(vacancy({ business: { ...unchecked, verificationStatus: 'rejected' } }), NOW)).toBe('business_check_left');
    expect(bookable('ready', 'ready')).toBe(true);
    expect(bookable('pay_and_id_left', 'ready')).toBe(false);
    expect(bookable('ready', 'business_499_left')).toBe(false);
  });
});
