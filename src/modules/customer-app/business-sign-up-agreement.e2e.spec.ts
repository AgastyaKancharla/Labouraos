import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

jest.setTimeout(120000);
const API = '/customer-api/v1';
const SWITCHES = ['app_jobs_and_people', 'app_interviews'];
const SETTINGS: Record<string, string | undefined> = { CUSTOMER_SIGNIN_MODE: 'pin', NO_CODE_PROOF: 'on', NO_CODE_GATES: undefined, NUMBER_CHECK: 'off', BUSINESS_QUICK_ONBOARDING: 'on' };

/** Owner, 27 Dec 2026: the business reads and signs its agreement at the sign-up, and its permissions are kept apart from it. */
describe('Laboura app: a business signs its agreement at the sign-up', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved: Record<string, string | undefined> = {};
  const stamp = Date.now();
  const phone = `7${String(stamp % 1_000_000_000).padStart(9, '0')}`;
  const placeId = `ChIJsignup${stamp}`;
  let token = '';
  let ceoId = '';
  let businessId = '';
  const http = () => request(app.getHttpServer());
  const mine = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-Laboura-Installation', `sign-${stamp}`);

  beforeAll(async () => {
    for (const [key, value] of Object.entries(SETTINGS)) {
      saved[key] = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: 'pin_new' } });
    ceoId = (await prisma.staff.create({ data: { code: `SU-CEO-${stamp}`, name: 'Sign CEO', email: `su-ceo-${stamp}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' } })).id;
    // Written directly: turning them on in the CEO page wants the WhatsApp code of a sign-up first, which this test has no phone for.
    for (const key of SWITCHES) await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value: 'on', updatedByStaffId: ceoId }, update: { value: 'on' } });
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    for (const model of ['consent', 'legalAcceptance', 'publicLink', 'statusHistory', 'messageLog', 'signupTracker'] as const) {
      await (prisma[model] as unknown as { deleteMany(a: object): Promise<unknown> }).deleteMany({ where: { subjectId: businessId } });
    }
    await prisma.businessAgreement.deleteMany({ where: { businessId } });
    await prisma.customerAccount.deleteMany({ where: { phone: `+91${phone}` } });
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.auditLog.deleteMany({ where: { actorId: ceoId } });
    await prisma.staff.deleteMany({ where: { id: ceoId } }).catch(() => undefined);
    await app.close();
  });

  it('shows the text, signs that same text without photos or a visit, and keeps the permissions with their notice', async () => {
    const set = await http().post(`${API}/auth/pin/set`).set('X-Laboura-Installation', `sign-${stamp}`)
      .send({ phone, pin: '5937', pinAgain: '5937', device: { installationId: `sign-${stamp}`, platform: 'android', appVersion: '1.3.0' }, language: 'en' }).expect(200);
    token = set.body.accessToken;
    const doc = (await http().get('/legal/documents/business_agreement').query({ lang: 'en', in: 'app' }).expect(200)).body;
    expect(doc.signupPermissions.map((p: { purpose: string }) => p.purpose)).toEqual(['business_matching', 'business_profile_sharing']);
    expect(doc.consents.map((c: { title: string }) => c.title)).toEqual(['I agree to the Business Hiring Agreement', 'I am the owner', 'Record my calls']);

    const made = await mine(http().post(`${API}/me/register/business`)).send({
      name: `Sign Meals ${stamp}`, contactPersonName: 'Lakshmi', contactPersonRole: 'owner', businessType: 'restaurant', street: '4th Cross',
      locality: 'Jayanagar', pincode: '560041', latitude: 12.9308, longitude: 77.5838, noDocuments: true, otp: { requestId: 'pin', code: '' },
      mapsLink: `https://www.google.com/maps/search/?api=1&query=12.9308,77.5838&query_place_id=${placeId}`,
      permissions: ['business_matching', 'business_profile_sharing', 'something_else'],
      staffNeededRows: [],
    }).expect(201);
    businessId = (await prisma.business.findUniqueOrThrow({ where: { code: made.body.code } })).id;
    const profile = `${API}/me/profiles/${made.body.profileId}`;

    const link = await mine(http().post(`${profile}/links`)).send({ purpose: 'business_agreement' }).expect(201);
    const page = decodeURIComponent((link.body.url as string).split(/[?#]/)[0]!.split('/').filter(Boolean).pop()!);
    const open = (await http().get(`/consent/${page}`).expect(200)).body;
    expect(open).toMatchObject({ ownerPhotosRequired: false, ownerPhotos: null });
    const sign = (textHash: string) => http().post('/consent/submit').set('x-page-pass', open.pageGate.pass).send({ token: page, signedName: 'Lakshmi', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'], textHash });
    await sign('0'.repeat(64)).expect(400);
    await sign(doc.hash).expect(201);

    expect(await prisma.businessAgreement.findFirstOrThrow({ where: { businessId } })).toMatchObject({ termsHash: doc.hash, signedName: 'Lakshmi', signedRole: 'owner' });
    expect(await prisma.legalAcceptance.findFirstOrThrow({ where: { subjectId: businessId } })).toMatchObject({ textHash: doc.hash, method: 'in_app' });
    const consents = await prisma.consent.findMany({ where: { subjectId: businessId }, select: { purpose: true, noticeVersion: true, granted: true } });
    expect(consents.map((c) => c.purpose).sort()).toEqual(['agreement_terms', 'business_matching', 'business_profile_sharing', 'call_recording']);
    expect(consents.find((c) => c.purpose === 'business_matching')).toMatchObject({ noticeVersion: 'app-1.0', granted: true });

    // Nobody is sent out for a sign-up: the shop check in the app comes before the first payment, and knows the shop already.
    expect(await prisma.visitAssignment.count({ where: { businessId } })).toBe(0);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: businessId } })).verificationStatus).toBe('lead');
    expect((await mine(http().get(`${profile}/shop-check`)).expect(200)).body).toMatchObject({ state: 'photo', placeName: `Sign Meals ${stamp}` });
  });

  it('counts the people of each live vacancy, and gives no detail of anyone', async () => {
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-SU${stamp}`, businessId, tradeSkill: 'Cook', status: 'open', locality: 'Jayanagar', latitude: 12.9308, longitude: 77.5838, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' } });
    await prisma.vacancy.create({ data: { code: `VC-SUD${stamp}`, businessId, tradeSkill: 'Cook', status: 'draft' } });
    const me = (await mine(http().get(`${API}/me`)).expect(200)).body;
    const counts = (await mine(http().get(`${API}/me/profiles/${me.profiles[0].id}/people-counts`)).expect(200)).body;
    expect(counts).toEqual({ vacancies: [{ vacancyId: vacancy.id, suit: expect.any(Number), theyInterested: 0, youInterested: 0, both: 0 }] });
  });
});
