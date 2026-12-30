import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerTokenService } from '../../common/customer-auth/customer-token.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { tradeKey } from '../vacancy/matching.service';
import { AppMeetingService } from './app-meeting.service';
import { RegistrationJourneyService } from '../job-seeker/registration-journey.service';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const SWITCHES = ['app_jobs_and_people', 'app_interviews', 'app_upi_payment', 'app_business_check', 'app_job_seekers_free'];
const HOUR = 3_600_000;
type Who = 'reviewSeeker' | 'reviewOwner' | 'realSeeker' | 'realOwner';

/** The two accounts of the store reviewers (STORE_REVIEW_PHONE): they meet only each other, and nothing real comes of it. */
describe('Laboura app: store review accounts (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: CustomerTokenService;
  const stamp = String(Date.now()).slice(-8);
  const tradeName = `Review ${stamp}`;
  let staffId = '';
  let tradeId = '';
  const ids: Record<Who, { subject: string; vacancy: string; account: string; profile: string; bearer: string }> = {
    reviewSeeker: { subject: '', vacancy: '', account: '', profile: '', bearer: '' }, reviewOwner: { subject: '', vacancy: '', account: '', profile: '', bearer: '' },
    realSeeker: { subject: '', vacancy: '', account: '', profile: '', bearer: '' }, realOwner: { subject: '', vacancy: '', account: '', profile: '', bearer: '' },
  };
  const phone = (n: number) => `+9175${stamp.slice(-7)}${n}`;
  const get = (who: Who, path: string) => request(app.getHttpServer()).get(`${API}/me/profiles/${ids[who].profile}${path}`).set('Authorization', ids[who].bearer);
  const post = (who: Who, path: string) => request(app.getHttpServer()).post(`${API}/me/profiles/${ids[who].profile}${path}`).set('Authorization', ids[who].bearer);
  const noon = (days: number) => ({ date: new Date(Date.now() + days * 24 * HOUR + 5.5 * HOUR).toISOString().slice(0, 10), time: '12:00' });

  async function signedIn(who: Who, n: number, profile: { kind: string; role: string; jobSeekerId?: string; businessId?: string }) {
    const account = await prisma.customerAccount.create({ data: { phone: phone(n), phoneVerifiedAt: new Date(), createdVia: 'phone' } });
    const session = await prisma.customerSession.create({
      data: { accountId: account.id, refreshTokenHash: tokens.hashRefreshToken(`review-${stamp}-${n}`), signedInWith: 'phone', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    const row = await prisma.customerProfile.create({
      data: { accountId: account.id, kind: profile.kind, role: profile.role, jobSeekerId: profile.jobSeekerId, businessId: profile.businessId, linkedVia: 'phone_match' },
    });
    Object.assign(ids[who], { account: account.id, profile: row.id, bearer: `Bearer ${tokens.signAccess(account.id, session.id).accessToken}` });
  }

  async function seeker(who: Who, n: number, storeReview: boolean) {
    const { id } = await prisma.jobSeeker.create({
      data: {
        code: `JS-RV${n}${stamp}`, name: 'Asha Look', storeReview, phone: phone(n), phoneVerified: true, status: 'consented', city: 'Bengaluru',
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: staffId, locality: 'Home Area', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        latitude: 12.93, longitude: 77.58, travelDistanceKm: 5,
        trades: { create: [{ trade: tradeName, yearsExperience: 3, isPrimary: true }] }, languages: { create: [{ language: 'Kannada', speaks: true }] },
      },
    });
    ids[who].subject = id;
    for (const purpose of ['job_matching', 'profile_sharing', 'job_updates']) {
      await prisma.consent.create({
        data: { subjectType: 'job_seeker', subjectId: id, purpose, granted: true, grantedAt: new Date(), noticeVersion: 'test', language: 'en', method: 'sms_link' },
      });
    }
    await signedIn(who, n, { kind: 'job_seeker', role: 'self', jobSeekerId: id });
  }

  async function owner(who: Who, n: number, storeReview: boolean) {
    const business = await prisma.business.create({
      data: { code: `BZ-RV${n}${stamp}`, name: `Review Shop ${n}`, storeReview, phone: phone(n), ownerName: 'Owner', accountAgentId: staffId, verificationStatus: 'lead', locality: 'Jayanagar', address: '1 Test Street' },
    });
    const vacancy = await prisma.vacancy.create({
      data: {
        code: `VC-RV${n}${stamp}`, businessId: business.id, tradeSkill: tradeName, status: 'open', capturedByStaffId: staffId, locality: 'Jayanagar',
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: 12.931, longitude: 77.581,
      },
    });
    await prisma.businessAgreement.create({
      data: {
        businessId: business.id, version: 'test', termsHash: 'test', noBypassMonths: 12, noBypassPenaltyPercent: 100, feePercent: 15, gstPercent: 18,
        signedName: 'Owner', signedPhone: phone(n), signedAt: new Date(), documentStoragePath: `test/${stamp}-${n}.pdf`,
      },
    });
    Object.assign(ids[who], { subject: business.id, vacancy: vacancy.id });
    await signedIn(who, n, { kind: 'business', role: 'owner', businessId: business.id });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    prisma = app.get(PrismaService);
    tokens = app.get(CustomerTokenService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    staffId = (await prisma.staff.create({
      data: { code: `RV-CEO-${stamp}`, name: 'Review CEO', email: `rv-ceo-${stamp}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' },
    })).id;
    for (const key of ['app_jobs_and_people', 'app_interviews', 'app_upi_payment', 'app_business_check']) {
      await app.get(RuntimeSwitchService).set({ id: staffId, role: 'ceo' }, key, 'on', 'testing store review accounts');
    }
    tradeId = (await prisma.trade.create({
      data: { name: tradeName, nameKey: tradeKey(tradeName), salaryMinPaise: 1000000, salaryMaxPaise: 2500000, category: 'test', fresherMinPaise: 1000000, fresherMaxPaise: 1500000 },
    })).id;
    await seeker('reviewSeeker', 1, true);
    await seeker('realSeeker', 2, false);
    await owner('reviewOwner', 3, true);
    await owner('realOwner', 4, false);
  });

  afterAll(async () => {
    const seekers = [ids.reviewSeeker.subject, ids.realSeeker.subject];
    const shops = [ids.reviewOwner.subject, ids.realOwner.subject];
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: 'suitable_people_view', accountId: { in: Object.values(ids).map((x) => x.account) } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [staffId, ...Object.values(ids).map((x) => `customer:${x.account}`)] } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: Object.values(ids).map((x) => x.account) } } });
    await prisma.appMeeting.deleteMany({ where: { businessId: { in: shops } } });
    await prisma.appPosition.deleteMany({ where: { businessId: { in: shops } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: [...seekers, ...shops] } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...seekers, ...shops, ...Object.values(ids).map((x) => x.account)] } } });
    await prisma.payment.deleteMany({ where: { OR: [{ businessId: { in: shops } }, { jobSeekerId: { in: seekers } }] } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: shops } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: shops } } });
    await prisma.business.deleteMany({ where: { id: { in: shops } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekers } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.trade.deleteMany({ where: { id: tradeId } });
    await prisma.staff.deleteMany({ where: { id: staffId } }).catch(() => undefined);
    await app.close();
  });

  it('each side sees only its own kind: the reviewers each other, real people each other', async () => {
    const jobs = async (who: Who) => (await get(who, '/suitable-jobs').expect(200)).body;
    const people = async (who: Who) => (await get(who, `/vacancies/${ids[who].vacancy}/suitable-people`).expect(200)).body;
    for (const [a, b] of [['reviewSeeker', 'reviewOwner'], ['realSeeker', 'realOwner']] as const) {
      expect((await jobs(a)).total).toBe(1);
      expect((await people(b)).total).toBe(1);
      await post(a, `/suitable-jobs/${ids[b].vacancy}/interest`).expect(200);
    }
    await post('reviewSeeker', `/suitable-jobs/${ids.realOwner.vacancy}/interest`).expect((res) => expect([404, 409]).toContain(res.status));
  });

  it('a reviewer is never stopped at the Indian ID: the check counts as done for them, and only for them', async () => {
    const steps = async (who: Who) => (await app.get(RegistrationJourneyService).status(ids[who].subject, true)) as { steps: { idCheck: boolean } };
    expect((await steps('reviewSeeker')).steps.idCheck).toBe(true);
    expect((await steps('realSeeker')).steps.idCheck).toBe(false);
    expect((await get('reviewSeeker', '/home').expect(200)).body.steps.idCheck).toBe(true);
  });

  it('the payment step is the usual one; a typed reference opens the example of what follows, and no money or staff work is made', async () => {
    const shop = `/vacancies/${ids.reviewOwner.vacancy}`;
    const { ref } = (await get('reviewOwner', `${shop}/suitable-people`).expect(200)).body.people[0];
    await post('reviewOwner', `${shop}/suitable-people/${ref}/interest`).expect(200);
    expect((await get('reviewOwner', `${shop}/matches/${ref}/plans`).expect(200)).body).toMatchObject({ check: 'done', paymentsOn: true });
    const started = (await post('reviewOwner', `${shop}/matches/${ref}/meeting`).send({ plan: 'single', times: [noon(3)] }).expect(200)).body;
    expect(started).toMatchObject({ state: 'waiting_payment', payment: { payPageToken: expect.any(String) } });
    // Nothing moves before he types a reference.
    expect((await get('reviewOwner', '/matches').expect(200)).body.matches[0].meeting.state).toBe('waiting_payment');
    await prisma.payment.update({ where: { id: started.payment.id }, data: { payerUtrHint: '123456789012' } });
    expect((await get('reviewOwner', '/matches').expect(200)).body.matches[0].meeting.state).toBe('waiting_seeker');
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: started.payment.id } })).toMatchObject({ status: 'pending', invoiceCode: null, paidAt: null });

    const his = (await get('reviewSeeker', '/matches').expect(200)).body.matches[0];
    expect(his.meeting).toMatchObject({ state: 'waiting_seeker', needs: { payment: true, idCheck: false } });
    expect((await post('reviewSeeker', `/meetings/${his.meeting.id}/accept`).send({ time: his.meeting.timesOffered[0] }).expect(200)).body).toEqual({ booked: false });
    await prisma.payment.create({
      data: { code: `PY-RV${stamp}`, type: 'activation', status: 'pending', amount: 49900, expectedAmountPaise: 49900, jobSeekerId: ids.reviewSeeker.subject, subjectType: 'job_seeker', subjectId: ids.reviewSeeker.subject, payerUtrHint: '210987654321' } as never,
    });
    const fixed = (await get('reviewSeeker', '/matches').expect(200)).body.matches[0];
    expect(fixed).toMatchObject({ meeting: { state: 'booked', startsAt: his.meeting.timesOffered[0] }, business: { name: 'Review Shop 3' } });
    expect((await get('reviewOwner', '/matches').expect(200)).body.matches[0]).toMatchObject({ meeting: { state: 'booked' }, person: { name: 'Asha Look' } });
    expect(await prisma.interview.count({ where: { businessId: ids.reviewOwner.subject } })).toBe(0);

    await prisma.followUpTask.create({ data: { code: `FU-RV${stamp}`, kind: 'call_back', subjectType: 'job_seeker', subjectId: ids.reviewSeeker.subject, dueAt: new Date() } as never });
    await prisma.payment.updateMany({ where: { businessId: ids.reviewOwner.subject }, data: { createdAt: new Date(Date.now() - 25 * HOUR) } });
    await app.get(AppMeetingService).sweep();
    expect(await prisma.followUpTask.count({ where: { subjectId: ids.reviewSeeker.subject, status: 'pending' } })).toBe(0);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: started.payment.id } })).status).toBe('failed');
  });
});
