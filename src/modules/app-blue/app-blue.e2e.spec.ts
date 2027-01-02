import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { encode } from 'jpeg-js';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { CustomerTokenService } from '../../common/customer-auth/customer-token.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  APP_BLUE_TERMS_SWITCH, APP_BLURRED_PHOTOS_SWITCH, APP_CALLS_SWITCH, APP_JOBS_AND_PEOPLE_SWITCH, APP_PAY_TO_APPLY_SWITCH, APP_REQUESTS_SWITCH, APP_STAGED_PERMISSIONS_SWITCH,
} from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { AppMeetingService } from '../app-meeting/app-meeting.service';
import { sharedCandidatePhotoStorage } from '../job-seeker/photo-storage';
import { PaymentService } from '../payment/payment.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { TELEPHONY_PROVIDER, type TelephonyProvider } from '../telephony/telephony.interface';
import { tradeKey } from '../vacancy/matching.service';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const MEETINGS = 'app_interviews';
const PAYMENTS = 'app_upi_payment';
const CHECK = 'app_business_check';
const NEW = [APP_PAY_TO_APPLY_SWITCH, APP_BLURRED_PHOTOS_SWITCH, APP_STAGED_PERMISSIONS_SWITCH, APP_BLUE_TERMS_SWITCH, APP_CALLS_SWITCH, APP_REQUESTS_SWITCH];
const SWITCHES = [...NEW, APP_JOBS_AND_PEOPLE_SWITCH, MEETINGS, PAYMENTS, CHECK, 'app_job_seekers_free'];
const HOUR = 3_600_000;

