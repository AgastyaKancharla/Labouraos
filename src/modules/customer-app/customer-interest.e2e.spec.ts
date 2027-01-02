import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerTokenService } from '../../common/customer-auth/customer-token.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { MatchingService, tradeKey } from '../vacancy/matching.service';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const SWITCH = 'app_jobs_and_people';

/**
 * "Jobs for me", "People for my vacancy" and "Interested" against the real application and database: off by default,
 * nothing private in the answers, own profile only, and one follow-up task when both sides tap at the same moment.
 */
describe('Laboura app: jobs, people and Interested (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: CustomerTokenService;
  let switches: RuntimeSwitchService;
  const stamp = String(Date.now()).slice(-8);
  const tradeName = `Interest ${stamp}`;
  const shopName = `Interest Shop ${stamp}`;
  let agentId = '';
  let ceoId = '';
  let tradeId = '';
  let seekerId = '';
  let businessId = '';
  let vacancyId = '';
  const people: Record<'seeker' | 'owner' | 'stranger', { account: string; profile: string; bearer: string }> = {
    seeker: { account: '', profile: '', bearer: '' }, owner: { account: '', profile: '', bearer: '' }, stranger: { account: '', profile: '', bearer: '' },
  };
  const phone = (n: number) => `+9175${stamp.slice(-7)}${n}`;
  const http = () => request(app.getHttpServer());
  const setSwitch = (value: 'on' | 'off') => switches.set({ id: ceoId, role: 'ceo' }, SWITCH, value, 'testing the app lists');

  async function signedIn(who: keyof typeof people, n: number, profile: { kind: string; role: string; jobSeekerId?: string; businessId?: string } | null) {
    const account = await prisma.customerAccount.create({ data: { phone: phone(n), phoneVerifiedAt: new Date(), createdVia: 'phone' } });
    const session = await prisma.customerSession.create({
      data: { accountId: account.id, refreshTokenHash: tokens.hashRefreshToken(`interest-${stamp}-${n}`), signedInWith: 'phone', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    people[who].account = account.id;
    people[who].bearer = `Bearer ${tokens.signAccess(account.id, session.id).accessToken}`;
    if (profile) {
      const row = await prisma.customerProfile.create({
        data: { accountId: account.id, kind: profile.kind, role: profile.role, jobSeekerId: profile.jobSeekerId, businessId: profile.businessId, linkedVia: 'phone_match' },
      });
      people[who].profile = row.id;
    }
  }

  const get = (who: keyof typeof people, path: string) => http().get(`${API}${path}`).set('Authorization', people[who].bearer);
  const post = (who: keyof typeof people, path: string) => http().post(`${API}${path}`).set('Authorization', people[who].bearer);
  const del = (who: keyof typeof people, path: string) => http().delete(`${API}${path}`).set('Authorization', people[who].bearer);
  const jobsPath = () => `/me/profiles/${people.seeker.profile}/suitable-jobs`;
  const peoplePath = () => `/me/profiles/${people.owner.profile}/vacancies/${vacancyId}/suitable-people`;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // A real port: four requests go at the same moment below (supertest on an unbound server resets some of them).
    await app.listen(0);
    prisma = app.get(PrismaService);
    tokens = app.get(CustomerTokenService);
    switches = app.get(RuntimeSwitchService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    const agent = await prisma.staff.create({
      data: { code: `IN-CA-${stamp}`, name: 'Interest Agent', email: `in-ca-${stamp}@laboura.local`, passwordHash: 'hash', role: 'call_agent', status: 'active' },
    });
    const ceo = await prisma.staff.create({
      data: { code: `IN-CEO-${stamp}`, name: 'Interest CEO', email: `in-ceo-${stamp}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' },
    });
    agentId = agent.id;
    ceoId = ceo.id;
    tradeId = (await prisma.trade.create({
      data: { name: tradeName, nameKey: tradeKey(tradeName), salaryMinPaise: 1000000, salaryMaxPaise: 2500000, category: 'test', fresherMinPaise: 1000000, fresherMaxPaise: 1500000 },
    })).id;
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-IN${stamp}`, name: 'Ravi Interested', phone: phone(1), phoneVerified: true, status: 'paid_waiting_id', city: 'Bengaluru',
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: agentId, locality: 'Home Area', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        latitude: 12.93, longitude: 77.58, travelDistanceKm: 5, paymentReceivedAt: new Date(),
        trades: { create: [{ trade: tradeName, yearsExperience: 3, isPrimary: true }] },
        languages: { create: [{ language: 'Kannada', speaks: true }] },
      },
    });
    seekerId = seeker.id;
    for (const purpose of ['job_matching', 'profile_sharing', 'job_updates']) {
      await prisma.consent.create({
        data: { subjectType: 'job_seeker', subjectId: seekerId, purpose, granted: true, grantedAt: new Date(), noticeVersion: 'test', language: 'en', method: 'sms_link' },
      });
    }
    const business = await prisma.business.create({
      data: { code: `BZ-IN${stamp}`, name: shopName, phone: phone(2), ownerName: 'Owner', accountAgentId: agentId, verificationStatus: 'verified', locality: 'Jayanagar', address: '1 Test Street' },
    });
    businessId = business.id;
    vacancyId = (await prisma.vacancy.create({
      data: {
        code: `VC-IN${stamp}`, businessId, tradeSkill: tradeName, status: 'open', capturedByStaffId: agentId, locality: 'Jayanagar',
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: 12.931, longitude: 77.581,
      },
    })).id;
    await signedIn('seeker', 1, { kind: 'job_seeker', role: 'self', jobSeekerId: seekerId });
    await signedIn('owner', 2, { kind: 'business', role: 'owner', businessId });
    await signedIn('stranger', 3, null);
  });

  afterAll(async () => {
    const accountIds = Object.values(people).map((p) => p.account);
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: seekerId } });
    await prisma.messageLog.deleteMany({ where: { subjectType: 'customer_account', subjectId: { in: accountIds } } });
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: 'suitable_people_view', accountId: { in: accountIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [ceoId, agentId, ...accountIds.map((id) => `customer:${id}`)] } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.consent.deleteMany({ where: { subjectId: seekerId } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.trade.deleteMany({ where: { id: tradeId } });
    await prisma.staff.deleteMany({ where: { id: { in: [agentId, ceoId] } } }).catch(() => undefined);
    await app.close();
  });

  it('off by default: config says so and the routes answer 404 FEATURE_OFF', async () => {
    expect((await http().get(`${API}/config`).expect(200)).body.jobsAndPeople).toBe(false);
    expect((await get('seeker', jobsPath()).expect(404)).body).toMatchObject({ statusCode: 404, code: 'FEATURE_OFF' });
    expect((await get('owner', peoplePath()).expect(404)).body.code).toBe('FEATURE_OFF');
    expect((await post('seeker', `${jobsPath()}/${vacancyId}/interest`).expect(404)).body.code).toBe('FEATURE_OFF');
    expect(await prisma.matchInterest.count({ where: { vacancyId } })).toBe(0);
    await http().get(`${API}${jobsPath()}`).expect(401);
  });

  it('on: paid but ID not checked = a preview without Interested; the business does not see him yet', async () => {
    await setSwitch('on');
    expect((await http().get(`${API}/config`).expect(200)).body.jobsAndPeople).toBe(true);
    const jobs = (await get('seeker', jobsPath()).expect(200)).body;
    expect(jobs).toMatchObject({ waiting: null, canSayInterested: false, total: 1 });
    expect(jobs.jobs[0]).toMatchObject({ id: vacancyId, area: 'Jayanagar', interest: 'none' });
    expect(JSON.stringify(jobs)).not.toMatch(new RegExp(`${shopName}|Test Street|VC-IN|${businessId}`));
    expect((await post('seeker', `${jobsPath()}/${vacancyId}/interest`).expect(409)).body.code).toBe('SIGN_UP_NOT_FINISHED');
    expect((await get('owner', peoplePath()).expect(200)).body).toMatchObject({ waiting: null, total: 0, people: [] });
  });

  it('active: the business sees his first name behind a ref; nobody else can use either profile', async () => {
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'active', guaranteeStartsAt: new Date() } });
    const list = (await get('owner', peoplePath()).expect(200)).body;
    expect(list.people).toHaveLength(1);
    expect(Object.keys(list.people[0]).sort()).toEqual(['age', 'availableFrom', 'distanceKm', 'firstName', 'fits', 'interest', 'languages', 'matchPercent', 'notes', 'parts', 'ref', 'shift', 'trade', 'wants', 'yearsExperience']);
    expect(list.people[0]).toMatchObject({ firstName: 'Ravi', interest: 'none' });
    expect(JSON.stringify(list)).not.toMatch(new RegExp(`Ravi Interested|${seekerId}|JS-IN|Home Area`));
    expect((await get('stranger', jobsPath()).expect(404)).body.code).toBe('PROFILE_NOT_FOUND');
    expect((await get('stranger', peoplePath()).expect(404)).body.code).toBe('PROFILE_NOT_FOUND');
    // Staff matching lists the same person and never marks or stores anything.
    const staff = await app.get(MatchingService).match(vacancyId, { page: 1 });
    expect(staff.matches.map((m) => m.jobSeekerId)).toEqual([seekerId]);
  });

  it('28 Dec: a job of another work is shown when his own has none, and Interested there is refused with WORK_NOT_ADDED', async () => {
    const otherTrade = await prisma.trade.create({ data: { name: `${tradeName} Other`, nameKey: tradeKey(`${tradeName} Other`), category: 'test', salaryMinPaise: 1000000, salaryMaxPaise: 2500000, fresherMinPaise: 1000000, fresherMaxPaise: 1500000 } });
    const trade = await prisma.jobSeekerTrade.findFirstOrThrow({ where: { jobSeekerId: seekerId } });
    await prisma.jobSeekerTrade.update({ where: { id: trade.id }, data: { trade: otherTrade.name } });
    const jobs = (await get('seeker', jobsPath()).expect(200)).body;
    expect(jobs).toMatchObject({ total: 0, jobs: [] });
    expect(jobs.otherOpenings).toContainEqual(expect.objectContaining({ id: vacancyId, trade: tradeName, interest: 'none' }));
    expect((await post('seeker', `${jobsPath()}/${vacancyId}/interest`).expect(409)).body.code).toBe('WORK_NOT_ADDED');
    await prisma.jobSeekerTrade.update({ where: { id: trade.id }, data: { trade: trade.trade } });
    await prisma.trade.delete({ where: { id: otherTrade.id } });
  });

  it('said, taken back, then both at the same moment: one task, both told, and it cannot be taken back', async () => {
    const mine = `${jobsPath()}/${vacancyId}/interest`;
    expect((await post('seeker', mine).expect(200)).body).toEqual({ interest: 'you' });
    expect((await del('seeker', mine).expect(200)).body).toEqual({ interest: 'none' });
    const { ref } = (await get('owner', peoplePath()).expect(200)).body.people[0];
    const theirs = `${peoplePath()}/${ref}/interest`;
    const answers = await Promise.all([post('seeker', mine), post('owner', theirs), post('seeker', mine), post('owner', theirs)]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    expect(answers.some((a) => a.body.interest === 'both')).toBe(true);
    const tasks = await prisma.followUpTask.findMany({ where: { kind: 'mutual_interest', subjectId: seekerId } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ subjectType: 'job_seeker', relatedType: 'vacancy', relatedId: vacancyId, assignedStaffId: agentId, status: 'pending' });
    expect(await prisma.matchInterest.findFirstOrThrow({ where: { vacancyId } })).toMatchObject({ status: 'both_yes', followUpTaskId: tasks[0].id });
    expect((await del('seeker', mine).expect(409)).body.code).toBe('ALREADY_BOTH');
    expect((await del('owner', theirs).expect(409)).body.code).toBe('ALREADY_BOTH');
    for (const who of ['seeker', 'owner'] as const) {
      const inbox = await prisma.customerInboxMessage.findMany({ where: { accountId: people[who].account, kind: 'interest_both' } });
      expect(inbox).toHaveLength(1);
      expect(`${inbox[0].title} ${inbox[0].body}`).not.toMatch(new RegExp(`Ravi|${shopName}`));
    }
  });

  it('no hit, no interview and no change to the job seeker; anonymising him removes the pair', async () => {
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: seekerId } })).toBe(0);
    expect(await prisma.interview.count({ where: { jobSeekerId: seekerId } })).toBe(0);
    expect(await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).toMatchObject({ status: 'active', hitCount: 0 });
    await app.get(AnonymisationService).anonymise('job_seeker', seekerId, 'test', ceoId);
    expect(await prisma.matchInterest.count({ where: { jobSeekerId: seekerId } })).toBe(0);
  });
});
