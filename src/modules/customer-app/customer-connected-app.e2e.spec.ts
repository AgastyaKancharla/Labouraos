import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { LIVE_CARD_JPEG } from '../../test-support/id-card-upload';
import { AadhaarQrService } from '../aadhaar-qr/aadhaar-qr.service';
import { buildSecureQr, testSigner } from '../aadhaar-qr/testing/secure-qr.fixtures';
import { CustomerPinService } from '../customer-account/customer-pin.service';
import { SignupTrackerService } from '../signup-tracker/signup-tracker.service';
import { tradeKey } from '../vacancy/matching.service';
import { ASK_SIGNED_UP } from '../vacancy/mutual-interest-task';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

jest.setTimeout(240000);

const API = '/customer-api/v1';
const SWITCH = 'app_jobs_and_people';
/** What the app sends where a step names a code request and the link opened without a code (customer/src/verify/stepsApi.ts). */
const PAGE_PASS = 'page-pass';
/** The settings of the live server that decide how the app signs people up (deploy/lightsail/settings.live.env). */
const LIVE_SETTINGS: Record<string, string | undefined> = {
  CUSTOMER_SIGNIN_MODE: 'pin',
  NO_CODE_PROOF: 'on',
  NO_CODE_GATES: undefined,
  NUMBER_CHECK: 'off',
  BUSINESS_QUICK_ONBOARDING: 'on',
};

/**
 * The connected customer app (branch redesign/app-v2) end to end, under the live server's settings: number and PIN, no code
 * anywhere. Every request below is the one the app makes, in its order and with its body (customer/src/api/live.ts, v3b.ts,
 * interest.ts and customer/src/verify/stepsApi.ts): when a field is renamed on one side only, this fails.
 *
 * Done by the test in place of a person or a bank, never through the app: the ₹499 payments being confirmed, and staff
 * approving the business. The Aadhaar QR is signed with a test key.
 */
