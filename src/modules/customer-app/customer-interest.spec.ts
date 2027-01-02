import { APP_JOBS_AND_PEOPLE_SWITCH, RUNTIME_SWITCHES } from '../../common/runtime-switch/runtime-switch.keys';
import { CustomerApiError, CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerAuthController } from '../customer-account/customer-auth.controller';
import { ASK_SIGNED_UP } from '../vacancy/mutual-interest-task';
import { CustomerInterestService, interestFor, PEOPLE_VIEWS_PER_HOUR } from './customer-interest.service';

type Row = {
  id: string; vacancyId: string; jobSeekerId: string; businessId: string; ref: string; status: string; followUpTaskId: string | null;
  seekerSaidAt: Date | null; businessSaidAt: Date | null; seekerAccountId: string | null; businessAccountId: string | null;
};

/**
 * "Jobs for me", "People for my vacancy" and "Interested" in the Laboura app (switch app_jobs_and_people): own profile only,
 * nothing private in the answers, one follow-up task per pair, and nothing at all while the switch is off.
 */
describe('CustomerInterestService (jobs, people and Interested in the app)', () => {
  const NOW = new Date('2027-01-05T06:00:00.000Z');
  const VACANCY = {
    id: 'vac-1', code: 'VC-00018', city: 'Bengaluru', tradeSkill: 'Electrician', businessId: 'biz-1', branchId: null as string | null,
    business: { accountAgentId: 'fa-1', leadCreatedByStaffId: null, phoneVerified: true },
  };
  const PARTS = { work: true, distance: true, pay: true, shift: true, start: false };
  const JOB = {
    vacancyId: 'vac-1', trade: 'Electrician', roleTitle: null, businessKind: 'Shop', area: 'Jayanagar', salaryMinPaise: 1_600_000, salaryMaxPaise: 1_900_000,
    shift: 'day', workingHours: null, weeklyOff: 'Sunday', extras: ['food'], distanceKm: 3,
    // Added for the new app (docs §30.2): what a match is made of, and what a job card shows.
    parts: PARTS, experienceYears: null, openings: 1, startDate: null, postedAt: '2027-01-02T05:00:00.000Z',
  };
  const PERSON = { jobSeekerId: 'js-1', firstName: 'Ravi', age: 32, trade: 'Electrician', yearsExperience: 4, languages: ['Kannada'], distanceKm: 3, shift: 'day', availableFrom: '2027-02-05', fits: false, notes: [{ code: 'start', date: '2027-02-05' }], parts: PARTS };

  function setup(opts: { on?: boolean; pair?: string; views?: number; branchId?: string | null; accountStatus?: string; seeker?: Record<string, unknown>; vacancyBranch?: string | null } = {}) {
    const rows: Row[] = [];
    const tasks: Array<Record<string, unknown> & { id: string; code: string }> = [];
    const vacancy = { ...VACANCY, branchId: opts.vacancyBranch ?? null };
    // Transactions run one after the other, as the row lock makes them in the database.
    let queue: Promise<unknown> = Promise.resolve();
    type Pair = { id?: string; vacancyId_jobSeekerId?: { vacancyId: string; jobSeekerId: string } };
    const find = (where: Pair) => rows.find((r) => (where.id
      ? r.id === where.id
      : r.vacancyId === where.vacancyId_jobSeekerId!.vacancyId && r.jobSeekerId === where.vacancyId_jobSeekerId!.jobSeekerId)) ?? null;
    const copy = (r: Row | null) => (r ? { ...r } : null);
    const prisma = {
      customerAccount: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status: opts.accountStatus ?? 'active' }) },
      customerOtpAttempt: { count: jest.fn().mockResolvedValue(opts.views ?? 0), create: jest.fn().mockResolvedValue({ id: 'view-1' }), deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      vacancy: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === vacancy.id ? vacancy : null)),
        findFirst: jest.fn(async ({ where }: { where: { AND: [{ OR: Array<{ id?: string; code?: string }> }, { businessId: string; branchId?: string }] } }) => {
          const [{ OR }, own] = where.AND;
          const named = OR.some((o) => o.id === vacancy.id || o.code === vacancy.code);
          return named && own.businessId === vacancy.businessId && (!own.branchId || own.branchId === vacancy.branchId) ? vacancy : null;
        }),
      },
      jobSeeker: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ code: 'JS-00007', assignedStaffId: null, registeredByStaffId: 'ca-1', phoneVerified: true, ...opts.seeker }),
        findUnique: jest.fn().mockResolvedValue({ code: 'JS-00007' }),
      },
      matchInterest: {
        findMany: jest.fn(async ({ where }: { where: { jobSeekerId?: string; vacancyId?: string; status?: string } }) =>
          rows.filter((r) => (!where.jobSeekerId || r.jobSeekerId === where.jobSeekerId) && (!where.vacancyId || r.vacancyId === where.vacancyId) && (!where.status || r.status === where.status)).map((r) => ({ ...r }))),
        findUnique: jest.fn(async ({ where }: { where: Pair }) => copy(find(where))),
        findUniqueOrThrow: jest.fn(async ({ where }: { where: Pair }) => copy(find(where))!),
        findFirst: jest.fn(async ({ where }: { where: { ref: string; vacancyId: string } }) => copy(rows.find((r) => r.ref === where.ref && r.vacancyId === where.vacancyId) ?? null)),
        create: jest.fn(async ({ data }: { data: Partial<Row> }) => {
          if (rows.some((r) => r.vacancyId === data.vacancyId && r.jobSeekerId === data.jobSeekerId)) throw Object.assign(new Error('unique'), { code: 'P2002' });
          const row = { id: `mi-${rows.length + 1}`, status: 'open', followUpTaskId: null, seekerSaidAt: null, businessSaidAt: null, seekerAccountId: null, businessAccountId: null, ...data } as Row;
          rows.push(row);
          return { ...row };
        }),
        update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => copy(Object.assign(find(where)!, data))),
      },
      followUpTask: {
        findFirst: jest.fn(async ({ where }: { where: { relatedId: string; subjectId: string } }) => tasks.find((t) => t.relatedId === where.relatedId && t.subjectId === where.subjectId) ?? null),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> & { code: string } }) => {
          const task = { id: `task-${tasks.length + 1}`, ...data };
          tasks.push(task);
          return task;
        }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
        const run = queue.then(() => fn(prisma));
        queue = run.catch(() => undefined);
        return run;
      }),
    };
    const scope = {
      profile: jest.fn(async (accountId: string, profileId: string, kind: string) => {
        const mine: Record<string, unknown> = {
          'acc-js/prof-js': { id: 'prof-js', kind: 'job_seeker', jobSeekerId: 'js-1', businessId: null, branchId: null },
          'acc-biz/prof-biz': { id: 'prof-biz', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'biz-1', branchId: opts.branchId ?? null },
          'acc-other/prof-other': { id: 'prof-other', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'biz-2', branchId: null },
        };
        const profile = mine[`${accountId}/${profileId}`] as { kind: string } | undefined;
        if (!profile || profile.kind !== kind) throw new CustomerApiError(404, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
        return profile;
      }),
    };
    const matching = {
      appJobsForSeeker: jest.fn().mockResolvedValue({ page: 1, pageSize: 10, total: 1, waiting: null, canSayInterested: true, jobs: [{ ...JOB, businessName: 'Green Leaf Traders', vacancyCode: 'VC-00018' }] }),
      appPeopleForVacancy: jest.fn().mockResolvedValue({ page: 1, pageSize: 10, total: 1, waiting: null, people: [{ ...PERSON, name: 'Ravi Kumar', score: 71 }] }),
      appPairCheck: jest.fn().mockResolvedValue(opts.pair ?? 'suitable'),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const notifications = { notifySafely: jest.fn().mockResolvedValue(null) };
    const switches = { isOn: jest.fn(async (key: string) => key === APP_JOBS_AND_PEOPLE_SWITCH && (opts.on ?? true)) };
    let code = 0;
    const ids = { generateCode: jest.fn(async () => `FT-${String((code += 1)).padStart(5, '0')}`) };
    const service = new CustomerInterestService(
      prisma as never, ids as never, audit as never, { now: () => NOW } as never, scope as never, matching as never, switches as never, notifications as never,
    );
    const seekerSays = () => service.sayJobInterest('acc-js', 'prof-js', 'vac-1');
    const refOf = async () => (await service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined)).people[0]!.ref;
    const businessSays = async () => service.sayPersonInterest('acc-biz', 'prof-biz', 'vac-1', await refOf());
    return { service, prisma, rows, tasks, scope, matching, audit, notifications, switches, seekerSays, businessSays, refOf };
  }

  const refused = (code: string, status?: number) => ({ response: expect.objectContaining({ code, ...(status ? { statusCode: status } : {}) }) });

  it('the switch is off by default and only the CEO changes it', () => {
    expect(RUNTIME_SWITCHES.find((s) => s.key === 'app_jobs_and_people')).toMatchObject({ default: 'off', allowed: ['on', 'off'], changeableBy: ['ceo'] });
  });

  it('GET /config says jobsAndPeople: false without the switch, or when it cannot be read; true when it is on', async () => {
    const config = (switches?: unknown) => new CustomerAuthController({} as never, {} as never, undefined, switches as never).config();
    expect((await config()).jobsAndPeople).toBe(false);
    expect((await config({ isOn: jest.fn().mockRejectedValue(new Error('database down')) })).jobsAndPeople).toBe(false);
    const isOn = jest.fn().mockResolvedValue(true);
    expect((await config({ isOn })).jobsAndPeople).toBe(true);
    expect(isOn).toHaveBeenCalledWith('app_jobs_and_people');
  });

  it('switch off: every route answers 404 FEATURE_OFF and nothing is read or written', async () => {
    const { service, prisma, scope, matching } = setup({ on: false });
    for (const call of [
      () => service.suitableJobs('acc-js', 'prof-js', undefined),
      () => service.sayJobInterest('acc-js', 'prof-js', 'vac-1'),
      () => service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1'),
      () => service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined),
      () => service.sayPersonInterest('acc-biz', 'prof-biz', 'vac-1', 'ref'),
      () => service.withdrawPersonInterest('acc-biz', 'prof-biz', 'vac-1', 'ref'),
    ]) {
      await expect(call()).rejects.toMatchObject(refused('FEATURE_OFF', 404));
    }
    expect(scope.profile).not.toHaveBeenCalled();
    expect(matching.appPeopleForVacancy).not.toHaveBeenCalled();
    expect(prisma.matchInterest.create).not.toHaveBeenCalled();
    expect(prisma.customerOtpAttempt.create).not.toHaveBeenCalled();
  });

  describe('the lists', () => {
    it('jobs: exactly the contract\'s keys, whatever the matcher hands over', async () => {
      const { service } = setup();
      const answer = await service.suitableJobs('acc-js', 'prof-js', undefined);
      expect(Object.keys(answer).sort()).toEqual(['almost', 'canSayInterested', 'jobs', 'otherOpenings', 'page', 'pageSize', 'total', 'waiting']);
      expect(Object.keys(answer.jobs[0]!).sort()).toEqual([
        'area', 'businessKind', 'distanceKm', 'experienceYears', 'extras', 'fits', 'id', 'interest', 'matchPercent', 'notes', 'openings', 'parts', 'postedAt', 'roleTitle', 'salaryMaxPaise', 'salaryMinPaise',
        'shift', 'startDate', 'trade', 'weeklyOff', 'workingHours',
      ]);
      expect(answer.jobs[0]).toMatchObject({ id: 'vac-1', interest: 'none', matchPercent: 80 });
      expect(JSON.stringify(answer)).not.toMatch(/Green Leaf|VC-|biz-1/);
    });

    it('people: exactly the contract\'s keys, and an opaque ref that stays the same', async () => {
      const { service, rows } = setup();
      const answer = await service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', '1');
      expect(Object.keys(answer).sort()).toEqual(['page', 'pageSize', 'people', 'total', 'waiting']);
      expect(Object.keys(answer.people[0]!).sort()).toEqual(['age', 'availableFrom', 'distanceKm', 'firstName', 'fits', 'interest', 'languages', 'matchPercent', 'notes', 'parts', 'ref', 'shift', 'trade', 'wants', 'yearsExperience']);
      expect(JSON.stringify({ ...answer.people[0], ref: '' })).not.toMatch(/Kumar|js-1|JS-|score/);
      expect(answer.people[0]!.ref).not.toContain('js-1');
      const again = await service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', '1');
      expect(again.people[0]!.ref).toBe(answer.people[0]!.ref);
      expect(answer.people[0]!.ref).toHaveLength(24);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ seekerSaidAt: null, businessSaidAt: null, status: 'open', businessId: 'biz-1' });
    });

    it('page must be a whole number from 1', async () => {
      const { service, matching } = setup();
      for (const page of ['0', '-1', 'x', '1.5', '99999', ['1', '2']]) {
        await expect(service.suitableJobs('acc-js', 'prof-js', page)).rejects.toMatchObject(refused('VALIDATION_FAILED', 400));
      }
      await service.suitableJobs('acc-js', 'prof-js', '3');
      expect(matching.appJobsForSeeker).toHaveBeenCalledWith('js-1', { page: 3, freeMatching: false, hiddenVacancyIds: [], firstVacancyIds: [] });
    });

    it('the list of people is limited per account and hour', async () => {
      const { service, prisma, matching } = setup({ views: PEOPLE_VIEWS_PER_HOUR + 1 });
      await expect(service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined)).rejects.toMatchObject(refused('LIMIT_REACHED', 429));
      expect(prisma.customerOtpAttempt.count.mock.calls[0][0]).toMatchObject({ where: { kind: 'suitable_people_view', accountId: 'acc-biz' } });
      expect(matching.appPeopleForVacancy).not.toHaveBeenCalled();
    });

    it('each side sees the other side\'s yes, and a pair staff closed is left out', async () => {
      const { service, rows, matching, seekerSays } = setup();
      await seekerSays();
      expect((await service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined)).people[0]!.interest).toBe('other_side');
      expect((await service.suitableJobs('acc-js', 'prof-js', undefined)).jobs[0]!.interest).toBe('you');
      rows[0]!.status = 'closed';
      await service.suitableJobs('acc-js', 'prof-js', undefined);
      expect(matching.appJobsForSeeker).toHaveBeenLastCalledWith('js-1', { page: 1, freeMatching: false, hiddenVacancyIds: ['vac-1'], firstVacancyIds: [] });
      await service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined);
      expect(matching.appPeopleForVacancy).toHaveBeenLastCalledWith('vac-1', { page: 1, freeMatching: false, hiddenJobSeekerIds: ['js-1'] });
      await expect(seekerSays()).rejects.toMatchObject(refused('NO_LONGER_SUITABLE', 409));
    });
  });

  describe('own profile only', () => {
    it('another account\'s profile is 404 on every route', async () => {
      const { service } = setup();
      await expect(service.suitableJobs('acc-other', 'prof-js', undefined)).rejects.toMatchObject(refused('PROFILE_NOT_FOUND', 404));
      await expect(service.sayJobInterest('acc-other', 'prof-js', 'vac-1')).rejects.toMatchObject(refused('PROFILE_NOT_FOUND', 404));
      await expect(service.suitablePeople('acc-js', 'prof-biz', 'vac-1', undefined)).rejects.toMatchObject(refused('PROFILE_NOT_FOUND', 404));
    });

    it('another business\'s vacancy, another branch\'s vacancy and an unknown job are 404 VACANCY_NOT_FOUND', async () => {
      const { service } = setup();
      await expect(service.suitablePeople('acc-other', 'prof-other', 'vac-1', undefined)).rejects.toMatchObject(refused('VACANCY_NOT_FOUND', 404));
      await expect(service.sayJobInterest('acc-js', 'prof-js', 'vac-9')).rejects.toMatchObject(refused('VACANCY_NOT_FOUND', 404));
      const branch = setup({ branchId: 'br-1', vacancyBranch: 'br-2' });
      await expect(branch.service.suitablePeople('acc-biz', 'prof-biz', 'vac-1', undefined)).rejects.toMatchObject(refused('VACANCY_NOT_FOUND', 404));
    });

    it('a made-up ref is refused and saves nothing', async () => {
      const { service, rows } = setup();
      await expect(service.sayPersonInterest('acc-biz', 'prof-biz', 'vac-1', 'made-up')).rejects.toMatchObject(refused('NO_LONGER_SUITABLE', 409));
      expect(rows).toHaveLength(0);
    });

    it('an account being deleted cannot say or take back Interested', async () => {
      const { service } = setup({ accountStatus: 'deletion_requested' });
      await expect(service.sayJobInterest('acc-js', 'prof-js', 'vac-1')).rejects.toMatchObject(refused('DELETION_PENDING', 409));
      await expect(service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).rejects.toMatchObject(refused('DELETION_PENDING', 409));
    });
  });

  describe('saying Interested', () => {
    it('one side: saved, audited with codes only, and the other side is told without a name', async () => {
      const { seekerSays, rows, tasks, audit, notifications } = setup();
      expect(await seekerSays()).toEqual({ interest: 'you' });
      expect(rows[0]).toMatchObject({ seekerSaidAt: NOW, seekerAccountId: 'acc-js', businessSaidAt: null, status: 'open' });
      expect(tasks).toHaveLength(0);
      expect(audit.log).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'customer:acc-js', action: 'customer.interest_said', entityCode: 'VC-00018', after: { side: 'job_seeker', jobSeekerCode: 'JS-00007' } }));
      expect(notifications.notifySafely).toHaveBeenCalledTimes(1);
      expect(notifications.notifySafely).toHaveBeenCalledWith({ businessId: 'biz-1', branchId: null }, 'interest_from_job_seeker', {}, { dedupeKey: 'interest-one:mi-1:business', data: { vacancyId: 'vac-1' } });
    });

    it('the business first: the job seeker is told', async () => {
      const { businessSays, notifications } = setup();
      expect(await businessSays()).toEqual({ interest: 'you' });
      expect(notifications.notifySafely).toHaveBeenCalledWith({ jobSeekerId: 'js-1' }, 'interest_from_business', {}, { dedupeKey: 'interest-one:mi-1:job_seeker', data: { vacancyId: 'vac-1' } });
    });

    it('the business taps a person who has no app: one task for his agent to call him', async () => {
      const { businessSays, rows, tasks } = setup({ seeker: { customerProfiles: [] } });
      expect(await businessSays()).toEqual({ interest: 'you' });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ kind: 'mutual_interest', assignedStaffId: 'ca-1' });
      expect(tasks[0]!.notes).toMatch(/does not use the app: call and ask/);
      expect(rows[0]).toMatchObject({ status: 'open', followUpTaskId: 'task-1' });
    });

    it('both: one task for his agent, both told, and saying it again changes nothing', async () => {
      const { seekerSays, businessSays, rows, tasks, audit, notifications } = setup();
      await seekerSays();
      expect(await businessSays()).toEqual({ interest: 'both' });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ kind: 'mutual_interest', subjectType: 'job_seeker', subjectId: 'js-1', relatedType: 'vacancy', relatedId: 'vac-1', dueAt: NOW, assignedStaffId: 'ca-1' });
      expect(tasks[0]!.notes).toBe('Both said Interested in the app: VC-00018, Electrician. Call both and fix the interview.');
      expect(rows[0]).toMatchObject({ status: 'both_yes', followUpTaskId: 'task-1' });
      expect(audit.log.mock.calls.map((c) => c[0].action)).toEqual(['customer.interest_said', 'customer.interest_said', 'customer.interest_both']);
      expect(notifications.notifySafely.mock.calls.slice(1).map((c) => c[1])).toEqual(['interest_both', 'interest_both']);
      expect(await seekerSays()).toEqual({ interest: 'both' });
      expect(await businessSays()).toEqual({ interest: 'both' });
      expect(tasks).toHaveLength(1);
      expect(audit.log).toHaveBeenCalledTimes(3);
    });

    it('a number no code ever checked (PIN sign-up): the agent is told to ask first whether they signed up themselves', async () => {
      const { seekerSays, businessSays, tasks } = setup({ seeker: { phoneVerified: false } });
      await seekerSays();
      await businessSays();
      expect(tasks[0]!.notes).toBe(`Both said Interested in the app: VC-00018, Electrician. Call both and fix the interview. ${ASK_SIGNED_UP}`);
    });

    it('both at the same moment, each tapped twice: still one task', async () => {
      const { service, seekerSays, refOf, tasks, audit } = setup();
      const ref = await refOf();
      const business = () => service.sayPersonInterest('acc-biz', 'prof-biz', 'vac-1', ref);
      const answers = await Promise.all([seekerSays(), business(), seekerSays(), business()]);
      expect(answers.some((a) => a.interest === 'both')).toBe(true);
      expect(tasks).toHaveLength(1);
      expect(audit.log.mock.calls.filter((c) => c[0].action === 'customer.interest_both')).toHaveLength(1);
      expect(audit.log.mock.calls.filter((c) => c[0].action === 'customer.interest_said')).toHaveLength(2);
    });

    it('the task goes to his assigned agent first, and to the business\'s account agent when he has none', async () => {
      const assigned = setup({ seeker: { assignedStaffId: 'ca-9' } });
      await assigned.seekerSays();
      await assigned.businessSays();
      expect(assigned.tasks[0]!.assignedStaffId).toBe('ca-9');
      const nobody = setup({ seeker: { registeredByStaffId: null } });
      await nobody.seekerSays();
      await nobody.businessSays();
      expect(nobody.tasks[0]!.assignedStaffId).toBe('fa-1');
    });

    it('a preview job seeker must finish his sign-up first; a pair that no longer fits is refused; nothing is saved', async () => {
      const preview = setup({ pair: 'sign_up_not_finished' });
      await expect(preview.seekerSays()).rejects.toMatchObject(refused('SIGN_UP_NOT_FINISHED', 409));
      expect(preview.rows).toHaveLength(0);
      const gone = setup({ pair: 'not_suitable' });
      await expect(gone.seekerSays()).rejects.toMatchObject(refused('NO_LONGER_SUITABLE', 409));
      expect(gone.rows).toHaveLength(0);
      const business = setup({ pair: 'sign_up_not_finished' });
      await expect(business.businessSays()).rejects.toMatchObject(refused('NO_LONGER_SUITABLE', 409));
      expect(business.rows[0]!.businessSaidAt).toBeNull();
      expect(business.audit.log).not.toHaveBeenCalled();
    });
  });

  describe('taking it back', () => {
    it('only while the other side has not said it; audited once', async () => {
      const { service, seekerSays, rows, audit } = setup();
      expect(await service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).toEqual({ interest: 'none' });
      await seekerSays();
      expect(await service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).toEqual({ interest: 'none' });
      expect(await service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).toEqual({ interest: 'none' });
      expect(rows[0]).toMatchObject({ seekerSaidAt: null, seekerAccountId: null, status: 'open' });
      expect(audit.log.mock.calls.filter((c) => c[0].action === 'customer.interest_withdrawn')).toHaveLength(1);
    });

    it('never said, and the other side did: other_side', async () => {
      const { service, seekerSays, refOf } = setup();
      await seekerSays();
      expect(await service.withdrawPersonInterest('acc-biz', 'prof-biz', 'vac-1', await refOf())).toEqual({ interest: 'other_side' });
    });

    it('after both: 409 ALREADY_BOTH for each side, also once the interview is booked', async () => {
      const { service, seekerSays, businessSays, refOf, rows } = setup();
      await seekerSays();
      await businessSays();
      await expect(service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).rejects.toMatchObject(refused('ALREADY_BOTH', 409));
      await expect(service.withdrawPersonInterest('acc-biz', 'prof-biz', 'vac-1', await refOf())).rejects.toMatchObject(refused('ALREADY_BOTH', 409));
      rows[0]!.status = 'booked';
      await expect(service.withdrawJobInterest('acc-js', 'prof-js', 'vac-1')).rejects.toMatchObject(refused('ALREADY_BOTH', 409));
      expect(rows[0]!.seekerSaidAt).toEqual(NOW);
    });
  });

  it('interestFor reads one row from each side', () => {
    const row = (seekerSaidAt: Date | null, businessSaidAt: Date | null, status = 'open') => ({ status, seekerSaidAt, businessSaidAt });
    expect(interestFor('job_seeker', null)).toBe('none');
    expect(interestFor('job_seeker', row(NOW, null))).toBe('you');
    expect(interestFor('business', row(NOW, null))).toBe('other_side');
    expect(interestFor('business', row(NOW, NOW, 'both_yes'))).toBe('both');
    expect(interestFor('business', row(NOW, NOW, 'closed'))).toBe('none');
  });
});
