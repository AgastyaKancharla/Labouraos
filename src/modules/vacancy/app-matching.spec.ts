import { MatchingService, squareAround } from './matching.service';

/**
 * The matcher's read-only views for the Laboura app (switch app_jobs_and_people): "Jobs for me", "People for my vacancy"
 * and "is this pair still suitable". Same rules as staff matching, with nothing private in the answers.
 */
describe('MatchingService: the Laboura app lists', () => {
  const now = new Date('2027-01-05T06:00:00.000Z');
  const DAY = 24 * 60 * 60 * 1000;

  const seeker = (id: string, extra: Record<string, unknown> = {}) => ({
    id, code: `JS-${id}`, status: 'active', name: 'Ravi Kumar', phone: '+910000001234', minSalary: 1_500_000, maxSalary: 2_000_000, salaryPeriod: 'monthly',
    guaranteeFloorPaise: null, paymentReceivedAt: new Date(now.getTime() - 5 * DAY), guaranteeStartsAt: new Date(now.getTime() - 5 * DAY),
    dateOfBirth: new Date('1995-01-01T00:00:00.000Z'), gender: 'male', latitude: 12.9716, longitude: 77.5946, travelDistanceKm: 10, availableFrom: null,
    shiftPreference: 'day', drivingLicenceType: null, certificates: [], preferredLocalities: [], keySkills: [], anonymisedAt: null, locality: 'Home Area',
    photoStoragePath: `job-seekers/${id}/photo.jpg`,
    trades: [{ trade: 'Electrician', yearsExperience: 4, isPrimary: true }],
    languages: [{ language: 'Kannada', speaks: true }, { language: 'Hindi', speaks: false }],
    hits: [], placements: [], interviews: [], replacementCandidateOffers: [], payments: [],
    ...extra,
  });
  const vacancy = (id: string, extra: Record<string, unknown> = {}) => ({
    id, code: `VC-${id}`, status: 'open', headcount: 1, city: 'Bengaluru', businessId: 'biz-1', tradeSkill: 'Electrician', roleTitle: 'Site electrician',
    salaryMinPaise: 1_600_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly', latitude: 12.98, longitude: 77.6, locality: 'Jayanagar',
    experienceRequiredYears: 2, languagesRequired: ['Kannada'], licencesRequired: [], startDate: null, ageMin: null, ageMax: null, genderRequirement: null,
    shift: 'day', shiftStartTime: null, shiftEndTime: null, workingHours: '9 AM to 6 PM', weeklyOff: 'Sunday', extras: ['food'],
    business: { name: 'Green Leaf Traders', businessType: 'Shop', locality: 'Jayanagar', address: '1 Test Street', phone: '+910000009999', verificationStatus: 'verified', firstHirePlan: 'starter' },
    ...extra,
  });

  function setup(opts: { seekers?: Array<Record<string, unknown>>; vacancies?: Array<Record<string, unknown>>; consents?: string[]; banReview?: boolean; under18?: boolean; deleting?: boolean; placements?: unknown[] } = {}) {
    const seekers = opts.seekers ?? [seeker('js-1')];
    const vacancies = opts.vacancies ?? [vacancy('v-1')];
    const purposes = opts.consents ?? ['job_matching', 'profile_sharing'];
    const prisma = {
      jobSeeker: { findMany: jest.fn(async (q: { where: { id?: string; status?: string } }) => seekers.filter((s) => (!q.where.id || s.id === q.where.id) && (!q.where.status || s.status === q.where.status))) },
      consent: { findMany: jest.fn(async () => seekers.flatMap((s) => purposes.map((purpose) => ({ subjectId: s.id, purpose, granted: true, grantedAt: now, withdrawnAt: null })))) },
      trade: { findMany: jest.fn().mockResolvedValue([{ name: 'Electrician', nameKey: 'electrician', alsoCalled: [], category: 'Repairs' }]), findFirst: jest.fn().mockResolvedValue({ id: 'trade-1' }) },
      area: { findMany: jest.fn().mockResolvedValue([]) },
      placement: { findMany: jest.fn().mockResolvedValue(opts.placements ?? []) },
      jobSeekerTrade: { groupBy: jest.fn(async () => [{ trade: 'Electrician' }, { trade: 'Cook' }]) },
      vacancy: {
        groupBy: jest.fn(async () => [...new Set(vacancies.map((v) => v.tradeSkill))].map((tradeSkill) => ({ tradeSkill }))),
        findMany: jest.fn(async (q: { where: { status: string | { in: string[] }; id?: string } }) => vacancies.filter((v) =>
          (typeof q.where.status === 'string' ? v.status === q.where.status : q.where.status.in.includes(String(v.status))) && (!q.where.id || v.id === q.where.id))),
        findFirst: jest.fn(async (q: { where: { id: string } }) => vacancies.find((v) => v.id === q.where.id) ?? null),
      },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(opts.banReview ? { id: 'flag-1', raisedAt: now } : null) },
      identityVerification: { findFirst: jest.fn().mockResolvedValue(opts.under18 ? { id: 'iv-1' } : null) },
      customerProfile: { findFirst: jest.fn().mockResolvedValue(opts.deleting ? { id: 'prof-1' } : null) },
    };
    const pricing = {
      current: jest.fn().mockResolvedValue({
        matchPageSize: 2, salaryDaysPerMonth: 26, jobSeekerGuaranteeDays: 30, refundPriorityWindowDays: 15, maxHits: 3, adultMinimumAge: 18,
        matchingWeights: { clock: 30, distance: 20, experience: 15, salary: 15, reliability: 10, completeness: 5, pastResults: 5 },
      }),
    };
    const photos = { signedUrl: jest.fn().mockResolvedValue('https://photos.test/signed') };
    const service = new MatchingService(prisma as never, pricing as never, { now: () => now } as never, photos as never);
    return { service, prisma, photos };
  }

  describe('nobody can work out an exact place or a number from the lists (26 Dec 2026)', () => {
    it('moving a pin around cannot narrow a home or a shop below about a kilometre', async () => {
      // Two homes 700 m apart in the same square kilometre read the same from every shop pin.
      const distances = async (home: { latitude: number; longitude: number }) => {
        const out: number[] = [];
        for (let i = 0; i < 12; i += 1) {
          const { service } = setup({ seekers: [seeker('js-1', home)], vacancies: [vacancy('v-1', { latitude: 12.93 + i * 0.007, longitude: 77.55 + i * 0.006 })] });
          const people = await service.appPeopleForVacancy('v-1', { page: 1 });
          const jobs = await service.appJobsForSeeker('js-1', { page: 1 });
          out.push(people.people[0]?.distanceKm ?? -1, jobs.jobs[0]?.distanceKm ?? -1);
        }
        return out;
      };
      expect(await distances({ latitude: 12.9662, longitude: 77.5962 })).toEqual(await distances({ latitude: 12.9738, longitude: 77.6038 }));
    });

    it('both lists and the pair check agree at the edge of his travel distance', async () => {
      for (let i = 0; i < 25; i += 1) {
        const { service } = setup({ seekers: [seeker('js-1', { travelDistanceKm: 5 })], vacancies: [vacancy('v-1', { latitude: 13.0 + i * 0.001, longitude: 77.6 })] });
        const listed = (await service.appJobsForSeeker('js-1', { page: 1 })).total === 1;
        expect((await service.appPeopleForVacancy('v-1', { page: 1 })).total === 1).toBe(listed);
        expect(await service.appPairCheck('v-1', 'js-1')).toBe(listed ? 'suitable' : 'not_suitable');
      }
    });

    it('a mobile number with dots, or typed as the area, is not shown; ordinary hours are', async () => {
      const { service } = setup({ vacancies: [vacancy('v-1', { locality: 'Call 98.45.01.23.45', weeklyOff: '(98450) 12345', workingHours: '9.30-6.30, 10.30-7.30' })] });
      expect((await service.appJobsForSeeker('js-1', { page: 1 })).jobs[0]).toMatchObject({ area: 'Jayanagar', weeklyOff: null, workingHours: '9.30-6.30, 10.30-7.30' });
    });

    it("a store reviewer's shop is shown nobody by the staff matcher's pool", async () => {
      const row = vacancy('v-1');
      const { service } = setup({ vacancies: [{ ...row, business: { ...row.business, storeReview: true } }] });
      expect(await service.appPeopleForVacancy('v-1', { page: 1 })).toMatchObject({ total: 0, people: [] });
    });
  });

  describe('a start date hides nothing in the app (owner, 28 Dec 2026)', () => {
    // The live case: "start in 1 month", one job fitting on work, distance (7.2 km of 8), pay and shift. The 15 days of grace hid it.
    const later = new Date('2027-02-05T00:00:00.000Z');
    const month = (extra: Record<string, unknown> = {}) => seeker('js-1', { availableFrom: later, travelDistanceKm: 8, ...extra });
    const job = (extra: Record<string, unknown> = {}) => vacancy('v-1', { startDate: new Date('2027-01-05T00:00:00.000Z'), latitude: 13.0365, longitude: 77.5946, ...extra });
    const free = { page: 1, freeMatching: true };

    it('jobs, people and the pair check all show the pair, and the business is told the day', async () => {
      const { service } = setup({ seekers: [month()], vacancies: [job()] });
      expect(await service.appJobsForSeeker('js-1', free)).toMatchObject({ total: 1, jobs: [{ vacancyId: 'v-1', distanceKm: 8 }] });
      expect(await service.appPeopleForVacancy('v-1', free)).toMatchObject({ total: 1, people: [{ jobSeekerId: 'js-1', availableFrom: '2027-02-05' }] });
      expect(await service.appPairCheck('v-1', 'js-1', { freeMatching: true })).toBe('suitable');
    });

    it('no date given is told as null', async () => {
      const { service } = setup({ seekers: [month({ availableFrom: null })], vacancies: [job()] });
      expect((await service.appPeopleForVacancy('v-1', free)).people[0]).toMatchObject({ availableFrom: null });
    });

    it.each([
      ['pay', { minSalary: 3_000_000 }],
      ['distance', { travelDistanceKm: 2 }],
      ['shift', { shiftPreference: 'night' }],
    ])('the "almost" line for %s ignores the start date too', async (reason, extra) => {
      const { service } = setup({ seekers: [month(extra)], vacancies: [job()] });
      expect(await service.appJobsForSeeker('js-1', free)).toMatchObject({ total: 0, almost: [{ reason, jobs: 1 }] });
    });

    it('without free matching the old rule stays', async () => {
      const { service } = setup({ seekers: [month()], vacancies: [job()] });
      expect((await service.appJobsForSeeker('js-1', { page: 1 })).total).toBe(0);
    });
  });

  describe('jobs for one job seeker', () => {
    it('lists a suitable job with only the allowed fields: no business name, address, code, pin or slot', async () => {
      const { service } = setup();
      const page = await service.appJobsForSeeker('js-1', { page: 1 });
      expect(page).toMatchObject({ page: 1, pageSize: 2, total: 1, waiting: null, canSayInterested: true });
      expect(Object.keys(page.jobs[0]!).sort()).toEqual([
        'area', 'businessKind', 'distanceKm', 'extras', 'roleTitle', 'salaryMaxPaise', 'salaryMinPaise', 'shift', 'trade', 'vacancyId', 'weeklyOff', 'workingHours',
      ]);
      expect(page.jobs[0]).toMatchObject({ vacancyId: 'v-1', trade: 'Electrician', businessKind: 'Shop', area: 'Jayanagar', salaryMinPaise: 1_600_000, salaryMaxPaise: 1_900_000, distanceKm: 2 });
      expect(JSON.stringify(page)).not.toMatch(/Green Leaf|Test Street|00009999|VC-|biz-1/);
    });

    it('an empty list says which one answer keeps jobs in his work away, with no job in it', async () => {
      const dear = setup({ seekers: [seeker('js-1', { minSalary: 3_000_000, guaranteeFloorPaise: null })] });
      expect(await dear.service.appJobsForSeeker('js-1', { page: 1 })).toMatchObject({ total: 0, jobs: [], almost: [{ reason: 'pay', jobs: 1, payUpToPaise: 1_900_000, nearestKm: null }] });
      const near = setup({ seekers: [seeker('js-1', { travelDistanceKm: 1 })] });
      expect((await near.service.appJobsForSeeker('js-1', { page: 1 })).almost).toEqual([{ reason: 'distance', jobs: 1, payUpToPaise: null, nearestKm: 2 }]);
      const fits = setup();
      expect((await fits.service.appJobsForSeeker('js-1', { page: 1 })).almost).toEqual([]);
    });

    it('drops free text that names the business or carries a phone number', async () => {
      const { service } = setup({ vacancies: [vacancy('v-1', { roleTitle: 'Electrician at Green Leaf Traders', workingHours: 'Call 00000 09999', weeklyOff: 'Sunday' })] });
      const page = await service.appJobsForSeeker('js-1', { page: 1 });
      expect(page.jobs[0]).toMatchObject({ roleTitle: null, workingHours: null, weeklyOff: 'Sunday' });
    });

    it('gives a daily wage per month', async () => {
      const { service } = setup({ vacancies: [vacancy('v-1', { salaryPeriod: 'daily', salaryMinPaise: 60_000, salaryMaxPaise: 80_000 })] });
      expect((await service.appJobsForSeeker('js-1', { page: 1 })).jobs[0]).toMatchObject({ salaryMinPaise: 60_000 * 26, salaryMaxPaise: 80_000 * 26 });
    });

    it.each(['consented', 'pending_activation', 'paid_waiting_id'])('%s with consent given: the same jobs as a preview, not yet Interested', async (status) => {
      const { service } = setup({ seekers: [seeker('js-1', { status, paymentReceivedAt: null, guaranteeStartsAt: null })] });
      const page = await service.appJobsForSeeker('js-1', { page: 1 });
      expect(page).toMatchObject({ total: 1, waiting: null, canSayInterested: false });
      expect(await service.appPairCheck('v-1', 'js-1')).toBe('sign_up_not_finished');
    });

    it.each([
      ['placed', 'placed'], ['paused', 'paused'], ['deactivated', 'paused'], ['closed', 'paused'], ['refunded', 'paused'], ['banned', 'paused'], ['lead', 'consent'],
    ])('status %s: no jobs, waiting %s', async (status, waiting) => {
      const { service } = setup({ seekers: [seeker('js-1', { status })] });
      expect(await service.appJobsForSeeker('js-1', { page: 1 })).toMatchObject({ total: 0, waiting, canSayInterested: false, jobs: [] });
      expect(await service.appPairCheck('v-1', 'js-1')).not.toBe('suitable');
    });

    it('under a ban review, under 18, anonymised or being deleted: paused, never a preview and never a pair', async () => {
      const cases = [
        setup({ banReview: true }),
        setup({ under18: true }),
        setup({ deleting: true }),
        setup({ seekers: [seeker('js-1', { anonymisedAt: now })] }),
        setup({ seekers: [seeker('js-1', { status: 'consented', dateOfBirth: new Date('2012-01-01T00:00:00.000Z') })] }),
      ];
      for (const { service } of cases) {
        expect(await service.appJobsForSeeker('js-1', { page: 1 })).toMatchObject({ total: 0, waiting: 'paused', jobs: [] });
        expect(await service.appPairCheck('v-1', 'js-1')).toBe('not_suitable');
      }
    });

    it('consent missing, an open offer, or missing details say why', async () => {
      expect((await setup({ consents: ['job_matching'] }).service.appJobsForSeeker('js-1', { page: 1 })).waiting).toBe('consent');
      expect((await setup({ seekers: [seeker('js-1', { interviews: [{ status: 'offered', businessId: 'biz-9', result: null, offerSentAt: now }] })] }).service.appJobsForSeeker('js-1', { page: 1 })).waiting).toBe('offer_open');
      for (const missing of [{ latitude: null, longitude: null }, { travelDistanceKm: null }, { trades: [{ trade: 'Unlisted work', yearsExperience: 1, isPrimary: true }] }]) {
        expect((await setup({ seekers: [seeker('js-1', missing)] }).service.appJobsForSeeker('js-1', { page: 1 })).waiting).toBe('details');
      }
    });

    it('leaves out full, closed, unverified and salary near-miss vacancies, and the ones staff closed for him', async () => {
      const business = vacancy('x').business as Record<string, unknown>;
      const { service } = setup({
        vacancies: [
          vacancy('ok'), vacancy('hidden'), vacancy('done', { status: 'cancelled' }),
          vacancy('unverified', { business: { ...business, verificationStatus: 'pending_visit' } }),
          vacancy('near-miss', { salaryMinPaise: 1_300_000, salaryMaxPaise: 1_400_000 }),
          vacancy('full'),
        ],
        placements: [{ vacancyId: 'full', status: 'confirmed', paymentDueAt: null }],
      });
      const page = await service.appJobsForSeeker('js-1', { page: 1, hiddenVacancyIds: ['hidden'] });
      expect(page.jobs.map((j) => j.vacancyId)).toEqual(['ok']);
      expect(page.total).toBe(1);
      expect(await service.appPairCheck('ok', 'js-1')).toBe('suitable');
      for (const id of ['done', 'unverified', 'near-miss', 'full']) expect(await service.appPairCheck(id, 'js-1')).toBe('not_suitable');
    });

    it('pages like the staff list', async () => {
      const { service } = setup({ vacancies: ['a', 'b', 'c'].map((id) => vacancy(id)) });
      expect((await service.appJobsForSeeker('js-1', { page: 1 })).jobs.map((j) => j.vacancyId)).toEqual(['a', 'b']);
      expect((await service.appJobsForSeeker('js-1', { page: 2 })).jobs.map((j) => j.vacancyId)).toEqual(['c']);
      await expect(service.appJobsForSeeker('js-1', { page: 0 })).rejects.toThrow('page must be a positive integer');
    });
  });

  describe('people for one vacancy', () => {
    it('shows exactly the people and order of match(), with only the allowed fields and no photo link signed', async () => {
      const seekers = [
        seeker('js-1'),
        seeker('js-2', { name: 'Suma Devi', latitude: 12.98, longitude: 77.6 }),
        seeker('js-near-miss', { minSalary: 2_000_000 }),
        seeker('js-consented', { status: 'consented' }),
      ];
      const { service, photos } = setup({ seekers });
      const staff = await service.match('v-1', { page: 1 });
      photos.signedUrl.mockClear();
      const page = await service.appPeopleForVacancy('v-1', { page: 1 });
      expect(page.people.map((p) => p.jobSeekerId)).toEqual(staff.matches.map((m) => m.jobSeekerId));
      expect(page.total).toBe(staff.total);
      expect(page.waiting).toBeNull();
      expect(Object.keys(page.people[0]!).sort()).toEqual(['age', 'availableFrom', 'distanceKm', 'firstName', 'jobSeekerId', 'languages', 'shift', 'trade', 'yearsExperience']);
      expect(page.people.find((p) => p.jobSeekerId === 'js-1')).toMatchObject({ firstName: 'Ravi', age: 32, trade: 'Electrician', yearsExperience: 4, languages: ['Kannada'], shift: 'day' });
      expect(JSON.stringify(page)).not.toMatch(/Kumar|Devi|00001234|Home Area|photo|score|priority|JS-/);
      expect(photos.signedUrl).not.toHaveBeenCalled();
    });

    it('leaves out the people staff closed for this vacancy, before counting and paging', async () => {
      const { service } = setup({ seekers: [seeker('js-1'), seeker('js-2')] });
      const page = await service.appPeopleForVacancy('v-1', { page: 1, hiddenJobSeekerIds: ['js-1'] });
      expect(page.total).toBe(1);
      expect(page.people.map((p) => p.jobSeekerId)).toEqual(['js-2']);
    });

    it.each([
      [{ status: 'draft' }, 'not_confirmed'],
      [{ status: 'awaiting_confirmation' }, 'not_confirmed'],
      [{ status: 'pending_tl_check' }, 'not_approved'],
      [{ status: 'filled' }, 'closed'],
      [{ status: 'cancelled' }, 'closed'],
      [{ business: { verificationStatus: 'pending_visit', firstHirePlan: 'starter' } }, 'not_approved'],
      [{ business: { verificationStatus: 'verified', firstHireRequired: true, firstHirePaidAt: null, firstHirePlan: 'starter' } }, 'fee_due'],
      [{ business: { verificationStatus: 'verified', pausedAt: new Date('2027-01-01T00:00:00.000Z'), firstHirePlan: 'starter' } }, 'paused'],
      [{ business: { verificationStatus: 'verified', suspendedAt: new Date('2027-01-01T00:00:00.000Z'), suspendedUntil: null, firstHirePlan: 'starter' } }, 'paused'],
    ])('%j shows nobody: %s', async (extra, waiting) => {
      const { service, prisma } = setup({ vacancies: [vacancy('v-1', extra as Record<string, unknown>)] });
      expect(await service.appPeopleForVacancy('v-1', { page: 1 })).toEqual({ page: 1, pageSize: 2, total: 0, waiting, people: [] });
      expect(prisma.jobSeeker.findMany).not.toHaveBeenCalled();
    });

    it('a full vacancy shows nobody', async () => {
      const { service } = setup({ placements: [{ vacancyId: 'v-1', status: 'confirmed', paymentDueAt: null }] });
      expect((await service.appPeopleForVacancy('v-1', { page: 1 })).waiting).toBe('full');
    });
  });
});

describe('squareAround: the database filter never leaves out a place the distance rule would take', () => {
  it('holds every point on the circle, in the south and the north of India', () => {
    for (const at of [{ latitude: 8.1, longitude: 77.5 }, { latitude: 12.97, longitude: 77.59 }, { latitude: 34.1, longitude: 74.8 }]) {
      for (const km of [1, 5, 20, 40, 100]) {
        const box = squareAround(at, km);
        for (let angle = 0; angle < 360; angle += 15) {
          const lat = at.latitude + ((km / 6371) * (180 / Math.PI)) * Math.sin((angle * Math.PI) / 180);
          const lon = at.longitude + ((km / 6371) * (180 / Math.PI) * Math.cos((angle * Math.PI) / 180)) / Math.cos((at.latitude * Math.PI) / 180);
          expect(lat >= box.latitude.gte && lat <= box.latitude.lte && lon >= box.longitude.gte && lon <= box.longitude.lte).toBe(true);
        }
      }
    }
  });
});
