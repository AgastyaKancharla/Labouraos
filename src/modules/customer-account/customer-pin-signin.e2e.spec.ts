import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CUSTOMER_OTP_LIMITS } from './customer-otp-limiter.service';
import { CustomerPinService } from './customer-pin.service';

jest.setTimeout(240000);

const API = '/customer-api/v1';

/**
 * PIN sign-in (owner, 10 Dec 2026; CUSTOMER_SIGNIN_MODE=pin): mobile number + a
 * 4-digit PIN, no codes. Against a real database.
 */
describe('Customer PIN sign-in', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const stamp = Date.now();
  let seq = 0;
  const phones: string[] = [];
  const savedMode = process.env.CUSTOMER_SIGNIN_MODE;
  let installation = `pin-${stamp}`;

  function newPhone(): string {
    seq += 1;
    const digits = `8${String((stamp + seq * 6007) % 1_000_000_000).padStart(9, '0')}`;
    phones.push(`+91${digits}`);
    return digits;
  }

  const http = () => request(app.getHttpServer());
  const json = (r: request.Test) => r.set('Accept', 'application/json').set('X-Laboura-Installation', installation);
  const auth = (r: request.Test, token: string) => json(r).set('Authorization', `Bearer ${token}`);
  const device = () => ({ installationId: installation, platform: 'android', appVersion: '1.0.0' });

  beforeAll(async () => {
    process.env.CUSTOMER_SIGNIN_MODE = 'pin';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: { in: ['send', 'verify_failed', 'pin_new'] } } });
    seq += 1;
    installation = `pin-${stamp}-${seq}`;
  });

  afterAll(async () => {
    if (savedMode === undefined) delete process.env.CUSTOMER_SIGNIN_MODE;
    else process.env.CUSTOMER_SIGNIN_MODE = savedMode;
    const accounts = await prisma.customerAccount.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const ids = accounts.map((a) => a.id);
    await prisma.signupTrackerEvent.deleteMany({ where: { tracker: { accountId: { in: ids } } } });
    await prisma.signupTracker.deleteMany({ where: { accountId: { in: ids } } });
    await prisma.customerCallbackRequest.deleteMany({ where: { accountId: { in: ids } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: ids } } });
    const seekers = await prisma.jobSeeker.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers.map((s) => s.id) } } });
    await prisma.referral.deleteMany({ where: { phone: { in: phones } } });
    await app.close();
  });

  it('says so in the config and refuses codes', async () => {
    const config = await json(http().get(`${API}/config`)).expect(200);
    expect(config.body).toEqual(expect.objectContaining({ signInMode: 'pin', pinLength: 4 }));
    const res = await json(http().post(`${API}/auth/otp/send`)).send({ phone: newPhone(), humanCheckToken: 'mock-human-ok' }).expect(409);
    expect(res.body.code).toBe('SIGN_IN_BY_PIN');
  });

  it('a new number creates a PIN, then signs in with it; wrong PINs lock the account', async () => {
    const phone = newPhone();
    expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'create_pin' });
    const weak = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '1234', device: device() }).expect(400);
    expect(weak.body.field).toBe('pin');
    const mismatch = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '2580', pinAgain: '2581', device: device() }).expect(400);
    expect(mismatch.body.field).toBe('pinAgain');
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '2580', pinAgain: '2580', device: device() }).expect(200);
    expect(set.body.accessToken).toEqual(expect.any(String));
    expect(set.body.next).toBe('choose_role');
    expect(set.body.account).toEqual(expect.objectContaining({ phoneVerified: false, pinSet: true }));
    const row = await prisma.customerAccount.findUniqueOrThrow({ where: { phone: `+91${phone}` } });
    expect(row.pinHash).not.toContain('2580');

    // The PIN can't be set again from the app.
    expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'enter_pin' });
    const again = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '3690', device: device() }).expect(409);
    expect(again.body.code).toBe('PIN_ALREADY_SET');

    await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '2580', device: device() }).expect(200);
    const wrong = await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '0007', device: device() }).expect(400);
    expect(wrong.body).toEqual(expect.objectContaining({ code: 'PIN_INVALID', attemptsLeft: 4 }));
    for (let i = 0; i < 3; i += 1) await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '0007', device: device() }).expect(400);
    const locked = await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '0007', device: device() }).expect(429);
    expect(locked.body.code).toBe('PIN_LOCKED');
    // Even the right PIN waits for the lock to end.
    const stillLocked = await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '2580', device: device() }).expect(429);
    expect(stillLocked.body.code).toBe('PIN_LOCKED');
  });

  it('many guesses at the same moment, each from another phone, are no way round the 5 tries', async () => {
    const phone = newPhone();
    await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '2580', device: device() }).expect(200);
    const pins = app.get(CustomerPinService);
    const guesses = await Promise.allSettled(Array.from({ length: 40 }, (_, i) =>
      pins.signInWithPin({ phone, pin: String(7000 + i) }, { ip: `10.9.0.${i}`, userAgent: null, installationId: `${installation}-guess-${i}` })));
    const codes = guesses.map((g) => (g.status === 'rejected' ? (g.reason as { getResponse(): { code: string } }).getResponse().code : 'IN'));
    expect(codes.filter((c) => c === 'PIN_INVALID').length).toBeLessThanOrEqual(4);
    expect(codes.filter((c) => c === 'PIN_LOCKED').length).toBeGreaterThanOrEqual(36);
    const row = await prisma.customerAccount.findUniqueOrThrow({ where: { phone: `+91${phone}` } });
    expect(row.pinLockedUntil).not.toBeNull();
    // One lock, not one for each guess: the next lock is still the 1-hour one.
    expect(row.pinLockCount).toBe(1);
  });

  it('an unknown number answers like a wrong PIN', async () => {
    const res = await json(http().post(`${API}/auth/pin/verify`)).send({ phone: newPhone(), pin: '2580', device: device() }).expect(400);
    expect(res.body.code).toBe('PIN_INVALID');
  });

  it('a sensitive action is confirmed with the PIN, and a code step-up is refused', async () => {
    const phone = newPhone();
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '4826', device: device() }).expect(200);
    const token = set.body.accessToken as string;
    const code = await auth(http().post(`${API}/auth/step-up/send`), token).send({ purpose: 'delete_account', humanCheckToken: 'mock-human-ok' }).expect(409);
    expect(code.body.code).toBe('SIGN_IN_BY_PIN');
    await auth(http().post(`${API}/auth/step-up/pin`), token).send({ purpose: 'delete_account', pin: '1111' }).expect(400);
    const ok = await auth(http().post(`${API}/auth/step-up/pin`), token).send({ purpose: 'delete_account', pin: '4826' }).expect(200);
    expect(ok.body.purpose).toBe('delete_account');
  });

  it('an account with profiles and no PIN needs a staff check, then may set a PIN once', async () => {
    const phone = newPhone();
    const account = await prisma.customerAccount.create({
      data: { phone: `+91${phone}`, phoneVerifiedAt: new Date(), createdVia: 'phone', language: 'en' },
      select: { id: true },
    });
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-P${String(stamp).slice(-6)}`, name: 'Pin Test', phone: `+91${phone}`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' },
      select: { id: true },
    });
    await prisma.customerProfile.create({ data: { accountId: account.id, kind: 'job_seeker', jobSeekerId: seeker.id, role: 'self', linkedVia: 'registered' } });

    expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'needs_help' });
    const refused = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '5937', device: device() }).expect(403);
    expect(refused.body.code).toBe('PIN_NEEDS_HELP');

    // A customer token never opens the staff route.
    const other = await json(http().post(`${API}/auth/pin/set`)).send({ phone: newPhone(), pin: '5937', device: device() }).expect(200);
    await http().post('/customer-accounts/pin-reset').set('Authorization', `Bearer ${other.body.accessToken}`).send({ phone, reason: 'checked on a call' }).expect(401);

    // Staff opens the window directly through the service (staff sign-in is tested elsewhere).
    const pins = app.get(CustomerPinService);
    await expect(pins.allowPinReset({ id: 'staff-test', role: 'team_lead' }, { phone, reason: 'no' })).rejects.toMatchObject({ status: 400 });
    await pins.allowPinReset({ id: 'staff-test', role: 'team_lead' }, { phone, reason: 'Checked name and date of birth on a call' });
    expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'create_pin' });
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '5937', device: device() }).expect(200);
    expect(set.body.next).toBe('home');
    const after = await prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(after.pinSetupAllowedUntil).toBeNull();
    // The window is used up: the next attempt is refused.
    await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '6048', device: device() }).expect(409);
  });

  const seekerForm = {
    name: 'Pin Seeker', messageLanguage: 'kn', gender: 'female', locality: 'Indiranagar', pincode: '560038', latitude: 12.9784, longitude: 77.6408,
    travelDistanceKm: 10, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], availableFrom: '2026-12-20', lookingSince: '2026-11-01',
    minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', shiftPreference: 'any', jobType: 'full_time',
    spokenLanguages: ['Kannada'], dateOfBirth: '1995-05-17', bestTimeToCall: '09-21',
  };

  it('21 Dec: a number our team registered is not connected; the form ends with "we will call" and asks a call-back about that record', async () => {
    const phone = newPhone();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-PC${String(stamp).slice(-6)}`, name: 'Office Made', phone: `+91${phone}`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' },
      select: { id: true, code: true },
    });
    expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'create_pin' });
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '2580', pinAgain: '2580', device: device() }).expect(200);
    const token = set.body.accessToken as string;
    // Never connected without a proof of the number (the record could be someone else's).
    expect(set.body.linked).toEqual([]);

    // The sign-up starts and says the team has this number (main, 25 Dec 2026); nothing of the record is shown.
    const start = await auth(http().post(`${API}/me/signups`), token).send({ kind: 'job_seeker', source: 'organic' }).expect(201);
    expect(start.body.withTeam).toBe(true);
    expect(JSON.stringify(start.body)).not.toMatch(new RegExp(`${seeker.code}|Office Made`));
    const accountId = set.body.account.id as string;

    // The form gets the call-back answer at its end: one request about that record, nothing created or connected.
    const form = await auth(http().post(`${API}/me/register/job-seeker`), token).send(seekerForm).expect(409);
    expect(form.body).toEqual(expect.objectContaining({
      code: 'ALREADY_REGISTERED_CALL_BACK',
      callBackRequested: true,
      message: "This number is already registered with Laboura. We'll call you to connect it to the app.",
    }));
    // No record code, name or "open it" in the answer.
    expect(JSON.stringify(form.body)).not.toMatch(new RegExp(`${seeker.code}|Office Made|open it`));
    const requests = await prisma.customerCallbackRequest.findMany({ where: { accountId } });
    expect(requests).toEqual([expect.objectContaining({ topic: 'app_connect', status: 'open', profileId: null, subjectType: 'job_seeker', subjectId: seeker.id })]);
    expect(requests[0]!.note).not.toContain(seeker.code);
    // No "finish your sign-up" reminders for a sign-up that cannot be finished in the app.
    expect(await prisma.signupTracker.findMany({ where: { accountId }, select: { outcome: true, nextActionAt: true } })).toEqual([{ outcome: 'gave_up', nextActionAt: null }]);
    // A second try asks nothing more.
    await auth(http().post(`${API}/me/register/job-seeker`), token).send(seekerForm).expect(409);
    expect(await prisma.customerCallbackRequest.count({ where: { accountId } })).toBe(1);
    expect(await prisma.jobSeeker.count({ where: { phone: `+91${phone}` } })).toBe(1);
    expect(await prisma.customerProfile.count({ where: { accountId } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'customer.app_connect_requested', entityCode: accountId } })).toBe(1);

    // It does not use up the person's own "Call me back".
    const own = await auth(http().post(`${API}/me/callback-requests`), token).send({ topic: 'other' }).expect(201);
    expect(own.body.status).toBe('open');
    expect(await prisma.customerCallbackRequest.count({ where: { accountId } })).toBe(2);
  });

  it('21 Dec: a partner sign-up begun before our team registered the same number is closed when the form meets the record', async () => {
    const phone = newPhone();
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '9175', device: device() }).expect(200);
    const token = set.body.accessToken as string;
    const accountId = set.body.account.id as string;
    const started = await auth(http().post(`${API}/me/signups`), token).send({ kind: 'referral', source: 'organic' }).expect(201);
    // Meanwhile an agent registers the same person on a call.
    const referral = await prisma.referral.create({ data: { code: `RF-PC${String(stamp).slice(-6)}`, name: 'Office Partner', phone: `+91${phone}`, type: 'individual', phoneVerified: true }, select: { id: true } });
    const res = await auth(http().post(`${API}/me/register/referral`), token)
      .send({ name: 'Pin Partner', type: 'individual', individualRole: 'auto_driver', whatsappPhone: phone, language: 'kn', locality: 'Jayanagar', pincode: '560041' })
      .expect(409);
    expect(res.body.code).toBe('ALREADY_REGISTERED_CALL_BACK');
    expect(await prisma.customerCallbackRequest.findFirstOrThrow({ where: { accountId } })).toEqual(expect.objectContaining({ topic: 'app_connect', subjectType: 'referral', subjectId: referral.id }));
    // No "finish your sign-up" reminders for a sign-up that cannot be finished in the app.
    const tracker = await prisma.signupTracker.findUniqueOrThrow({ where: { id: started.body.signupId } });
    expect(tracker).toEqual(expect.objectContaining({ outcome: 'gave_up', nextActionAt: null }));
    expect(await prisma.customerProfile.count({ where: { accountId } })).toBe(0);
  });

  it('one phone can start only so many new accounts an hour; people who already have one still sign in', async () => {
    const mine = newPhone();
    await json(http().post(`${API}/auth/pin/set`)).send({ phone: mine, pin: '2580', device: device() }).expect(200);
    for (let i = 1; i < CUSTOMER_OTP_LIMITS.newPinsPerDevicePerHour; i += 1) {
      await json(http().post(`${API}/auth/pin/set`)).send({ phone: newPhone(), pin: '2580', device: device() }).expect(200);
    }
    const oneMore = newPhone();
    const refused = await json(http().post(`${API}/auth/pin/set`)).send({ phone: oneMore, pin: '2580', device: device() }).expect(429);
    expect(refused.body).toEqual(expect.objectContaining({ code: 'OTP_LIMIT', retryAfterSeconds: expect.any(Number) }));
    expect(await prisma.customerAccount.findUnique({ where: { phone: `+91${oneMore}` } })).toBeNull();
    // The limit is on new numbers only.
    await json(http().post(`${API}/auth/pin/verify`)).send({ phone: mine, pin: '2580', device: device() }).expect(200);
    // Another phone is not held up by it, and the number was not taken.
    installation = `${installation}-other`;
    await json(http().post(`${API}/auth/pin/set`)).send({ phone: oneMore, pin: '2580', device: device() }).expect(200);
  });

  it('a blocked account: staff are told no PIN can be set, and no window opens', async () => {
    const phone = newPhone();
    const account = await prisma.customerAccount.create({ data: { phone: `+91${phone}`, createdVia: 'pin', language: 'en', status: 'blocked' }, select: { id: true } });
    const pins = app.get(CustomerPinService);
    await expect(pins.allowPinReset({ id: 'staff-test', role: 'team_lead' }, { phone, reason: 'Checked the person on a call' })).rejects.toMatchObject({ status: 409 });
    expect((await prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } })).pinSetupAllowedUntil).toBeNull();
  });

  describe('25 Dec 2026: the office record joins the app only after a staff check on a call', () => {
    let n = 0;
    const officeSeeker = async (phone: string) => {
      n += 1;
      return prisma.jobSeeker.create({
        data: { code: `JS-C${String(stamp).slice(-5)}${n}`, name: 'Call Record', phone: `+91${phone}`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' },
        select: { id: true, code: true },
      });
    };
    const staff = { id: 'staff-test', role: 'team_lead' };
    const reason = 'Checked name and date of birth on a call';

    it('typing the number and making a PIN shows nothing of the record; after the check the person sets a new PIN and has it', async () => {
      const phone = newPhone();
      const seeker = await officeSeeker(phone);
      // Anyone can make the first PIN on this number: they get an empty account.
      const first = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '4826', device: device() }).expect(200);
      expect(first.body.linked ?? []).toEqual([]);
      const account = await prisma.customerAccount.findUniqueOrThrow({ where: { phone: `+91${phone}` }, select: { id: true } });
      expect(await prisma.customerProfile.count({ where: { accountId: account.id } })).toBe(0);

      const pins = app.get(CustomerPinService);
      await expect(pins.connectOfficeRecords(staff, { phone, reason: 'ok' })).rejects.toMatchObject({ status: 400 });
      const done = await pins.connectOfficeRecords(staff, { phone, reason });
      expect(done.linked).toEqual([{ kind: 'job_seeker', code: seeker.code }]);
      expect(done.accountId).toBe(account.id);

      // Whoever made that first PIN is out: the phone is signed out and the old PIN is gone.
      await auth(http().get(`${API}/me`), first.body.accessToken as string).expect(401);
      const old = await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '4826', device: device() }).expect(400);
      expect(old.body.code).toBe('PIN_INVALID');

      // The person on the call sets a new PIN and the record is theirs.
      expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'create_pin' });
      const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '5937', device: device() }).expect(200);
      expect(set.body.next).toBe('home');
      const profile = await prisma.customerProfile.findFirstOrThrow({ where: { accountId: account.id } });
      expect(profile).toMatchObject({ kind: 'job_seeker', jobSeekerId: seeker.id, linkedVia: 'staff_confirmed', status: 'active' });
      const log = await prisma.auditLog.findFirst({ where: { action: 'customer.records_connected', entityCode: account.id } });
      expect(log?.actorId).toBe('staff-test');

      // A second check finds nothing left to connect and changes nothing: the new PIN still works.
      await expect(pins.connectOfficeRecords(staff, { phone, reason })).rejects.toMatchObject({ status: 404 });
      await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '5937', device: device() }).expect(200);
    });

    it('a person who never opened the app: the check makes the account, and after the 30 minutes the number needs help again', async () => {
      const phone = newPhone();
      await officeSeeker(phone);
      const pins = app.get(CustomerPinService);
      const done = await pins.connectOfficeRecords(staff, { phone, reason });
      expect(done.linked).toHaveLength(1);
      expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'create_pin' });
      // The window passes with no PIN set: a stranger typing the number cannot take the account.
      await prisma.customerAccount.update({ where: { id: done.accountId }, data: { pinSetupAllowedUntil: new Date(Date.now() - 60_000) } });
      expect((await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body).toEqual({ state: 'needs_help' });
      const refused = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '5937', device: device() }).expect(403);
      expect(refused.body.code).toBe('PIN_NEEDS_HELP');
    });

    it('a number the office has no record of: nothing is made and a PIN already set still works', async () => {
      const pins = app.get(CustomerPinService);
      const unknown = newPhone();
      await expect(pins.connectOfficeRecords(staff, { phone: unknown, reason })).rejects.toMatchObject({ status: 404 });
      expect(await prisma.customerAccount.findUnique({ where: { phone: `+91${unknown}` } })).toBeNull();

      const phone = newPhone();
      await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '7315', device: device() }).expect(200);
      await expect(pins.connectOfficeRecords(staff, { phone, reason })).rejects.toMatchObject({ status: 404 });
      await json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin: '7315', device: device() }).expect(200);
    });

    it('the app is told right after sign-in that the team has this number, for that kind only, and nothing else', async () => {
      const phone = newPhone();
      const seeker = await officeSeeker(phone);
      const mine = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '4826', device: device() }).expect(200);
      const started = await auth(http().post(`${API}/me/signups`), mine.body.accessToken as string).send({ kind: 'job_seeker' }).expect(201);
      expect(Object.keys(started.body).sort()).toEqual(['kind', 'signupId', 'stage', 'withTeam']);
      expect(started.body.withTeam).toBe(true);
      expect(JSON.stringify(started.body)).not.toContain(seeker.code);
      const asBusiness = await auth(http().post(`${API}/me/signups`), mine.body.accessToken as string).send({ kind: 'business' }).expect(201);
      expect(asBusiness.body.withTeam).toBe(false);
      const asPartner = await auth(http().post(`${API}/me/signups`), mine.body.accessToken as string).send({ kind: 'referral' }).expect(201);
      expect(asPartner.body.withTeam).toBe(false);

      const fresh = await json(http().post(`${API}/auth/pin/set`)).send({ phone: newPhone(), pin: '7315', device: device() }).expect(200);
      const free = await auth(http().post(`${API}/me/signups`), fresh.body.accessToken as string).send({ kind: 'job_seeker' }).expect(201);
      expect(free.body.withTeam).toBe(false);
    });

    it('a customer token never opens the staff route', async () => {
      const other = await json(http().post(`${API}/auth/pin/set`)).send({ phone: newPhone(), pin: '8264', device: device() }).expect(200);
      await http().post('/customer-accounts/connect-records').set('Authorization', `Bearer ${other.body.accessToken}`).send({ phone: newPhone(), reason }).expect(401);
    });
  });

  it('registers a job seeker without a code; the record says the number was not checked', async () => {
    const phone = newPhone();
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '7315', device: device() }).expect(200);
    const token = set.body.accessToken as string;
    const res = await auth(http().post(`${API}/me/register/job-seeker`), token).send({
      name: 'Pin Seeker', messageLanguage: 'kn', gender: 'female', locality: 'Indiranagar', pincode: '560038', latitude: 12.9784, longitude: 77.6408,
      travelDistanceKm: 10, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], availableFrom: '2026-12-20', lookingSince: '2026-11-01',
      minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', shiftPreference: 'any', jobType: 'full_time',
      spokenLanguages: ['Kannada'], dateOfBirth: '1995-05-17', bestTimeToCall: '09-21',
    }).expect(201);
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { code: res.body.code } });
    expect(seeker.phone).toBe(`+91${phone}`);
    expect(seeker.phoneVerified).toBe(false);
  });

  it('registers a business and a referral partner without a code; neither number counts as checked', async () => {
    const bizPhone = newPhone();
    const biz = await json(http().post(`${API}/auth/pin/set`)).send({ phone: bizPhone, pin: '8264', device: device() }).expect(200);
    const bizRes = await auth(http().post(`${API}/me/register/business`), biz.body.accessToken as string).send({
      name: `Pin Bakery ${bizPhone.slice(-4)}`, contactPersonName: 'Lakshmi', contactPersonRole: 'owner', businessType: 'bakery',
      locality: 'Jayanagar', pincode: '560041', latitude: 12.93, longitude: 77.58, noDocuments: true,
      visitPreferredAt: new Date(Date.now() + 86_400_000).toISOString(), contactMe: true,
    }).expect(201);
    const business = await prisma.business.findUniqueOrThrow({ where: { code: bizRes.body.code } });
    expect(business.phoneVerified).toBe(false);

    const refPhone = newPhone();
    const ref = await json(http().post(`${API}/auth/pin/set`)).send({ phone: refPhone, pin: '9175', device: device() }).expect(200);
    const refRes = await auth(http().post(`${API}/me/register/referral`), ref.body.accessToken as string)
      .send({ name: 'Pin Partner', type: 'individual', individualRole: 'auto_driver', whatsappPhone: refPhone, language: 'kn', locality: 'Jayanagar', pincode: '560041' })
      .expect(201);
    const referral = await prisma.referral.findUniqueOrThrow({ where: { code: refRes.body.code } });
    expect(referral.phoneVerified).toBe(false);
  });

  it('21 Dec 2026 (partner test): the payout details page and cancelling a waiting change need the PIN; the old details come back', async () => {
    const phone = newPhone();
    const set = await json(http().post(`${API}/auth/pin/set`)).send({ phone, pin: '3851', device: device() }).expect(200);
    const token = set.body.accessToken as string;
    const reg = await auth(http().post(`${API}/me/register/job-seeker`), token).send({
      name: 'Pin Payout', messageLanguage: 'kn', gender: 'male', locality: 'Jayanagar', pincode: '560041', latitude: 12.93, longitude: 77.58,
      travelDistanceKm: 10, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], availableFrom: '2026-12-20', lookingSince: '2026-11-01',
      minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', shiftPreference: 'any', jobType: 'full_time',
      spokenLanguages: ['Kannada'], dateOfBirth: '1994-03-11', bestTimeToCall: '09-21',
    }).expect(201);
    const profileId = reg.body.profileId as string;
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { code: reg.body.code }, select: { id: true } });
    const links = `${API}/me/profiles/${profileId}/links`;

    // Whoever holds the unlocked phone gets no payout page without the PIN.
    const refused = await auth(http().post(links), token).send({ purpose: 'payout_details' }).expect(403);
    expect(refused.body.code).toBe('STEP_UP_REQUIRED');
    await auth(http().post(`${API}/auth/step-up/pin`), token).send({ purpose: 'payout_details', pin: '1111' }).expect(400);
    await auth(http().post(`${API}/auth/step-up/pin`), token).send({ purpose: 'payout_details', pin: '3851' }).expect(200);
    const link = await auth(http().post(links), token).send({ purpose: 'payout_details' }).expect(201);
    expect(link.body.url).toMatch(/\/p\/payout\//);
    // The PIN is used up by that link.
    await auth(http().post(links), token).send({ purpose: 'payout_details' }).expect(403);

    // A change waiting out its 48 hours, replacing his checked UPI ID.
    const stamp4 = String(stamp).slice(-6);
    const old = await prisma.payoutAccount.create({
      data: {
        code: `PA-PO${stamp4}`, ownerType: 'job_seeker', ownerId: seeker.id, ownerNameAtEntry: 'Pin Payout', method: 'upi', maskedValue: 'pi••@okaxis',
        valueHash: `hash-old-${stamp4}`, status: 'superseded', activeFrom: new Date(Date.now() - 30 * 86_400_000),
      },
    });
    const fresh = await prisma.payoutAccount.create({
      data: {
        code: `PA-PN${stamp4}`, ownerType: 'job_seeker', ownerId: seeker.id, ownerNameAtEntry: 'Pin Payout', method: 'upi', maskedValue: 'th••@ybl',
        valueHash: `hash-new-${stamp4}`, status: 'pending_validation', activeFrom: new Date(Date.now() + 47 * 3_600_000),
        replacedAccountId: old.id, replacedAccountStatus: 'verified',
      },
    });
    try {
      const before = await auth(http().get(`${API}/me/profiles/${profileId}/payments`), token).expect(200);
      expect(before.body.payoutDetails).toMatchObject({ masked: 'th••@ybl', changeCancellable: true });
      const cancel = `${API}/me/profiles/${profileId}/payout-details/cancel-change`;
      const noPin = await auth(http().post(cancel), token).expect(403);
      expect(noPin.body.code).toBe('STEP_UP_REQUIRED');
      await auth(http().post(`${API}/auth/step-up/pin`), token).send({ purpose: 'payout_details', pin: '3851' }).expect(200);
      const done = await auth(http().post(cancel), token).expect(200);
      expect(done.body).toMatchObject({ cancelled: true, payoutDetails: { type: 'upi', masked: 'pi••@okaxis' } });
      expect(await prisma.payoutAccount.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ status: 'verified' });
      expect(await prisma.payoutAccount.findUniqueOrThrow({ where: { id: fresh.id } })).toMatchObject({ status: 'superseded', changeCancelledAt: expect.any(Date) });
      const after = await auth(http().get(`${API}/me/profiles/${profileId}/payments`), token).expect(200);
      expect(after.body.payoutDetails).toMatchObject({ masked: 'pi••@okaxis', changeCancellable: false });
      // Nothing waits any more: 409, and no PIN is asked for or used.
      const again = await auth(http().post(cancel), token).expect(409);
      expect(again.body.code).toBe('NOT_ALLOWED');
    } finally {
      await prisma.payoutAccount.deleteMany({ where: { ownerType: 'job_seeker', ownerId: seeker.id } });
    }
  });
});