describe('The connected customer app: three sign-ups from the PIN to Home', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const saved: Record<string, string | undefined> = {};
  const signer = testSigner();
  const stamp = Date.now();
  const tail = String(stamp).slice(-7);
  const trade = `Appjob ${tail}`;
  const shop = `App Meals ${tail}`;
  const phones: string[] = [];
  const staffIds: string[] = [];
  let seq = 0;
  let agent = { id: '', code: '', role: 'call_agent' };
  let ceoId = '';

  type Phone = { digits: string; pin: string; installation: string; token: string };
  const http = () => request(app.getHttpServer());

  function newPhone(pin: string): Phone {
    seq += 1;
    const digits = `7${String((stamp + seq * 5003) % 1_000_000_000).padStart(9, '0')}`;
    phones.push(`+91${digits}`);
    return { digits, pin, installation: `connected-${stamp}-${seq}`, token: '' };
  }

  // ─── The app's calls ──────────────────────────────────────────────────

  const headers = (r: request.Test, p: Phone, signedIn = true) => {
    r.set('Accept', 'application/json').set('X-Laboura-Installation', p.installation);
    return signedIn ? r.set('Authorization', `Bearer ${p.token}`) : r;
  };
  const get = (p: Phone, path: string) => headers(http().get(`${API}${path}`), p);
  const post = (p: Phone, path: string, body: object = {}) => headers(http().post(`${API}${path}`), p).send(body);
  const device = (p: Phone) => ({ installationId: p.installation, platform: 'android', appVersion: '1.0.0' });

  /** A new number: what is next, the PIN twice, and the "Laboura may call me" tick on the account. */
  async function createPin(p: Phone) {
    const start = await headers(http().post(`${API}/auth/pin/start`), p, false).send({ phone: p.digits }).expect(200);
    expect(start.body.state).toBe('create_pin');
    const set = await headers(http().post(`${API}/auth/pin/set`), p, false)
      .send({ phone: p.digits, pin: p.pin, pinAgain: p.pin, device: device(p), language: 'en' }).expect(200);
    p.token = set.body.accessToken as string;
    expect(set.body.next).toBe('choose_role');
    await headers(http().patch(`${API}/me`), p).send({ contactMe: true }).expect(200);
    return set.body;
  }

  /** Sign out, then in again with the same PIN: the old session is dead and the profiles are there. */
  async function signOutAndIn(p: Phone, next: 'home' | 'choose_profile' = 'home') {
    const before = p.token;
    await post(p, '/auth/sign-out').expect(204);
    await get(p, '/me').expect(401);
    const start = await headers(http().post(`${API}/auth/pin/start`), p, false).send({ phone: p.digits }).expect(200);
    expect(start.body.state).toBe('enter_pin');
    const back = await headers(http().post(`${API}/auth/pin/verify`), p, false).send({ phone: p.digits, pin: p.pin, device: device(p) }).expect(200);
    p.token = back.body.accessToken as string;
    expect(p.token).not.toBe(before);
    expect(back.body.next).toBe(next);
    return (await get(p, '/me').expect(200)).body as { profiles: Array<{ id: string; kind: string; code: string }>; lastProfileId: string | null };
  }

  const startSignup = (p: Phone, kind: 'job_seeker' | 'business' | 'referral') => post(p, '/me/signups', { kind, source: 'organic' });
  const home = async (p: Phone, profileId: string) => (await get(p, `/me/profiles/${profileId}/home`).expect(200)).body;
  /** A date the forms take, counted from today, so this never goes out of date. */
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const noCode = { requestId: 'pin', code: '' };

  /** The step pages' link for this profile, opened without a code: its token and the pass the app sends back every time. */
  async function openSteps(p: Phone, profileId: string, purpose: string, statusPath: (token: string) => string) {
    const link = await post(p, `/me/profiles/${profileId}/links`, { purpose }).expect(201);
    const token = decodeURIComponent((link.body.url as string).split(/[?#]/)[0]!.split('/').filter(Boolean).pop()!);
    expect(token).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    const first = await http().get(statusPath(token)).expect(200);
    expect(first.body.pageGate).toMatchObject({ state: 'open', pass: expect.any(String) });
    const pass = first.body.pageGate.pass as string;
    const withPass = (r: request.Test) => r.set('x-page-pass', pass);
    return {
      token,
      first: first.body,
      status: async () => (await withPass(http().get(statusPath(token))).expect(200)).body,
      read: (path: string) => withPass(http().get(path)),
      send: (path: string, body: object) => withPass(http().post(path)).send(body),
      upload: (path: string, fields: Record<string, string>, photo: Buffer = LIVE_CARD_JPEG) => {
        const r = withPass(http().post(path));
        for (const [key, value] of Object.entries(fields)) r.field(key, value);
        return r.field('captureSource', 'live_camera').attach('photo', photo, { filename: 'photo.jpg', contentType: 'image/jpeg' });
      },
    };
  }

  const aadhaar = (name: string, last4: string) => buildSecureQr(signer, { name, last4, dob: '17-05-1995' });

  const jobSeekerBody = (name: string, extra: object = {}) => ({
    name,
    messageLanguage: 'en',
    bestTimeToCall: '09-21',
    dateOfBirth: '1995-05-17',
    gender: 'female',
    locality: 'Jayanagar',
    pincode: '560041',
    latitude: 12.93,
    longitude: 77.58,
    travelDistanceKm: 10,
    trades: [{ trade, yearsExperience: 2 }],
    availableFrom: inDays(1),
    lookingSince: inDays(-40),
    minSalary: 2500000,
    maxSalary: 3000000,
    salaryPeriod: 'monthly',
    shiftPreference: 'any',
    jobType: 'full_time',
    spokenLanguages: ['Kannada', 'English'],
    heardFrom: 'laboura_app',
    ...extra,
    otp: noCode,
  });

  const partnerBody = (name: string, p: Phone) => ({
    name, type: 'individual', individualRole: 'auto_driver', partnerBusinessType: null, partnerBusinessName: null,
    whatsappPhone: `+91${p.digits}`, language: 'en', locality: 'Jayanagar', pincode: '560041', heardFrom: 'laboura_app', otp: noCode,
  });

  const seeker = newPhone('4826');
  const owner = newPhone('5937');
  const partner = newPhone('6048');
  const ids = { seekerProfile: '', seekerCode: '', ownerProfile: '', ownerCode: '', partnerProfile: '', partnerCode: '', vacancyCode: '' };

  beforeAll(async () => {
    for (const [key, value] of Object.entries(LIVE_SETTINGS)) {
      saved[key] = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    // UIDAI's key signs real cards; the test signs its own.
    (app.get(AadhaarQrService) as unknown as { keys: unknown[] }).keys = [signer.trusted];
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: 'pin_new' } });
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    await prisma.trade.create({
      data: { name: trade, nameKey: tradeKey(trade), salaryMinPaise: 2500000, salaryMaxPaise: 3500000, category: 'test', fresherMinPaise: 2500000, fresherMaxPaise: 2800000 },
    });
    const made = await prisma.staff.create({
      data: { code: `CN-CA-${tail}`, name: 'Connected Agent', email: `cn-ca-${tail}@laboura.local`, passwordHash: 'hash', role: 'call_agent', status: 'active' },
    });
    const ceo = await prisma.staff.create({
      data: { code: `CN-CEO-${tail}`, name: 'Connected CEO', email: `cn-ceo-${tail}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' },
    });
    agent = { id: made.id, code: made.code, role: made.role };
    ceoId = ceo.id;
    staffIds.push(made.id, ceo.id);
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (!prisma) return;
    const [accounts, seekers, businesses, partners] = await Promise.all([
      prisma.customerAccount.findMany({ where: { phone: { in: phones } }, select: { id: true } }),
      prisma.jobSeeker.findMany({ where: { phone: { in: phones } }, select: { id: true } }),
      prisma.business.findMany({ where: { phone: { in: phones } }, select: { id: true } }),
      prisma.referral.findMany({ where: { phone: { in: phones } }, select: { id: true } }),
    ]);
    const accountIds = accounts.map((a) => a.id);
    const seekerIds = seekers.map((s) => s.id);
    const businessIds = businesses.map((b) => b.id);
    const partnerIds = partners.map((r) => r.id);
    const subjects = [...seekerIds, ...businessIds, ...partnerIds];
    const links = await prisma.publicLink.findMany({ where: { subjectId: { in: subjects } }, select: { id: true } });
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    await prisma.publicLinkPass.deleteMany({ where: { linkId: { in: links.map((l) => l.id) } } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.idCheckDetail.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.referralIdentityVerification.deleteMany({ where: { referralId: { in: partnerIds } } });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...subjects, ...accountIds] } } });
    await prisma.customerOtpAttempt.deleteMany({ where: { OR: [{ kind: 'pin_new' }, { accountId: { in: accountIds } }] } });
    await prisma.signupTracker.deleteMany({ where: { accountId: { in: accountIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [...staffIds, ...accountIds.map((id) => `customer:${id}`)] } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.visitAssignment.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.referral.deleteMany({ where: { id: { in: partnerIds } } });
    await prisma.trade.deleteMany({ where: { name: trade } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('the server tells the app: PIN sign-in, and jobs and people not open yet', async () => {
    const config = (await headers(http().get(`${API}/config`), seeker, false).expect(200)).body;
    expect(config).toMatchObject({ signInMode: 'pin', jobsAndPeople: false });
    // No code can be asked for, whatever screen tries.
    const code = await headers(http().post(`${API}/auth/otp/send`), seeker, false).send({ phone: seeker.digits }).expect(409);
    expect(code.body.code).toBe('SIGN_IN_BY_PIN');
  });

  describe('referral partner', () => {
    it('registers, agrees to the terms, takes the selfie and passes the ID check', async () => {
      await createPin(partner);
      expect((await startSignup(partner, 'referral').expect(201)).body).toMatchObject({ kind: 'referral', withTeam: false });
      const made = await post(partner, '/me/register/referral', partnerBody('Prakash Apppartner', partner)).expect(201);
      ids.partnerProfile = made.body.profileId;
      ids.partnerCode = made.body.code;
      expect(await prisma.referral.findUniqueOrThrow({ where: { code: ids.partnerCode } })).toMatchObject({ phone: `+91${partner.digits}`, phoneVerified: false, registeredByStaffId: null });
      await headers(http().put(`${API}/me/last-profile`), partner).send({ profileId: ids.partnerProfile }).expect(204);

      const atFirst = await home(partner, ids.partnerProfile);
      expect(atFirst).toMatchObject({ kind: 'referral', code: ids.partnerCode, steps: { terms: false, selfie: false, idCheck: false, upi: false }, nextAction: 'open_registration_link' });
      expect(atFirst.share.link).toMatch(/\/p\/ref\//);

      const steps = await openSteps(partner, ids.partnerProfile, 'referral_registration', (t) => `/referral-registration/${t}/status`);
      const base = `/referral-registration/${steps.token}`;
      const terms = await steps.read(`${base}/terms?requestId=${PAGE_PASS}`).expect(200);
      expect(terms.body.termsHtml.length).toBeGreaterThan(100);
      await steps.send('/consent/submit', { token: steps.token, otpRequestId: PAGE_PASS, purposes: ['agreement_terms', 'call_recording', 'aadhaar_verification'], language: 'en' }).expect(201);
      expect((await home(partner, ids.partnerProfile)).steps).toMatchObject({ terms: true, selfie: false });
      await steps.upload(`${base}/selfie`, { requestId: PAGE_PASS }).expect(201);
      const id = await steps.send(`${base}/aadhaar-qr`, { requestId: PAGE_PASS, qrText: aadhaar('Prakash Apppartner', '4101') }).expect(201);
      expect(id.body).toMatchObject({ result: 'verified', nextStep: 'upi' });
      // The payout details need a code to the number, and codes are off: that step stays open and Laboura's team does it.
      expect(await home(partner, ids.partnerProfile)).toMatchObject({ steps: { terms: true, selfie: true, idCheck: true, upi: false } });
    });

    it('reads its people and earnings, signs out and in again', async () => {
      await get(partner, `/me/profiles/${ids.partnerProfile}/referrals`).expect(200);
      await get(partner, `/me/profiles/${ids.partnerProfile}/earnings`).expect(200);
      const papers = await get(partner, `/me/profiles/${ids.partnerProfile}/documents`).expect(200);
      expect(papers.body.documents).toEqual([expect.objectContaining({ kind: 'referral_terms', copyUrl: expect.any(String) })]);
      const me = await signOutAndIn(partner);
      expect(me.profiles).toEqual([expect.objectContaining({ id: ids.partnerProfile, kind: 'referral', code: ids.partnerCode })]);
    });
  });

  describe('job seeker', () => {
    it('registers with a partner’s code, gives the consents and takes the selfie; Home follows every step', async () => {
      await createPin(seeker);
      expect((await startSignup(seeker, 'job_seeker').expect(201)).body).toMatchObject({ kind: 'job_seeker', stage: 'A', withTeam: false });
      await post(seeker, '/me/register/age-check', { dateOfBirth: '1995-05-17' }).expect(200);
      const options = (await get(seeker, '/me/form-options').expect(200)).body;
      expect(options.trades.map((t: { name: string }) => t.name)).toContain(trade);

      // A code no partner has: said on that field, and nothing is saved.
      const wrong = await post(seeker, '/me/register/job-seeker', jobSeekerBody('Meena Appseeker', { referralCode: 'RF-NOBODY' })).expect(422);
      expect(wrong.body).toMatchObject({ code: 'REFERRAL_UNUSABLE', field: 'referralCode' });
      expect(await prisma.jobSeeker.count({ where: { phone: `+91${seeker.digits}` } })).toBe(0);

      const made = await post(seeker, '/me/register/job-seeker', jobSeekerBody('Meena Appseeker', { referralCode: ids.partnerCode })).expect(201);
      ids.seekerProfile = made.body.profileId;
      ids.seekerCode = made.body.code;
      const record = await prisma.jobSeeker.findUniqueOrThrow({ where: { code: ids.seekerCode }, include: { trades: true } });
      expect(record).toMatchObject({ phoneVerified: false, status: 'lead', registeredByStaffId: null, travelDistanceKm: 10, minSalary: 2500000, maxSalary: 3000000, shiftPreference: 'any' });
      expect(record.trades).toEqual([expect.objectContaining({ trade, yearsExperience: 2 })]);
      await headers(http().put(`${API}/me/last-profile`), seeker).send({ profileId: ids.seekerProfile }).expect(204);
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ kind: 'job_seeker', firstName: 'Meena', currentStep: 'consent', payment: { state: 'not_started' } });
      const referred = await get(partner, `/me/profiles/${ids.partnerProfile}/referrals`).expect(200);
      expect(JSON.stringify(referred.body)).toContain('Meena');
      expect(JSON.stringify(referred.body)).not.toMatch(new RegExp(`Appseeker|${seeker.digits}`));

      const steps = await openSteps(seeker, ids.seekerProfile, 'registration', (t) => `/registration/${t}/status`);
      expect(steps.first).toMatchObject({ currentStep: 'consent', firstName: 'Meena' });
      const legal = (await http().get('/legal/documents/job_seeker_terms?lang=en').expect(200)).body as { hash: string; consents: Array<{ purpose: string; required: boolean }> };
      const required = legal.consents.filter((c) => c.required).map((c) => c.purpose);
      expect(required).toEqual(expect.arrayContaining(['job_matching', 'profile_sharing', 'aadhaar_verification']));
      await steps.send('/consent/submit', { token: steps.token, otpRequestId: PAGE_PASS, purposes: required, language: 'en', textHash: legal.hash }).expect(201);
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ status: 'consented', currentStep: 'selfie', steps: { consent: true, selfie: false } });

      await steps.upload(`/registration/${steps.token}/selfie`, { requestId: PAGE_PASS }).expect(201);
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ currentStep: 'payment', steps: { selfie: true, payment: false } });
      expect(await steps.status()).toMatchObject({ currentStep: 'payment', steps: { consent: true, selfie: true } });
    });

    it('signs out and in again in the middle: the steps stay where they were', async () => {
      const me = await signOutAndIn(seeker);
      expect(me.profiles).toEqual([expect.objectContaining({ id: ids.seekerProfile, kind: 'job_seeker', code: ids.seekerCode })]);
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ currentStep: 'payment', steps: { consent: true, selfie: true, idCheck: false } });
      // Registering again never makes a second record: the app is sent to the one it has.
      const again = await startSignup(seeker, 'job_seeker').expect(409);
      expect(again.body).toMatchObject({ code: 'PROFILE_EXISTS', profileId: ids.seekerProfile });
    });

    it('with the payment confirmed, the ID check makes the job seeker active', async () => {
      // The bank and Laboura's team confirm the ₹499, never the app.
      await prisma.jobSeeker.update({ where: { code: ids.seekerCode }, data: { paymentReceivedAt: new Date(), status: 'paid_waiting_id' } });
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ currentStep: 'id_check', guarantee: { active: false, paidWaitingForId: true } });

      const steps = await openSteps(seeker, ids.seekerProfile, 'registration', (t) => `/registration/${t}/status`);
      const id = await steps.send(`/registration/${steps.token}/aadhaar-qr`, { requestId: PAGE_PASS, qrText: aadhaar('Meena Appseeker', '4202') }).expect(201);
      expect(id.body.result).toBe('verified');
      expect(await home(seeker, ids.seekerProfile)).toMatchObject({ status: 'active', currentStep: 'complete', nextAction: 'wait_for_offer', steps: { idCheck: true }, guarantee: { active: true, day: 1 } });
      for (const path of ['journey', 'payments', 'details']) await get(seeker, `/me/profiles/${ids.seekerProfile}/${path}`).expect(200);
      const papers = await get(seeker, `/me/profiles/${ids.seekerProfile}/documents`).expect(200);
      expect(papers.body.documents).toEqual([expect.objectContaining({ kind: 'job_seeker_terms' })]);
    });
  });

  describe('business', () => {
    it('registers, and Home asks the owner to sign', async () => {
      await createPin(owner);
      expect((await startSignup(owner, 'business').expect(201)).body).toMatchObject({ kind: 'business', withTeam: false });
      const made = await post(owner, '/me/register/business', {
        contactPersonName: 'Lakshmi Appowner',
        contactPersonRole: 'owner',
        name: shop,
        legalName: shop,
        businessType: 'bakery',
        employeeCountBand: '1-5',
        yearsInOperationBand: '1_3',
        shopNumber: '12',
        street: '4th Main',
        landmark: 'Near the park',
        locality: 'Jayanagar',
        pincode: '560041',
        latitude: 12.931,
        longitude: 77.581,
        openingTime: '09:00',
        closingTime: '21:00',
        noDocuments: true,
        staffNeededRows: [{ trade: 'Helper', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 2600000, shift: 'day', startDate: inDays(5), experienceRequiredYears: 0 }],
        heardFrom: 'laboura_app',
        otp: noCode,
      }).expect(201);
      ids.ownerProfile = made.body.profileId;
      ids.ownerCode = made.body.code;
      expect(await prisma.business.findUniqueOrThrow({ where: { code: ids.ownerCode } })).toMatchObject({
        name: shop, businessType: 'bakery', employeeCountBand: '1-5', shopNumber: '12', street: '4th Main', address: expect.stringMatching(/^12, 4th Main, /), openingTime: '09:00', closingTime: '21:00', phoneVerified: false,
      });
      const first = await home(owner, ids.ownerProfile);
      expect(first).toMatchObject({ kind: 'business', role: 'owner', nextAction: 'sign_agreement', paused: false, tracker: { agreement: false, approved: false }, drafts: [] });
      // The work typed in the sign-up is kept for Laboura's team to complete with the owner; it is open to nobody.
      expect(first.vacancies).toEqual([expect.objectContaining({ trade: 'Helper', status: 'draft' })]);
    });

    it('signs the agreement on its own link: selfie, shop photo with the place, three ticks', async () => {
      const steps = await openSteps(owner, ids.ownerProfile, 'business_agreement', (t) => `/consent/${t}`);
      const ticks = { token: steps.token, signedName: 'Lakshmi Appowner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] };
      // Not before the photos.
      await steps.send('/consent/submit', ticks).expect(400);
      const photo = (n: number) => Buffer.concat([LIVE_CARD_JPEG, Buffer.from(`-${tail}-${n}`)]);
      await steps.upload(`/consent/${steps.token}/owner-photo`, { kind: 'selfie' }, photo(1)).expect(201);
      const board = await steps.upload(`/consent/${steps.token}/owner-photo`, { kind: 'shop', shopVariant: 'board', latitude: '12.931', longitude: '77.581', accuracyMeters: '12' }, photo(2)).expect(201);
      expect(board.body.ownerPhotos).toMatchObject({ selfie: true, shop: true });
      const signed = await steps.send('/consent/submit', ticks).expect(201);
      expect(signed.body).toMatchObject({ success: true, signedAt: expect.any(String) });
      expect((await steps.read(`/consent/${steps.token}/signed`).expect(200)).body).toMatchObject({ signedName: 'Lakshmi Appowner', businessName: shop });
      const business = await prisma.business.findUniqueOrThrow({ where: { code: ids.ownerCode } });
      expect(await prisma.businessAgreement.findFirstOrThrow({ where: { businessId: business.id } })).toMatchObject({ proofMethod: 'link_opened', otpRequestId: null });
      // Signed, but nobody at Laboura has seen the shop: never approved by the app alone.
      expect(business.verificationStatus).not.toBe('verified');
      expect(await home(owner, ids.ownerProfile)).toMatchObject({ nextAction: 'wait_for_approval', tracker: { agreement: true, approved: false } });
    });

    it('adds its working hours and a vacancy, and opens it with the PIN', async () => {
      const at = `/me/profiles/${ids.ownerProfile}`;
      const shift = await post(owner, `${at}/shifts`, { name: 'Morning', startTime: '09:00', endTime: '18:00' }).expect(201);
      expect((await get(owner, `${at}/shifts`).expect(200)).body.shifts).toEqual([expect.objectContaining({ id: shift.body.id, name: 'Morning' })]);
      const draft = await post(owner, `${at}/vacancy-drafts`, {
        form: {
          tradeSkill: trade, headcount: 2, salaryMinPaise: 2600000, salaryMaxPaise: 2800000, salaryPeriod: 'monthly', businessShiftId: shift.body.id,
          startDate: inDays(5), experienceRequiredYears: 1, description: 'Help in the kitchen', ownerToldMinimumWage: false,
        },
      }).expect(201);
      // Home says back what was typed, so the owner knows what the PIN opens.
      expect((await home(owner, ids.ownerProfile)).drafts).toEqual([
        expect.objectContaining({ id: draft.body.id, trade, headcount: 2, salaryMinPaise: 2600000, salaryMaxPaise: 2800000, salaryPeriod: 'monthly' }),
      ]);
      const confirm = `${at}/vacancy-drafts/${draft.body.id}/confirm`;
      const noPin = await post(owner, confirm, { ownerToldMinimumWage: true }).expect(403);
      expect(noPin.body).toMatchObject({ code: 'STEP_UP_REQUIRED', purpose: 'confirm_vacancy' });
      await post(owner, '/auth/step-up/pin', { purpose: 'confirm_vacancy', pin: '0909' }).expect(400);
      await post(owner, '/auth/step-up/pin', { purpose: 'confirm_vacancy', pin: owner.pin }).expect(200);
      const opened = await post(owner, confirm, { ownerToldMinimumWage: true }).expect(201);
      expect(opened.body.vacancy).toMatchObject({ code: expect.any(String), status: 'open' });
      ids.vacancyCode = opened.body.vacancy.code;
      expect((await home(owner, ids.ownerProfile)).drafts).toEqual([]);
      const hiring = await get(owner, `${at}/hiring`).expect(200);
      expect(JSON.stringify(hiring.body)).toContain(ids.vacancyCode);
      const one = await get(owner, `${at}/vacancies/${ids.vacancyCode}`).expect(200);
      expect(one.body).toMatchObject({ code: ids.vacancyCode, trade, openings: 2, experienceYears: 1, startDate: inDays(5) });
      for (const path of ['agreement', 'staff', 'team', 'first-hire', 'workers', 'details']) await get(owner, `${at}/${path}`).expect(200);
    });

    it('signs out and in again; a business Laboura paused says so on its Home', async () => {
      const me = await signOutAndIn(owner);
      expect(me.profiles).toEqual([expect.objectContaining({ id: ids.ownerProfile, kind: 'business', code: ids.ownerCode })]);
      await prisma.business.update({ where: { code: ids.ownerCode }, data: { pausedAt: new Date(), pauseReason: 'For staff only' } });
      const paused = await home(owner, ids.ownerProfile);
      expect(paused.paused).toBe(true);
      expect(JSON.stringify(paused)).not.toContain('For staff only');
      await prisma.business.update({ where: { code: ids.ownerCode }, data: { pausedAt: null, pauseReason: null } });
    });
  });

  describe('jobs, people and Interested', () => {
    const jobs = () => `/me/profiles/${ids.seekerProfile}/suitable-jobs`;
    let vacancyId = '';
    const people = () => `/me/profiles/${ids.ownerProfile}/vacancies/${vacancyId}/suitable-people`;

    it('while the switch is off both lists say so, and nothing is saved', async () => {
      vacancyId = (await prisma.vacancy.findUniqueOrThrow({ where: { code: ids.vacancyCode }, select: { id: true } })).id;
      expect((await get(seeker, `${jobs()}?page=1`).expect(404)).body.code).toBe('FEATURE_OFF');
      expect((await get(owner, `${people()}?page=1`).expect(404)).body.code).toBe('FEATURE_OFF');
      expect((await post(seeker, `${jobs()}/${vacancyId}/interest`).expect(404)).body.code).toBe('FEATURE_OFF');
      expect(await prisma.matchInterest.count({ where: { vacancyId } })).toBe(0);
    });

    it('a business nobody at Laboura approved sees no people and is shown to no job seeker', async () => {
      await app.get(RuntimeSwitchService).set({ id: ceoId, role: 'ceo' }, SWITCH, 'on', 'testing the connected app');
      expect((await headers(http().get(`${API}/config`), seeker, false).expect(200)).body.jobsAndPeople).toBe(true);
      const theirs = (await get(owner, `${people()}?page=1`).expect(200)).body;
      expect(theirs.waiting).not.toBeNull();
      expect(theirs.people).toEqual([]);
      expect((await get(seeker, `${jobs()}?page=1`).expect(200)).body).toMatchObject({ total: 0, jobs: [] });
    });

    it('approved and paid: each sees the other, both say Interested, and an agent has the task', async () => {
      // Laboura's team approves the shop and confirms its first payment.
      await prisma.business.update({ where: { code: ids.ownerCode }, data: { verificationStatus: 'verified', verifiedAt: new Date(), firstHirePaidAt: new Date() } });
      const list = (await get(seeker, `${jobs()}?page=1`).expect(200)).body;
      expect(list).toMatchObject({ waiting: null, canSayInterested: true, total: 1 });
      expect(list.jobs[0]).toMatchObject({ id: vacancyId, trade, area: 'Jayanagar', salaryMinPaise: 2600000, salaryMaxPaise: 2800000, interest: 'none' });
      // Never which business it is.
      expect(JSON.stringify(list)).not.toMatch(new RegExp(`${shop}|Lakshmi|${owner.digits}|4th Main|${ids.ownerCode}`));

      expect((await post(seeker, `${jobs()}/${vacancyId}/interest`).expect(200)).body).toEqual({ interest: 'you' });
      const seen = (await get(owner, `${people()}?page=1`).expect(200)).body;
      expect(seen.people).toEqual([expect.objectContaining({ firstName: 'Meena', trade, yearsExperience: 2, interest: 'other_side' })]);
      expect(JSON.stringify(seen)).not.toMatch(new RegExp(`Appseeker|${seeker.digits}|${ids.seekerCode}`));
      expect((await post(owner, `${people()}/${seen.people[0].ref}/interest`).expect(200)).body).toEqual({ interest: 'both' });
      expect((await get(seeker, `${jobs()}?page=1`).expect(200)).body.jobs[0].interest).toBe('both');

      // Both signed up in the app, so nobody holds either of them yet: the sign-up desk's next round gives the task out.
      const record = await prisma.jobSeeker.findUniqueOrThrow({ where: { code: ids.seekerCode }, select: { id: true } });
      const task = await prisma.followUpTask.findFirstOrThrow({ where: { kind: 'mutual_interest', subjectId: record.id } });
      expect(task).toMatchObject({ status: 'pending', relatedId: vacancyId, assignedStaffId: null });
      // Neither number was checked by a code: the agent is told to ask first.
      expect(task.notes).toContain(ASK_SIGNED_UP);
      const desk = app.get(SignupTrackerService);
      const onShift = jest.spyOn(desk, 'candidates').mockResolvedValue([
        { id: agent.id, code: agent.code, onShift: true, isOwnerAccount: false, signedIn: true, spokenLanguages: ['Kannada'], openSignupTasks: 0, lastSignupAssignedAt: null },
      ]);
      try {
        await desk.takeUnassignedInterests(await desk.context());
      } finally {
        onShift.mockRestore();
      }
      const staffToken = jwt.sign({ sub: agent.id, role: agent.role, code: agent.code, email: null });
      const mine = await http().get('/follow-up-tasks?status=pending&kind=mutual_interest').set('Authorization', `Bearer ${staffToken}`).expect(200);
      expect(mine.body.map((t: { id: string }) => t.id)).toContain(task.id);

      // Both are told inside the app, with no name and no number.
      for (const p of [seeker, owner]) {
        const inbox = JSON.stringify((await get(p, '/me/inbox').expect(200)).body);
        expect(inbox).toContain('interest_both');
        expect(inbox).not.toMatch(new RegExp(`Meena|${shop}|${owner.digits}|${seeker.digits}`));
      }
    });
  });

  describe('the other ways in', () => {
    it('a second profile on the same number: both are there after signing in again', async () => {
      expect((await startSignup(partner, 'job_seeker').expect(201)).body.withTeam).toBe(false);
      const second = await post(partner, '/me/register/job-seeker', jobSeekerBody('Prakash Apppartner')).expect(201);
      const me = await signOutAndIn(partner, 'choose_profile');
      expect(me.profiles.map((p) => p.kind).sort()).toEqual(['job_seeker', 'referral']);
      expect(await home(partner, second.body.profileId)).toMatchObject({ kind: 'job_seeker', currentStep: 'consent' });
      expect(await home(partner, ids.partnerProfile)).toMatchObject({ kind: 'referral', code: ids.partnerCode });
    });

    it('a number Laboura’s team already registered: said before the form, nothing of the record shown, and a call back is one tap', async () => {
      const known = newPhone('7159');
      const office = await prisma.jobSeeker.create({
        data: {
          code: `JS-CN${tail}`, name: 'Savitri Officerecord', phone: `+91${known.digits}`, phoneVerified: true, status: 'lead', registeredByStaffId: agent.id,
          minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        },
      });
      const first = await createPin(known);
      expect(first.account.profiles ?? []).toEqual([]);
      const started = await startSignup(known, 'job_seeker').expect(201);
      expect(started.body.withTeam).toBe(true);
      // Filling the form anyway makes no second record and gives nothing away.
      const refused = await post(known, '/me/register/job-seeker', jobSeekerBody('Someone Else'));
      expect(refused.status).toBe(409);
      expect(JSON.stringify([started.body, refused.body])).not.toMatch(new RegExp(`Savitri|Officerecord|${office.code}|${office.id}|Connected Agent`));
      expect((await get(known, '/me').expect(200)).body.profiles).toEqual([]);
      expect(await prisma.jobSeeker.count({ where: { phone: `+91${known.digits}` } })).toBe(1);
      await post(known, '/me/callback-requests', { topic: 'signup' }).expect(201);
      expect((await get(known, '/me/callback-requests').expect(200)).body).toBeTruthy();

      // Whoever typed the number cannot reach the record by any profile route: there is no profile to name.
      for (const path of ['home', 'journey', 'payments', 'details', 'documents', 'suitable-jobs?page=1']) {
        expect((await get(known, `/me/profiles/${office.id}/${path}`).expect(404)).body.code).toBe('PROFILE_NOT_FOUND');
        expect((await get(known, `/me/profiles/${ids.seekerProfile}/${path}`).expect(404)).body.code).toBe('PROFILE_NOT_FOUND');
      }

      // The call: staff connect the record, whoever held the account is out, and the person on the call has it.
      const staff = { id: agent.id, role: 'team_lead' };
      await app.get(CustomerPinService).connectOfficeRecords(staff, { phone: known.digits, reason: 'Checked name and date of birth on a call' });
      await get(known, '/me').expect(401);
      const again = { ...known, pin: '8264' };
      const set = await headers(http().post(`${API}/auth/pin/set`), again, false).send({ phone: again.digits, pin: again.pin, pinAgain: again.pin, device: device(again), language: 'en' }).expect(200);
      again.token = set.body.accessToken as string;
      const me = (await get(again, '/me').expect(200)).body;
      expect(me.profiles).toEqual([expect.objectContaining({ kind: 'job_seeker', code: office.code })]);

      // Staff correct the record's number: the old number's app account loses it at once.
      await prisma.jobSeeker.update({ where: { id: office.id }, data: { phone: `+91${newPhone('1').digits}` } });
      expect((await get(again, '/me').expect(200)).body.profiles).toEqual([]);
      await get(again, `/me/profiles/${me.profiles[0].id}/home`).expect(404);
    });

    it('paid interviews on: the jobs typed in the sign-up are open at once; one paid under the legal minimum waits for the owner\'s tick', async () => {
      // PIN sign-in: paid interviews wait for the sign-up code, so that comes on first.
      const keys = [SWITCH, 'app_signup_code', 'app_interviews'];
      const switches = app.get(RuntimeSwitchService);
      const shopkeeper = newPhone('6284');
      await createPin(shopkeeper);
      for (const key of keys) await switches.set({ id: ceoId, role: 'ceo' }, key, 'on', 'testing the sign-up jobs');
      try {
        await startSignup(shopkeeper, 'business').expect(201);
        const row = { trade, headcount: 1, salaryMinPaise: 2600000, salaryMaxPaise: 2800000, shift: 'any', startDate: inDays(5), experienceRequiredYears: 0 };
        const made = await post(shopkeeper, '/me/register/business', {
          contactPersonName: 'Farida Appshop', contactPersonRole: 'owner', name: `Second ${shop}`, legalName: `Second ${shop}`, businessType: 'bakery',
          employeeCountBand: '1-5', street: '5th Main', locality: 'Jayanagar', pincode: '560041', noDocuments: true,
          staffNeededRows: [row, { ...row, salaryMinPaise: 1000000, salaryMaxPaise: 1100000 }], heardFrom: 'laboura_app', otp: noCode,
        }).expect(201);
        expect(made.body.vacancies).toEqual({ opened: [expect.any(String)], waiting: 1 });
        const at = `/me/profiles/${made.body.profileId}`;
        const first = await home(shopkeeper, made.body.profileId);
        expect(first.vacancies).toEqual([expect.objectContaining({ code: made.body.vacancies.opened[0], trade, status: 'open' })]);
        expect(first.drafts).toEqual([expect.objectContaining({ trade, salaryMinPaise: 1000000, belowLegalMinimum: true, legalMinimumPaise: expect.any(Number) })]);
        await get(shopkeeper, `${at}/vacancies/${made.body.vacancies.opened[0]}`).expect(200);

        // The other one opens with the PIN, and only with the tick.
        await post(shopkeeper, '/auth/step-up/pin', { purpose: 'confirm_vacancy', pin: shopkeeper.pin }).expect(200);
        const confirm = `${at}/vacancy-drafts/${first.drafts[0].id}/confirm`;
        expect((await post(shopkeeper, confirm, {}).expect(409)).body).toMatchObject({ code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' });
        expect((await post(shopkeeper, confirm, { ownerToldMinimumWage: true }).expect(201)).body.vacancy.status).toBe('open');
        expect((await home(shopkeeper, made.body.profileId)).drafts).toEqual([]);
      } finally {
        // Turned off through the service first: it remembers a value for 15 seconds, and the next test signs up with a PIN alone.
        for (const key of [...keys].reverse()) await switches.set({ id: ceoId, role: 'ceo' }, key, 'off', 'test finished');
        await prisma.runtimeSwitch.deleteMany({ where: { key: { in: keys } } });
      }
    });

    it('deleting the account asks for the PIN, can be taken back, and works again after', async () => {
      const leaving = newPhone('3719');
      await createPin(leaving);
      await startSignup(leaving, 'referral').expect(201);
      const made = await post(leaving, '/me/register/referral', partnerBody('Kiran Appleaver', leaving)).expect(201);
      expect((await get(leaving, '/me/deletion').expect(200)).body).toMatchObject({ guaranteeRunning: false, openRequest: null });
      await post(leaving, '/auth/step-up/pin', { purpose: 'delete_account', pin: leaving.pin }).expect(200);
      await post(leaving, '/me/deletion', { refundLossAcknowledged: false }).expect(201);
      expect((await get(leaving, '/me/deletion').expect(200)).body.openRequest).toMatchObject({ status: 'requested' });
      expect((await post(leaving, `/me/profiles/${made.body.profileId}/links`, { purpose: 'referral_registration' }).expect(409)).body.code).toBe('DELETION_PENDING');
      expect([200, 201, 204]).toContain((await post(leaving, '/me/deletion/cancel')).status);
      expect((await get(leaving, '/me/deletion').expect(200)).body.openRequest).toBeNull();
      await post(leaving, `/me/profiles/${made.body.profileId}/links`, { purpose: 'referral_registration' }).expect(201);
    });
  });
});