/** The new Laboura app (docs/customer-app-api.md §30) against the real application and database, in the order a person meets it. */
describe('The new Laboura app (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let switches: RuntimeSwitchService;
  const stamp = String(Date.now()).slice(-8);
  const tradeName = `Blue ${stamp}`;
  const shopName = `Hidden Shop ${stamp}`;
  const fullName = 'Ravi Wholename';
  const phone = (n: number) => `+9173${stamp.slice(-7)}${n}`;
  let agentId = '';
  let ceoId = '';
  let tradeId = '';
  let seekerId = '';
  let businessId = '';
  let vacancyId = '';
  const people = { seeker: { account: '', profile: '', bearer: '' }, owner: { account: '', profile: '', bearer: '' } };
  type Who = keyof typeof people;

  const http = () => request(app.getHttpServer());
  const get = (who: Who, path: string) => http().get(`${API}${path}`).set('Authorization', people[who].bearer);
  const post = (who: Who, path: string) => http().post(`${API}${path}`).set('Authorization', people[who].bearer);
  const del = (who: Who, path: string) => http().delete(`${API}${path}`).set('Authorization', people[who].bearer);
  const own = (who: Who) => `/me/profiles/${people[who].profile}`;
  const setSwitch = (key: string, value: 'on' | 'off') => switches.set({ id: ceoId, role: 'ceo' }, key, value, 'testing the new app');
  const noon = (days: number) => ({ date: new Date(Date.now() + days * 24 * HOUR + 5.5 * HOUR).toISOString().slice(0, 10), time: '12:00' });
  const vacancyPath = () => `${own('owner')}/vacancies/${vacancyId}`;
  const applied = async () => (await get('owner', `${vacancyPath()}/applied`).expect(200)).body;
  const match = async (who: Who) => (await get(who, `${own(who)}/matches`).expect(200)).body.matches[0];
  const applyTap = () => post('seeker', `${own('seeker')}/suitable-jobs/${vacancyId}/interest`);
  const secrets = () => new RegExp(`${shopName}|Secret Street|560011|${phone(1).slice(3)}|${phone(2).slice(3)}`);
  const permission = async (who: Who, name: string) => {
    const { permissions } = (await get(who, `${own(who)}/app-permissions`).expect(200)).body as { permissions: Array<{ permission: string; given: boolean; textHash: string }> };
    return permissions.find((row) => row.permission === name)!;
  };
  const say = async (who: Who, name: string, given: boolean) =>
    post(who, `${own(who)}/app-permissions/${name}`).send({ given, textHash: (await permission(who, name)).textHash }).expect(200);
  const jpeg = (() => {
    const [width, height] = [300, 400];
    const data = Buffer.alloc(width * height * 4, 255);
    for (let i = 0; i < width * height; i += 1) data.set([(i * 7) % 256, (i >> 4) % 256, (i * 3) % 256], i * 4);
    return Buffer.from(encode({ data, width, height }, 90).data);
  })();

  let utr = 0;
  async function payByBank(paymentId: string) {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    utr += 1;
    const credit = await app.get(PaymentService).recordManualBankCredit(
      { bankUtr: `78${stamp}${String(utr).padStart(2, '0')}`, amountPaise: payment.expectedAmountPaise ?? payment.amount, receivedAt: new Date().toISOString() }, ceoId,
    );
    await app.get(PaymentService).confirmPaymentWithBankCredit(paymentId, credit.id, ceoId);
  }

  async function signedIn(who: Who, n: number, profile: { kind: string; role: string; jobSeekerId?: string; businessId?: string }) {
    const tokens = app.get(CustomerTokenService);
    const account = await prisma.customerAccount.create({ data: { phone: phone(n), phoneVerifiedAt: new Date(), createdVia: 'phone' } });
    const session = await prisma.customerSession.create({
      data: { accountId: account.id, refreshTokenHash: tokens.hashRefreshToken(`blue-${stamp}-${n}`), signedInWith: 'phone', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    people[who] = {
      account: account.id, bearer: `Bearer ${tokens.signAccess(account.id, session.id).accessToken}`,
      profile: (await prisma.customerProfile.create({ data: { accountId: account.id, linkedVia: 'phone_match', ...profile } })).id,
    };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    prisma = app.get(PrismaService);
    switches = app.get(RuntimeSwitchService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    const staff = (code: string, role: string) => prisma.staff.create({ data: { code: `BL-${code}-${stamp}`, name: `Blue ${code}`, email: `bl-${code}-${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active' } });
    agentId = (await staff('CA', 'call_agent')).id;
    ceoId = (await staff('CEO', 'ceo')).id;
    tradeId = (await prisma.trade.create({
      data: { name: tradeName, nameKey: tradeKey(tradeName), salaryMinPaise: 1000000, salaryMaxPaise: 2500000, category: 'test', fresherMinPaise: 1000000, fresherMaxPaise: 1500000 },
    })).id;
    // Just signed up in the app: no permission given, nothing paid, no photo, no ID.
    seekerId = (await prisma.jobSeeker.create({
      data: {
        code: `JS-BL${stamp}`, name: fullName, phone: phone(1), phoneVerified: true, status: 'lead', city: 'Bengaluru', minSalary: 1500000, maxSalary: 2000000, guaranteeFloorPaise: 1500000,
        salaryPeriod: 'monthly', preferredCallWindowStart: '00:00', preferredCallWindowEnd: '23:59', registeredByStaffId: agentId, assignedStaffId: agentId, locality: 'Home Area', shiftPreference: 'any',
        dateOfBirth: new Date('1995-03-01'), latitude: 12.93, longitude: 77.58, travelDistanceKm: 5,
        trades: { create: [{ trade: tradeName, yearsExperience: 3, isPrimary: true }] }, languages: { create: [{ language: 'Kannada', speaks: true }] },
      },
    })).id;
    businessId = (await prisma.business.create({
      data: { code: `BZ-BL${stamp}`, name: shopName, phone: phone(2), ownerName: 'Owner', accountAgentId: agentId, verificationStatus: 'lead', locality: 'Jayanagar', address: '1 Secret Street', employeeCountBand: '1-10' },
    })).id;
    vacancyId = (await prisma.vacancy.create({
      data: {
        code: `VC-BL${stamp}`, businessId, tradeSkill: tradeName, status: 'open', capturedByStaffId: agentId, locality: 'Jayanagar',
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: 12.931, longitude: 77.581,
      },
    })).id;
    await signedIn('seeker', 1, { kind: 'job_seeker', role: 'self', jobSeekerId: seekerId });
    await signedIn('owner', 2, { kind: 'business', role: 'owner', businessId });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    const accounts = Object.values(people).map((p) => p.account);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    const interviews = (await prisma.interview.findMany({ where: { businessId }, select: { id: true } })).map((i) => i.id);
    const placements = (await prisma.placement.findMany({ where: { businessId }, select: { id: true } })).map((p) => p.id);
    const ids = [seekerId, businessId, vacancyId, ...interviews, ...placements];
    await prisma.complaint.deleteMany({ where: { loggedByStaffId: { in: accounts.map((id) => `customer:${id}`) } } });
    await prisma.callRecord.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.customerOtpAttempt.deleteMany({ where: { accountId: { in: accounts } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accounts } } });
    await prisma.appPermissionRecord.deleteMany({ where: { accountId: { in: accounts } } });
    await prisma.appMeeting.deleteMany({ where: { businessId } });
    await prisma.appPosition.deleteMany({ where: { businessId } });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.followUpTask.deleteMany({ where: { OR: [{ subjectId: { in: ids } }, { relatedId: { in: ids } }] } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ relatedId: { in: ids } }, { subjectId: { in: [...ids, ...accounts] } }] } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: { startsWith: `78${stamp}` } } });
    await prisma.payment.deleteMany({ where: { OR: [{ businessId }, { jobSeekerId: seekerId }] } });
    await prisma.placement.deleteMany({ where: { businessId } });
    await prisma.interview.deleteMany({ where: { businessId } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId } });
    await prisma.businessAgreement.deleteMany({ where: { businessId } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: seekerId } });
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.trade.deleteMany({ where: { id: tradeId } });
    await prisma.staff.deleteMany({ where: { id: { in: [agentId, ceoId] } } }).catch(() => undefined);
    await app.close();
  });

  it('everything is off by default: config says so, every route answers 404 FEATURE_OFF and nothing is written', async () => {
    await setSwitch(APP_JOBS_AND_PEOPLE_SWITCH, 'on');
    await setSwitch(MEETINGS, 'on');
    expect((await http().get(`${API}/config`).expect(200)).body).toMatchObject({
      payToApply: false, blurredPhotos: false, stagedPermissions: false, appTerms: false, appCalls: false, appRequests: false,
    });
    const me = own('seeker');
    const shop = own('owner');
    const routes: Array<[Who, 'get' | 'post' | 'delete', string]> = [
      ['seeker', 'get', `${me}/apply-status`], ['seeker', 'get', `${me}/apply-terms`], ['seeker', 'post', `${me}/apply-fee`], ['seeker', 'post', `${me}/id-check/selfie`],
      ['seeker', 'post', `${me}/id-check/aadhaar-qr`], ['seeker', 'post', `${me}/id-check/other-id/capture-nonce`], ['seeker', 'post', `${me}/id-check/other-id`],
      ['seeker', 'get', `${me}/applications`], ['seeker', 'delete', `${me}/applications/${vacancyId}`], ['seeker', 'get', `${me}/home-counts`], ['owner', 'get', `${shop}/home-counts`],
      ['owner', 'get', `${vacancyPath()}/applied`], ['owner', 'get', `${vacancyPath()}/suitable-people/x`], ['owner', 'post', `${vacancyPath()}/suitable-people/x/no`], ['owner', 'delete', `${vacancyPath()}/suitable-people/x/no`],
      ['seeker', 'post', `${me}/suitable-jobs/${vacancyId}/no`], ['seeker', 'delete', `${me}/suitable-jobs/${vacancyId}/no`],
      ['seeker', 'get', `${me}/photo`], ['seeker', 'post', `${me}/photo`], ['seeker', 'delete', `${me}/photo`],
      ['seeker', 'get', '/me/app-permissions/account'], ['seeker', 'post', '/me/app-permissions/account'], ['seeker', 'get', `${me}/app-permissions`], ['seeker', 'post', `${me}/app-permissions/calls`],
      ['seeker', 'get', '/app-legal/app_data_notice'], ['owner', 'get', `${shop}/app-legal`], ['owner', 'post', `${shop}/app-legal/agreement`],
      ['seeker', 'get', `${me}/meetings/x/call`], ['seeker', 'post', `${me}/meetings/x/call`], ['seeker', 'post', `${me}/meetings/x/free-times`],
      ['seeker', 'get', `${me}/complaints`], ['seeker', 'post', `${me}/complaints`], ['seeker', 'post', `${me}/complaints/x/say`], ['seeker', 'get', `${me}/money-back`], ['seeker', 'post', `${me}/money-back`],
      ['seeker', 'post', `${me}/not-me`], ['owner', 'post', `${shop}/workers/x/joined`],
    ];
    for (const [who, verb, path] of routes) {
      const answer = await (verb === 'get' ? get(who, path) : verb === 'post' ? post(who, path).send({}) : del(who, path));
      expect([verb, path, answer.status, answer.body.code]).toEqual([verb, path, 404, 'FEATURE_OFF']);
    }
    expect(await prisma.appPermissionRecord.count({ where: { accountId: people.seeker.account } })).toBe(0);
    expect(await prisma.consent.count({ where: { subjectId: { in: [seekerId, businessId] } } })).toBe(0);
  });

  it('permissions, one at a time: the one from the number page comes along, and with the profile one a new person is "consented"', async () => {
    await setSwitch(APP_STAGED_PERMISSIONS_SWITCH, 'on');
    const before = (await get('seeker', '/me/app-permissions/account').expect(200)).body;
    expect(before).toMatchObject({ given: false, jobSeeker: { language: 'en', textHash: expect.any(String) } });
    expect((await post('seeker', '/me/app-permissions/account').send({ given: true, textHash: 'old' }).expect(409)).body.code).toBe('TEXT_CHANGED');
    await post('seeker', '/me/app-permissions/account').send({ given: true, textHash: before.jobSeeker.textHash }).expect(200);
    expect(await prisma.consent.count({ where: { subjectId: seekerId } })).toBe(0);

    expect(await permission('seeker', 'account')).toMatchObject({ given: true });
    expect(await permission('seeker', 'profile')).toMatchObject({ given: false });
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).status).toBe('lead');
    const hindi = (await get('seeker', `${own('seeker')}/app-permissions?lang=hi`).expect(200)).body.permissions.find((p: { permission: string }) => p.permission === 'profile');
    expect(hindi.language).toBe('hi');
    await post('seeker', `${own('seeker')}/app-permissions/profile`).send({ given: true, textHash: hindi.textHash }).expect(200);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).status).toBe('consented');
    const kept = await prisma.appPermissionRecord.findFirstOrThrow({ where: { subjectId: seekerId, permission: 'profile' } });
    expect(kept).toMatchObject({ given: true, language: 'hi', wordsHash: hindi.textHash, words: expect.stringContaining(hindi.title) });
    await post('seeker', `${own('owner')}/app-permissions/profile`).send({ given: true, textHash: hindi.textHash }).expect(404);
  });

  it('"Record calls" is only about calls in the app: off or never given, staff can call as before', async () => {
    await prisma.staff.update({ where: { id: agentId }, data: { callRoutingPhone: encryptCallRoutingPhone('+919811100001') } });
    const token = app.get(JwtService).sign({ sub: agentId, email: `bl-CA-${stamp}@laboura.local`, role: 'call_agent', code: `BL-CA-${stamp}` });
    const staff = (path: string, body: object) => http().post(path).set('Authorization', `Bearer ${token}`).send(body);
    await staff('/attendance/login', {}).expect(201);
    await staff('/attendance/status', { status: 'available' }).expect(201);
    const allowed = async () => {
      const answer = await staff('/calls', { subjectType: 'job_seeker', subjectId: seekerId, purpose: 'general' });
      expect([answer.status, answer.body.message ?? null]).toEqual([201, null]);
      await prisma.callRecord.delete({ where: { id: answer.body.callRecordId } });
    };
    await say('seeker', 'calls', true);
    await allowed();
    await say('seeker', 'calls', false);
    expect(await permission('seeker', 'calls')).toMatchObject({ given: false, answered: true });
    // The purpose the staff software reads was never touched: no row, so nobody reads a refusal into it.
    expect(await prisma.consent.count({ where: { subjectId: seekerId, purpose: 'call_recording' } })).toBe(0);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).status).toBe('consented');
    await allowed();

    // The same for someone who agreed to recorded calls on a staff link.
    const link = await prisma.consent.create({
      data: { subjectType: 'job_seeker', subjectId: seekerId, purpose: 'call_recording', granted: true, grantedAt: new Date(), noticeVersion: 'test', language: 'en', method: 'sms_link' },
    });
    await say('seeker', 'calls', true);
    await say('seeker', 'calls', false);
    expect(await prisma.consent.findUniqueOrThrow({ where: { id: link.id } })).toMatchObject({ granted: true, withdrawnAt: null });
    expect((await get('seeker', `${own('seeker')}/app-permissions`).expect(200)).body.teamCallsRecorded).toBe(true);
    await allowed();
    await prisma.consent.delete({ where: { id: link.id } });
  });

  it('all jobs: search, filters, counts and one job, without the name or place of a shop', async () => {
    const list = (await get('seeker', `${own('seeker')}/open-jobs?q=${encodeURIComponent(tradeName)}&maxKm=5&sort=pay`).expect(200)).body;
    expect(list).toMatchObject({ total: 1, page: 1, jobs: [{ id: vacancyId, trade: tradeName, area: 'Jayanagar', mine: true, fits: true, held: false, parts: expect.any(Object), matchPercent: expect.any(Number) }] });
    expect(list.works).toEqual([expect.objectContaining({ trade: tradeName, jobs: 1 })]);
    expect((await get('seeker', `${own('seeker')}/open-jobs?q=${encodeURIComponent(tradeName)}&minPayPaise=1900000`).expect(200)).body.total).toBe(0);
    expect((await get('seeker', `${own('seeker')}/open-jobs?sort=best`).expect(400)).body.field).toBe('sort');
    const one = (await get('seeker', `${own('seeker')}/open-jobs/${vacancyId}`).expect(200)).body;
    const shop = (await get('seeker', `${own('seeker')}/open-jobs/${vacancyId}/business`).expect(200)).body;
    // Not checked yet: nothing about the shop that reads as checked.
    expect(shop).toMatchObject({ checked: false, checks: null, staffBand: null, jobsHere: [{ id: vacancyId }] });
    await prisma.business.update({ where: { id: businessId }, data: { appCheckStatus: 'passed' } });
    expect((await get('seeker', `${own('seeker')}/open-jobs/${vacancyId}/business`).expect(200)).body).toMatchObject({ checked: true, checks: { realPlace: true }, staffBand: '1-10' });
    const near = (await post('seeker', '/me/open-jobs/summary').send({ latitude: 12.93, longitude: 77.58 }).expect(200)).body;
    expect(near.works.find((w: { trade: string }) => w.trade === tradeName)).toMatchObject({ jobs: 1, withinKm: { 2: 1 }, pays: [{ paise: 1800000, jobs: 1 }] });
    expect(JSON.stringify([list, one, shop, near])).not.toMatch(secrets());
    await get('seeker', `${own('seeker')}/open-jobs/nothing`).expect(404);
  });

  it('a business that takes its permission back is out of every list, and back again when it gives it', async () => {
    const jobs = async () => (await get('seeker', `${own('seeker')}/open-jobs?q=${encodeURIComponent(tradeName)}`).expect(200)).body.total;
    await say('owner', 'account', true);
    await say('owner', 'profile', true);
    expect(await jobs()).toBe(1);
    await say('owner', 'profile', false);
    expect(await jobs()).toBe(0);
    expect((await get('seeker', `${own('seeker')}/suitable-jobs`).expect(200)).body.total).toBe(0);
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancyId } })).status).toBe('open');
    await say('owner', 'profile', true);
    expect(await jobs()).toBe(1);
  });

  it('applying asks for the fee first, in full, and keeps the tap; the business does not see it yet', async () => {
    await setSwitch(APP_PAY_TO_APPLY_SWITCH, 'on');
    await setSwitch(PAYMENTS, 'on');
    expect((await applyTap().expect(409)).body).toMatchObject({ code: 'PAY_FIRST', missing: ['payment', 'id_check'], held: true });
    await applyTap().expect(409);
    expect(await prisma.appHeldApplication.count({ where: { jobSeekerId: seekerId } })).toBe(1);
    expect(await prisma.matchInterest.count({ where: { jobSeekerId: seekerId, seekerSaidAt: { not: null } } })).toBe(0);
    expect((await applied()).counts).toEqual({ applied: 0, suit: 1 });
    expect((await get('seeker', `${own('seeker')}/applications`).expect(200)).body).toMatchObject({ counts: { all: 1, held: 1 }, applications: [{ jobId: vacancyId, stage: 'held', canTakeBack: true, job: { trade: tradeName } }] });
    // Taken back and tapped again: kept again.
    await del('seeker', `${own('seeker')}/applications/${vacancyId}`).expect(200);
    expect((await get('seeker', `${own('seeker')}/home-counts`).expect(200)).body.applications.all).toBe(0);
    await applyTap().expect(409);
    expect((await get('seeker', `${own('seeker')}/apply-status`).expect(200)).body).toMatchObject({
      ready: false, missing: ['permissions', 'selfie', 'payment', 'id_check'], missingPermissions: ['id_check'], fee: { state: 'due', amountPaise: 49900, again: false }, heldApplications: 1,
    });
  });

  it('the app\'s own terms: a draft that says what is open, agreed word for word; the texts in use today are not touched', async () => {
    const today = await prisma.legalDocumentText.count({ where: { documentKey: { startsWith: 'app_' } } });
    await setSwitch(APP_BLUE_TERMS_SWITCH, 'on');
    for (const key of ['app_data_notice', 'app_job_seeker_terms', 'app_business_agreement']) {
      const text = (await http().get(`${API}/app-legal/${key}`).expect(200)).body;
      expect(text).toMatchObject({ key, version: '2.0', draft: true, language: 'en', hash: expect.any(String), openPlaces: expect.any(Array) });
      expect(text.sections.length).toBeGreaterThan(3);
      expect(JSON.stringify(text)).not.toMatch(/\{\{|undefined/);
    }
    await http().get(`${API}/app-legal/job_seeker_terms`).expect(404);

    const pay = (body: object) => post('seeker', `${own('seeker')}/apply-fee`).send(body);
    const terms = (await get('seeker', `${own('seeker')}/apply-terms`).expect(200)).body;
    expect(terms).toMatchObject({ amountPaise: 49900, offer: { works: [tradeName], withinKm: 5, payFromPaise: 1500000, days: 30 }, document: { key: 'app_job_seeker_terms', version: '2.0' } });
    const agree = { acceptTerms: true, textHash: terms.document.textHash };
    expect((await pay({ textHash: agree.textHash }).expect(400)).body.field).toBe('acceptTerms');
    expect((await pay(agree).expect(409)).body).toMatchObject({ code: 'PERMISSION_FIRST', missing: ['id_check'] });
    await say('seeker', 'id_check', true);
    expect((await pay(agree).expect(409)).body.code).toBe('SELFIE_FIRST');
    const selfie = (source: string) => post('seeker', `${own('seeker')}/id-check/selfie`).field('captureSource', source).attach('photo', jpeg, { filename: 'me.jpg', contentType: 'image/jpeg' });
    await selfie('gallery').expect(400);
    expect((await selfie('live_camera').expect(200)).body.missing).toEqual(['payment', 'id_check']);
    expect((await pay({ ...agree, textHash: 'older' }).expect(409)).body.code).toBe('TEXT_CHANGED');
    expect(await prisma.payment.count({ where: { jobSeekerId: seekerId } })).toBe(0);

    const asked = (await pay(agree).expect(200)).body;
    expect(asked).toMatchObject({ amountPaise: 49900, state: 'pending', payPageToken: expect.any(String) });
    expect((await pay(agree).expect(200)).body.paymentId).toBe(asked.paymentId);
    expect(await prisma.payment.findMany({ where: { jobSeekerId: seekerId } })).toEqual([expect.objectContaining({ type: 'activation', status: 'pending', amount: 49900 })]);
    const acceptance = await prisma.legalAcceptance.findFirstOrThrow({ where: { subjectId: seekerId } });
    expect(acceptance).toMatchObject({ documentKey: 'app_job_seeker_terms', version: '2.0', textHash: agree.textHash, proofMethod: 'app_session' });
    expect(await prisma.legalDocumentText.count({ where: { documentKey: { startsWith: 'app_' } } })).toBeGreaterThanOrEqual(Math.max(1, today));

    await payByBank(asked.paymentId);
    expect((await applyTap().expect(409)).body).toMatchObject({ code: 'ID_FIRST', missing: ['id_check'] });
    expect((await pay(agree).expect(409)).body).toMatchObject({ code: 'NOT_ALLOWED', why: 'paid' });
  });

  it('with the ID passed the kept application goes out by itself, once', async () => {
    await prisma.identityVerification.create({ data: { jobSeekerId: seekerId, method: 'aadhaar_qr', vendor: 'test', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'active', guaranteeStartsAt: new Date() } });
    await app.get(AppMeetingService).sweep();
    expect(await prisma.appHeldApplication.findMany({ where: { jobSeekerId: seekerId } })).toEqual([expect.objectContaining({ status: 'sent' })]);
    expect((await get('seeker', `${own('seeker')}/apply-status`).expect(200)).body).toMatchObject({ ready: true, missing: [], fee: { state: 'paid' }, heldApplications: 0 });
    expect((await get('seeker', `${own('seeker')}/applications`).expect(200)).body.applications).toEqual([expect.objectContaining({ stage: 'sent', canTakeBack: true })]);
    expect(await applied()).toMatchObject({ counts: { applied: 1, suit: 0 }, people: [{ firstName: 'Ravi', verified: true, wantedPayPaise: expect.any(Number), appliedAt: expect.any(String), picked: false }] });
    expect((await get('owner', `${own('owner')}/home-counts`).expect(200)).body).toMatchObject({ kind: 'business', openVacancies: 1, applied: 1 });
  });

  let ref = '';
  it('"No, not this one" hides the two from each other until Undo, and is no hit', async () => {
    ref = (await applied()).people[0].ref;
    const no = `${vacancyPath()}/suitable-people/${ref}/no`;
    expect((await post('owner', no).expect(200)).body).toEqual({ no: true });
    expect((await applied()).people).toEqual([]);
    expect((await del('owner', no).expect(200)).body).toEqual({ no: false });
    expect((await applied()).people).toHaveLength(1);
    expect((await get('owner', `${vacancyPath()}/suitable-people?applied=no`).expect(200)).body.people).toEqual([]);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).hitCount).toBe(0);
  });

  it('the photo is blurred until the business paid for this person, and a full name never leaves before', async () => {
    await setSwitch(APP_BLURRED_PHOTOS_SWITCH, 'on');
    // Agreed in the app and added no photo: none is shown, and never the selfie of the ID check.
    await app.get(AppMeetingService).sweep();
    expect((await applied()).people[0].photoBlurredUrl).toBeNull();
    await post('seeker', `${own('seeker')}/photo`).attach('photo', Buffer.from('not a photo'), { filename: 'x.jpg', contentType: 'image/jpeg' }).expect(400);
    await post('seeker', `${own('seeker')}/photo`).attach('photo', jpeg, { filename: 'me.jpg', contentType: 'image/jpeg' }).expect(200);
    const row = await prisma.appProfilePhoto.findUniqueOrThrow({ where: { jobSeekerId: seekerId } });
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
    const clear = new RegExp(`${row.photoPath}|${seeker.photoStoragePath}|Wholename`);
    const seen = [await applied(), (await get('owner', `${vacancyPath()}/suitable-people/${ref}`).expect(200)).body];
    expect(seen[0].people[0].photoBlurredUrl).toContain(row.blurredPath!);
    expect(seen[1].photoBlurredUrl).toContain(row.blurredPath!);

    // Signing in the app makes the signed record every rule asks for.
    const pick = () => post('owner', `${vacancyPath()}/matches/${ref}/meeting`).send({ plan: 'single', times: [noon(3), noon(4)] });
    await setSwitch(CHECK, 'off');
    expect((await pick().expect(409)).body.code).toBe('AGREEMENT_NEEDED');
    const { hash } = (await http().get(`${API}/app-legal/app_business_agreement`).expect(200)).body;
    const sign = (body: object) => post('owner', `${own('owner')}/app-legal/agreement`).send({ agree: true, keepDetailsSafe: true, textHash: hash, ...body });
    expect((await sign({ keepDetailsSafe: false }).expect(400)).body.field).toBe('keepDetailsSafe');
    expect((await sign({}).expect(200)).body).toMatchObject({ signed: true, alreadySigned: false, version: '2.0' });
    expect((await sign({}).expect(200)).body.alreadySigned).toBe(true);
    expect(await prisma.businessAgreement.findMany({ where: { businessId } })).toEqual([expect.objectContaining({ version: '2.0', termsHash: hash, proofMethod: 'app_session' })]);
    expect((await get('owner', `${own('owner')}/app-legal`).expect(200)).body).toMatchObject({ needed: false, acceptedVersion: '2.0' });

    // Picking an applicant is the business's yes; the whole fee comes first.
    const started = (await pick().expect(200)).body;
    expect(started).toMatchObject({ state: 'waiting_payment', payment: { amountPaise: 58882 } });
    const waiting = await match('owner');
    expect(waiting.person).toMatchObject({ photoUrl: null, fullName: null });
    expect(JSON.stringify([...seen, started, waiting])).not.toMatch(clear);
    expect(JSON.stringify([...seen, started, waiting])).not.toMatch(secrets());

    await payByBank(started.payment.id);
    const paid = await match('owner');
    expect(paid.person.photoUrl).toContain(row.photoPath!);
    expect(paid.person.fullName).toBe(fullName);
    expect(JSON.stringify(paid)).not.toMatch(new RegExp(phone(1).slice(3)));
    // He sees that he was accepted, not who the business is.
    const his = (await get('seeker', `${own('seeker')}/applications`).expect(200)).body;
    expect(his.applications[0]).toMatchObject({ stage: 'accepted', canTakeBack: false, meetingId: started.meetingId });
    expect(JSON.stringify([his, await match('seeker')])).not.toMatch(secrets());
  });

  it('he takes the profile permission back: his photo closes at once for the business that paid', async () => {
    await say('seeker', 'profile', false);
    expect(await prisma.consent.count({ where: { subjectId: seekerId, purpose: 'profile_sharing', withdrawnAt: null } })).toBe(0);
    expect((await match('owner'))?.person.photoUrl ?? null).toBeNull();
    await say('seeker', 'profile', true);
    expect((await match('owner')).person.photoUrl).toEqual(expect.any(String));
  });

  let meetingId = '';
  it('no time suits: he says when he is free, and one time out of it is fixed at once', async () => {
    await setSwitch(APP_REQUESTS_SWITCH, 'on');
    meetingId = (await match('seeker')).meeting.id;
    const mine = `${own('seeker')}/meetings/${meetingId}`;
    await post('seeker', `${mine}/free-times`).send({ freeTimes: [{ date: noon(3).date, part: 'night' }] }).expect(400);
    await post('seeker', `${mine}/free-times`).send({ freeTimes: [{ date: noon(5).date, part: 'afternoon' }] }).expect(200);
    expect((await match('owner')).meeting).toMatchObject({ state: 'needs_times', freeTimes: [{ date: noon(5).date, part: 'afternoon', from: '12:00' }] });
    expect((await post('owner', `${own('owner')}/meetings/${meetingId}/times`).send({ times: [noon(5)] }).expect(200)).body).toMatchObject({ booked: true });
    const his = await match('seeker');
    expect(his).toMatchObject({ meeting: { state: 'booked' }, business: { name: shopName } });
    expect((await get('seeker', `${own('seeker')}/applications`).expect(200)).body.applications[0]).toMatchObject({ stage: 'booked', startsAt: his.meeting.startsAt });
  });

  it('a call through Laboura: the team calls both today; a company that can join two people gets both numbers, the answer never', async () => {
    await setSwitch(APP_CALLS_SWITCH, 'on');
    const call = (who: Who) => `${own(who)}/meetings/${meetingId}/call`;
    const telephony = app.get<TelephonyProvider>(TELEPHONY_PROVIDER);
    const saved = { supports: telephony.supportsThreeWayCalls, start: telephony.initiateThreeWayCall };
    // The company in use today cannot join two people (the one for tests can).
    Object.assign(telephony, { supportsThreeWayCalls: () => false });
    expect((await get('seeker', call('seeker')).expect(200)).body).toEqual({ canCall: true, way: 'team_calls_both' });
    expect((await post('seeker', call('seeker')).expect(200)).body).toEqual({ way: 'team_calls_both', placed: false, recorded: false });
    await post('seeker', call('seeker')).expect(200);
    const asked = await prisma.customerCallbackRequest.findMany({ where: { accountId: people.seeker.account, topic: 'app_call' } });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.note).not.toMatch(/\d{10}|Ravi|Hidden Shop/);

    let calls = 0;
    const joined = jest.fn().mockImplementation(async () => ({ callId: `joined-${stamp}-${(calls += 1)}`, status: 'initiated' }));
    Object.assign(telephony, { supportsThreeWayCalls: () => true, initiateThreeWayCall: joined });
    try {
      const answer = (await post('owner', call('owner')).expect(200)).body;
      // Only recorded when both said yes in the app. He said no.
      expect(answer).toEqual({ way: 'joined_call', placed: true, recorded: false });
      expect(joined).toHaveBeenCalledWith(expect.objectContaining({ recordCall: false }));
      await say('seeker', 'calls', true);
      await say('owner', 'calls', true);
      expect((await post('owner', call('owner')).expect(200)).body.recorded).toBe(true);
      expect(joined).toHaveBeenLastCalledWith(expect.objectContaining({ recordCall: true, announcement: expect.any(String) }));
    } finally {
      Object.assign(telephony, { supportsThreeWayCalls: saved.supports, initiateThreeWayCall: saved.start });
    }
    for (let i = 0; i < 3; i += 1) await post('owner', call('owner')).expect(200);
    expect((await post('owner', call('owner')).expect(429)).body.code).toBe('LIMIT_REACHED');
  });

  it('"It did not happen" goes to staff and counts against nobody', async () => {
    const { interviewId } = await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } });
    const answer = () => post('owner', `${own('owner')}/meetings/${meetingId}/answer`).send({ answer: 'did_not_happen' });
    await answer().expect(400);
    await prisma.interview.update({ where: { id: interviewId! }, data: { slotStartsAt: new Date(Date.now() - 2 * HOUR), slotEndsAt: new Date(Date.now() - HOUR) } });
    await answer().expect(200);
    expect(await prisma.reviewFlag.count({ where: { kind: 'interview_result_mismatch', subjectId: interviewId!, status: 'open' } })).toBe(1);
    expect(await prisma.interview.findUniqueOrThrow({ where: { id: interviewId! } })).toMatchObject({ status: 'confirmed', result: null });
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).hitCount).toBe(0);
    expect((await post('owner', `${own('owner')}/meetings/${meetingId}/call`).expect(409)).body.code).toBe('NOT_ALLOWED');
  });

  it('a complaint lands on the team\'s complaints page; the person reads only where it stands', async () => {
    const path = `${own('seeker')}/complaints`;
    expect((await get('seeker', path).expect(200)).body).toMatchObject({ complaints: [], topics: expect.arrayContaining([{ topic: 'unsafe', label: 'I feel unsafe', urgent: true }]) });
    const say1 = (body: object) => post('seeker', path).send(body);
    expect((await say1({ topic: 'money_asked', text: 'Short' }).expect(400)).body.field).toBe('text');
    expect((await say1({ topic: 'money_asked', text: 'Call me on 98765 43210 please' }).expect(400)).body.field).toBe('text');
    const sent = (await say1({ topic: 'money_asked', text: 'A man at the shop asked me for 500 rupees' }).expect(201)).body;
    expect(sent).toMatchObject({ state: 'sent', topic: 'Someone asked me for money', text: 'A man at the shop asked me for 500 rupees', number: expect.any(String), canAdd: true, canSaySolved: false });
    const row = await prisma.complaint.findUniqueOrThrow({ where: { id: sent.id } });
    expect(row).toMatchObject({ category: 'money_taken', complainantId: seekerId, customerProfileId: people.seeker.profile });
    await post('seeker', `${path}/${sent.id}/say`).send({ says: 'solved' }).expect(409);
    await post('seeker', `${path}/${sent.id}/say`).send({ says: 'more', text: 'It was in the evening' }).expect(200);
    await prisma.complaint.update({ where: { id: sent.id }, data: { status: 'resolved', resolvedAt: new Date(), outcome: 'Private staff words' } });
    const answered = (await get('seeker', path).expect(200)).body;
    expect(answered.complaints[0]).toMatchObject({ state: 'answered', canSaySolved: true, canSayNotSolved: true });
    expect(JSON.stringify(answered)).not.toContain('Private staff words');
    expect((await post('seeker', `${path}/${sent.id}/say`).send({ says: 'not_solved', text: 'He asked me again' }).expect(200)).body.canAdd).toBe(true);
    // Another profile's complaint is not there.
    await post('owner', `${own('owner')}/complaints/${sent.id}/say`).send({ says: 'more', text: 'Mine now' }).expect(404);
  });

  it('money back only when the 30 days say so, and once; "This is not me" unlinks nothing', async () => {
    const path = `${own('seeker')}/money-back`;
    expect((await get('seeker', path).expect(200)).body).toMatchObject({ canAsk: false, amountPaise: 49900 });
    expect((await post('seeker', path).expect(409)).body.code).toBe('NOT_ALLOWED');
    expect((await post('seeker', `${own('seeker')}/not-me`).expect(200)).body).toEqual({ asked: true, alreadyAsked: false });
    expect((await post('seeker', `${own('seeker')}/not-me`).expect(200)).body).toEqual({ asked: true, alreadyAsked: true });
    expect(await prisma.customerCallbackRequest.count({ where: { accountId: people.seeker.account, topic: 'not_me' } })).toBe(1);
    expect(await prisma.customerProfile.findUniqueOrThrow({ where: { id: people.seeker.profile } })).toMatchObject({ jobSeekerId: seekerId, status: 'active' });
    await get('seeker', `${own('seeker')}/open-jobs`).expect(200);
  });

  it('"The person joined" is kept and put on the call list; staff still confirm the joining', async () => {
    const { interviewId } = await prisma.appMeeting.findUniqueOrThrow({ where: { id: meetingId } });
    const placement = await prisma.placement.create({
      data: {
        code: `PL-BL${stamp}`, city: 'Bengaluru', jobSeekerId: seekerId, businessId, vacancyId, interviewId: interviewId!, agreedSalary: 1700000, joiningDate: new Date(), status: 'confirmed',
        placementFee: 255000, gstAmount: 45900,
      },
    });
    const path = `${own('owner')}/workers/${placement.id}/joined`;
    await post('owner', path).send({ joinedOn: noon(1).date }).expect(400);
    expect((await post('owner', path).send({ joinedOn: noon(0).date }).expect(200)).body).toEqual({ placementId: placement.id, saidJoinedOn: noon(0).date, confirmed: false });
    await post('owner', path).send({ joinedOn: noon(0).date }).expect(200);
    expect(await prisma.customerCallbackRequest.count({ where: { accountId: people.owner.account, topic: 'person_joined' } })).toBe(1);
    expect(await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).toMatchObject({ status: 'confirmed', joinedDate: null });
    await post('seeker', path).send({ joinedOn: noon(0).date }).expect(404);
    await prisma.placement.delete({ where: { id: placement.id } });
  });

  it('an invitation: a business may pick someone who did not apply; he hears of it once it is paid and may say no, with a reason', async () => {
    const other = await prisma.vacancy.create({
      data: {
        code: `VD-BL${stamp}`, businessId, tradeSkill: tradeName, status: 'open', capturedByStaffId: agentId, locality: 'Jayanagar',
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: 12.931, longitude: 77.581,
      },
    });
    const shop = `${own('owner')}/vacancies/${other.id}`;
    const person = (await get('owner', `${shop}/suitable-people`).expect(200)).body.people[0];
    expect(person).toMatchObject({ appliedAt: null, photoBlurredUrl: expect.any(String) });
    const started = (await post('owner', `${shop}/matches/${person.ref}/meeting`).send({ plan: 'single', times: [noon(6)] }).expect(200)).body;
    const his = async () => (await get('seeker', `${own('seeker')}/matches`).expect(200)).body.matches.find((m: { vacancyId: string }) => m.vacancyId === other.id);
    expect(await his()).toBeUndefined();
    await payByBank(started.payment.id);
    expect(await his()).toMatchObject({ invited: true, business: null, meeting: { state: 'waiting_seeker' } });
    await post('seeker', `${own('seeker')}/meetings/${started.meetingId}/decline`).send({ reason: 'because' }).expect(400);
    await post('seeker', `${own('seeker')}/meetings/${started.meetingId}/decline`).send({ reason: 'too_far' }).expect(200);
    expect(await prisma.appMeeting.findUniqueOrThrow({ where: { id: started.meetingId } })).toMatchObject({ status: 'declined', declineReason: 'too_far' });
    const theirs = (await get('owner', `${own('owner')}/matches`).expect(200)).body.matches.find((m: { vacancyId: string }) => m.vacancyId === other.id);
    expect(JSON.stringify(theirs ?? {})).not.toMatch(/too_far|Wholename/);
    expect(theirs?.person.photoUrl ?? null).toBeNull();
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).hitCount).toBe(0);
  });

  it('anonymising him deletes the app photo files and his kept applications', async () => {
    const row = await prisma.appProfilePhoto.findUniqueOrThrow({ where: { jobSeekerId: seekerId } });
    expect(sharedCandidatePhotoStorage.has(row.photoPath!)).toBe(true);
    await app.get(AnonymisationService).anonymise('job_seeker', seekerId, 'test', ceoId);
    expect(sharedCandidatePhotoStorage.has(row.photoPath!)).toBe(false);
    expect(sharedCandidatePhotoStorage.has(row.blurredPath!)).toBe(false);
    expect(await prisma.appProfilePhoto.count({ where: { jobSeekerId: seekerId } })).toBe(0);
    expect(await prisma.appHeldApplication.count({ where: { jobSeekerId: seekerId } })).toBe(0);
  });
});
