import { validateJobSeekerRegistration } from './job-seeker.validator';
import { jobNeedsWith, normaliseJobNeeds, wantedExtrasOf } from './job-needs';
import type { CreateJobSeekerDto } from './dto/create-job-seeker.dto';

/** Owner, 28 Dec 2026, "nothing should block onboarding": a staff registration needs only a few things. */
describe('staff registration: optional fields', () => {
  const now = new Date('2026-12-28T03:00:00Z');
  const bare = {
    name: 'Kavya', phone: '9845012345', otpRequestId: 'x', dateOfBirth: '1998-03-14', locality: 'JP Nagar',
    trades: [{ trade: 'Painter', yearsExperience: 0 }], minSalary: 1500000, salaryPeriod: 'monthly',
  } as unknown as CreateJobSeekerDto;

  it('saves with the five fields and the lowest pay', () => {
    const form = validateJobSeekerRegistration(bare, 18, now, { staffForm: true });
    expect(form.availableFrom).toBeNull();
    expect(form.spokenLanguages).toEqual([]);
  });

  it('still stops under 18 and a wrong value that was sent', () => {
    expect(() => validateJobSeekerRegistration({ ...bare, dateOfBirth: '2012-01-01' }, 18, now, { staffForm: true })).toThrow(/at least 18/);
    expect(() => validateJobSeekerRegistration({ ...bare, shiftPreference: 'sometimes' as never }, 18, now, { staffForm: true })).toThrow(/shiftPreference/);
  });

  it('the app sign-up asks what it asked before', () => {
    expect(() => validateJobSeekerRegistration(bare, 18, now)).toThrow(/gender is required/);
    expect(() => validateJobSeekerRegistration({ ...bare, gender: 'female', pincode: '560078', heardFrom: 'walk_in', shiftPreference: 'day', jobType: 'full_time', travelDistanceKm: 5, availableFrom: '2026-12-28', maxSalary: 1500000 }, 18, now)).toThrow(/spoken language/);
  });

  it('job needs are a fixed list', () => {
    expect(normaliseJobNeeds(['pf_esi', 'food', 'food'])).toEqual(['food', 'pf_esi']);
    expect(() => normaliseJobNeeds(['caste'])).toThrow(/jobNeeds/);
    // The app does not show a weekly day off: it neither gets it nor wipes it.
    expect(wantedExtrasOf(['food', 'weekly_off'])).toEqual(['food']);
    expect(jobNeedsWith(['health_insurance'], ['food', 'weekly_off'])).toEqual(['health_insurance', 'weekly_off']);
  });
});
