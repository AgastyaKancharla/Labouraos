import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { OTP_PROVIDER } from '../../common/otp/otp.interface';
import { CodeNotDeliveredException } from '../../common/otp/off-otp.provider';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_SIGNUP_CODE_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerPinService } from './customer-pin.service';

jest.setTimeout(240000);

const API = '/customer-api/v1';

/**
 * A code once, then the PIN only (owner, 25 Dec 2026; switch app_signup_code). Against a real database, with the
 * pretend code sender. The switch is turned on for this app instance alone: other test files share the database.
 */
describe('Customer PIN sign-in with a code before the PIN', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: MockOtpProvider;
  let pins: CustomerPinService;
  let codesOn = true;
  const stamp = Date.now();
  let seq = 0;
  const phones: string[] = [];
  const savedMode = process.env.CUSTOMER_SIGNIN_MODE;
  let installation = '';
  const staff = { id: 'staff-test', role: 'team_lead' };
  const reason = 'Checked name and date of birth on a call';

  function newPhone(): string {
    seq += 1;
    const digits = `7${String((stamp + seq * 7919) % 1_000_000_000).padStart(9, '0')}`;
    phones.push(`+91${digits}`);
    return digits;
  }

  const http = () => request(app.getHttpServer());
  const json = (r: request.Test, from = installation) => r.set('Accept', 'application/json').set('X-Laboura-Installation', from);
  const auth = (r: request.Test, token: string) => json(r).set('Authorization', `Bearer ${token}`);
  const start = async (phone: string) => (await json(http().post(`${API}/auth/pin/start`)).send({ phone }).expect(200)).body;
  const send = (phone: string, body: Record<string, unknown> = {}) => json(http().post(`${API}/auth/pin/code/send`)).send({ phone, ...body });
  const check = (phone: string, requestId: string, code: string) => json(http().post(`${API}/auth/pin/code/check`)).send({ phone, requestId, code });
  const setPin = (phone: string, pin: string, otpRequestId?: string, from = installation) =>
    json(http().post(`${API}/auth/pin/set`), from).send({ phone, pin, pinAgain: pin, ...(otpRequestId ? { otpRequestId } : {}), device: { installationId: from, platform: 'android' } });
  const signIn = (phone: string, pin: string) => json(http().post(`${API}/auth/pin/verify`)).send({ phone, pin, device: { installationId: installation, platform: 'android' } });
  const wrongOf = (code: string) => (code === '111111' ? '222222' : '111111');
  /** A checked code for this number, ready to set a PIN with. */
  const proven = async (phone: string): Promise<string> => {
    const { requestId } = (await send(phone).expect(200)).body as { requestId: string };
    await check(phone, requestId, otp.getCode(requestId)!).expect(200);
    return requestId;
  };
  const account = (phone: string) => prisma.customerAccount.findUniqueOrThrow({ where: { phone: `+91${phone}` } });
  let n = 0;
  const officeSeeker = (phone: string) => {
    n += 1;
    return prisma.jobSeeker.create({
      data: { code: `JS-K${String(stamp).slice(-5)}${n}`, name: 'Call Record', phone: `+91${phone}`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' },
      select: { id: true, code: true },
    });
  };
  const seekerForm = {
    name: 'Code Seeker', messageLanguage: 'kn', gender: 'female', locality: 'Indiranagar', pincode: '560038', latitude: 12.9784, longitude: 77.6408,
    travelDistanceKm: 10, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], availableFrom: '2026-12-28', lookingSince: '2026-11-01',
    minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', shiftPreference: 'any', jobType: 'full_time',
    spokenLanguages: ['Kannada'], dateOfBirth: '1995-05-17', bestTimeToCall: '09-21',
  };

  beforeAll(async () => {
    process.env.CUSTOMER_SIGNIN_MODE = 'pin';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OTP_PROVIDER) as MockOtpProvider;
    pins = app.get(CustomerPinService);
    const switches = app.get(RuntimeSwitchService);
    const real = switches.isOn.bind(switches);
    jest.spyOn(switches, 'isOn').mockImplementation(async (key: string) => (key === APP_SIGNUP_CODE_SWITCH ? codesOn : real(key)));
  });

  beforeEach(() => {
    codesOn = true;
    seq += 1;
    // A new phone (and address) each time, so the hourly limits of one test do not reach the next.
    installation = `code-${stamp}-${seq}`;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (savedMode === undefined) delete process.env.CUSTOMER_SIGNIN_MODE;
    else process.env.CUSTOMER_SIGNIN_MODE = savedMode;
    const ids = (await prisma.customerAccount.findMany({ where: { phone: { in: phones } }, select: { id: true } })).map((a) => a.id);
    await prisma.signupTracker.deleteMany({ where: { accountId: { in: ids } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: ids } } });
    await prisma.jobSeeker.deleteMany({ where: { phone: { in: phones } } });
    await app.close();
  });

  it('switch off: nothing changes, and no code can be asked for', async () => {
    codesOn = false;
    const phone = newPhone();
    expect((await json(http().get(`${API}/config`)).expect(200)).body).toMatchObject({ signInMode: 'pin', pinNeedsCode: false });
    expect(await start(phone)).toEqual({ state: 'create_pin' });
    expect((await send(phone).expect(409)).body.code).toBe('SIGN_IN_BY_PIN');
    await setPin(phone, '4826').expect(200);
    expect((await account(phone)).phoneVerifiedAt).toBeNull();
  });

  it('waiting to be deleted, the app installed again: the PIN alone is refused, a WhatsApp code opens it (28 Dec 2026)', async () => {
    const phone = newPhone();
    await setPin(phone, '4826', await proven(phone)).expect(200);
    await prisma.customerAccount.update({ where: { phone: `+91${phone}` }, data: { status: 'deletion_requested' } });
    // The phone it was made on still opens it with the PIN.
    await signIn(phone, '4826').expect(200);
    installation = `${installation}-again`;
    expect((await signIn(phone, '4826').expect(409)).body.code).toBe('DELETION_PENDING');
    const opened = (await setPin(phone, '5937', await proven(phone)).expect(200)).body;
    // It opens, and the request still waits: the person finishes or stops it.
    expect((await account(phone)).status).toBe('deletion_requested');
    await auth(http().get(`${API}/me/deletion`), opened.accessToken).expect(200);
    await signIn(phone, '5937').expect(200);
  });

  describe('what the number already has, said after the right code (owner, 26 Dec 2026)', () => {
    it('no account and no office record: an empty list; a wrong code says nothing', async () => {
      const phone = newPhone();
      const { requestId } = (await send(phone).expect(200)).body as { requestId: string };
      const code = otp.getCode(requestId)!;
      expect((await check(phone, requestId, wrongOf(code)).expect(400)).body.found).toBeUndefined();
      expect((await check(phone, requestId, code).expect(200)).body).toEqual({ checked: true, found: [] });
    });

    it('registered by the team: the person sees that profile, and the PIN opens the same one', async () => {
      const phone = newPhone();
      const seeker = await officeSeeker(phone);
      const { requestId } = (await send(phone).expect(200)).body as { requestId: string };
      const answer = (await check(phone, requestId, otp.getCode(requestId)!).expect(200)).body;
      expect(answer.found).toEqual([{ kind: 'job_seeker', name: 'Call Record', work: null, area: null, photoUrl: null }]);
      const session = (await setPin(phone, '4826', requestId).expect(200)).body;
      expect(session.account.profiles).toHaveLength(1);
      expect((await prisma.customerProfile.findFirstOrThrow({ where: { jobSeekerId: seeker.id } })).linkedVia).toBe('phone_match');
      // "Forgot PIN" later: still one profile, the same one, not twice.
      const again = await send(phone).expect(200);
      expect((await check(phone, again.body.requestId, otp.getCode(again.body.requestId)!).expect(200)).body.found).toHaveLength(1);
    });

    it("a record that belongs to another account is not shown", async () => {
      const mine = newPhone();
      const seeker = await officeSeeker(mine);
      const other = await prisma.customerAccount.create({ data: { phone: `+91${newPhone()}`, createdVia: 'pin', language: 'en' } });
      await prisma.customerProfile.create({ data: { accountId: other.id, kind: 'job_seeker', jobSeekerId: seeker.id, role: 'self', linkedVia: 'staff_confirmed' } });
      const { requestId } = (await send(mine).expect(200)).body as { requestId: string };
      expect((await check(mine, requestId, otp.getCode(requestId)!).expect(200)).body.found).toEqual([]);
    });
  });

  it('sign-up: the code comes first, once; after that the PIN alone signs in', async () => {
    const phone = newPhone();
    expect((await json(http().get(`${API}/config`)).expect(200)).body).toMatchObject({ signInMode: 'pin', pinNeedsCode: true });
    expect(await start(phone)).toEqual({ state: 'create_pin', codeNeeded: true });
    // No code, no PIN: a stranger cannot take the number.
    expect((await setPin(phone, '4826').expect(403)).body.code).toBe('PIN_CODE_NEEDED');
    expect(await prisma.customerAccount.findUnique({ where: { phone: `+91${phone}` } })).toBeNull();

    const sent = await send(phone).expect(200);
    expect(sent.body).toEqual({ requestId: expect.any(String), resendAvailableAt: expect.any(String), resendsLeft: 3 });
    const requestId = sent.body.requestId as string;
    const code = otp.getCode(requestId)!;
    const wrong = await check(phone, requestId, wrongOf(code)).expect(400);
    expect(wrong.body).toMatchObject({ code: 'OTP_INVALID', attemptsLeft: expect.any(Number) });
    // Sent but not typed right yet: still no PIN.
    expect((await setPin(phone, '4826', requestId).expect(400)).body.code).toBe('OTP_EXPIRED');
    const ok = await check(phone, requestId, code).expect(200);
    // The code alone opens no session.
    expect(ok.body).toEqual({ checked: true, found: [] });

    // A PIN that is refused does not use up the code.
    await setPin(phone, '1234', requestId).expect(400);
    const set = await setPin(phone, '4826', requestId).expect(200);
    expect(set.body.next).toBe('choose_role');
    expect(set.body.account).toMatchObject({ phoneVerified: true, pinSet: true, signInMethods: ['phone'] });

    expect(await start(phone)).toEqual({ state: 'enter_pin', resetByCode: true });
    // A sign-in on the same phone replaces the session from before.
    const later = await signIn(phone, '4826').expect(200);
    // One code sets one PIN.
    expect((await setPin(phone, '5937', requestId).expect(400)).body.code).toBe('OTP_EXPIRED');
    expect((await setPin(phone, '5937').expect(409)).body.code).toBe('PIN_ALREADY_SET');

    // The record made in the app says the number was checked.
    const res = await auth(http().post(`${API}/me/register/job-seeker`), later.body.accessToken as string).send(seekerForm).expect(201);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { code: res.body.code } })).phoneVerified).toBe(true);
  });

  it('a code works only for the number and the phone that asked for it', async () => {
    const phone = newPhone();
    const requestId = await proven(phone);
    expect((await setPin(newPhone(), '4826', requestId).expect(400)).body.code).toBe('OTP_EXPIRED');
    expect((await setPin(phone, '4826', requestId, `${installation}-thief`).expect(400)).body.code).toBe('OTP_EXPIRED');
    // The other code routes stay shut in PIN mode.
    expect((await json(http().post(`${API}/auth/otp/send`)).send({ phone }).expect(409)).body.code).toBe('SIGN_IN_BY_PIN');
    const asSignIn = await json(http().post(`${API}/auth/otp/verify`)).send({ phone, requestId, code: '123456' }).expect(400);
    expect(asSignIn.body.code).toBe('OTP_INVALID');
    await setPin(phone, '4826', requestId).expect(200);
  });

  it('a person registered on a call finds their own record after the code', async () => {
    const phone = newPhone();
    const seeker = await officeSeeker(phone);
    const set = await setPin(phone, '4826', await proven(phone)).expect(200);
    expect(set.body.next).toBe('home');
    expect(set.body.linked).toEqual([expect.objectContaining({ kind: 'job_seeker', code: seeker.code, linkedVia: 'phone_match' })]);
  });

  it('a record the team makes after the sign-up joins when the person picks that kind', async () => {
    const phone = newPhone();
    const set = await setPin(phone, '4826', await proven(phone)).expect(200);
    await officeSeeker(phone);
    const started = await auth(http().post(`${API}/me/signups`), set.body.accessToken as string).send({ kind: 'job_seeker' }).expect(409);
    expect(started.body).toMatchObject({ code: 'PROFILE_EXISTS', profileId: expect.any(String) });
  });

  it('28 Dec: a record the team makes later joins at the next PIN sign-in, once', async () => {
    const phone = newPhone();
    await setPin(phone, '4826', await proven(phone)).expect(200);
    const seeker = await officeSeeker(phone);
    const first = (await signIn(phone, '4826').expect(200)).body;
    expect(first.linked).toEqual([expect.objectContaining({ kind: 'job_seeker', code: seeker.code, linkedVia: 'phone_match' })]);
    expect(first.account.profiles).toHaveLength(1);
    expect((await signIn(phone, '4826').expect(200)).body.linked ?? []).toEqual([]);
    expect(await prisma.customerProfile.count({ where: { jobSeekerId: seeker.id } })).toBe(1);
  });

  it('28 Dec: a number nobody proved links nothing at sign-in', async () => {
    codesOn = false;
    const phone = newPhone();
    await setPin(phone, '4826').expect(200);
    const seeker = await officeSeeker(phone);
    expect((await signIn(phone, '4826').expect(200)).body.linked ?? []).toEqual([]);
    codesOn = true;
    expect((await signIn(phone, '4826').expect(403)).body.code).toBe('PIN_CODE_NEEDED');
    expect(await prisma.customerProfile.count({ where: { jobSeekerId: seeker.id } })).toBe(0);
  });

  it('28 Dec: a number staff checked gets its office record with the PIN, and no "with our team" wall', async () => {
    const phone = newPhone();
    const seeker = await officeSeeker(phone);
    await pins.allowPinReset(staff, { phone, reason });
    const set = (await setPin(phone, '4826').expect(200)).body;
    expect(set.linked).toEqual([expect.objectContaining({ code: seeker.code, linkedVia: 'staff_confirmed' })]);
    const started = await auth(http().post(`${API}/me/signups`), set.accessToken as string).send({ kind: 'job_seeker' }).expect(409);
    expect(started.body.code).toBe('PROFILE_EXISTS');
  });

  it('28 Dec: a staff-checked number gets a record made later when that kind is picked', async () => {
    const phone = newPhone();
    await pins.allowPinReset(staff, { phone, reason });
    const set = (await setPin(phone, '4826').expect(200)).body;
    const seeker = await officeSeeker(phone);
    await auth(http().post(`${API}/me/signups`), set.accessToken as string).send({ kind: 'job_seeker' }).expect(409);
    expect((await prisma.customerProfile.findFirstOrThrow({ where: { jobSeekerId: seeker.id } })).linkedVia).toBe('staff_confirmed');
  });

  it('28 Dec: a link cut because the number was corrected is made again for the new number, as the same row', async () => {
    const before = newPhone();
    const seeker = await officeSeeker(before);
    const old = (await setPin(before, '4826', await proven(before)).expect(200)).body;
    const profileId = old.account.profiles[0].id as string;
    const after = newPhone();
    await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { phone: `+91${after}` } });
    // The old account's next request cuts its link.
    await auth(http().get(`${API}/me/profiles/${profileId}/home`), old.accessToken as string).expect(404);
    const { requestId } = (await send(after).expect(200)).body as { requestId: string };
    expect((await check(after, requestId, otp.getCode(requestId)!).expect(200)).body.found).toEqual([expect.objectContaining({ kind: 'job_seeker' })]);
    const mine = (await setPin(after, '4826', requestId).expect(200)).body;
    expect(mine.account.profiles.map((p: { id: string }) => p.id)).toEqual([profileId]);
    expect(await prisma.customerProfile.findUniqueOrThrow({ where: { id: profileId } })).toMatchObject({ accountId: mine.account.id, status: 'active', revokedAt: null, linkedVia: 'phone_match' });
    await auth(http().get(`${API}/me/profiles/${profileId}/home`), old.accessToken as string).expect(404);
  });

  it('28 Dec: a record active on another account is never moved', async () => {
    const phone = newPhone();
    const seeker = await officeSeeker(phone);
    const other = await prisma.customerAccount.create({ data: { phone: `+91${newPhone()}`, createdVia: 'pin', language: 'en' } });
    const theirs = await prisma.customerProfile.create({ data: { accountId: other.id, kind: 'job_seeker', jobSeekerId: seeker.id, role: 'self', linkedVia: 'staff_confirmed' } });
    const set = (await setPin(phone, '4826', await proven(phone)).expect(200)).body;
    expect(set.linked ?? []).toEqual([]);
    expect((await signIn(phone, '4826').expect(200)).body.linked ?? []).toEqual([]);
    expect((await prisma.customerProfile.findUniqueOrThrow({ where: { id: theirs.id } })).accountId).toBe(other.id);
  });

  it('28 Dec: before the code the answers are the same with or without an office record; an extra WhatsApp number opens nothing', async () => {
    const known = newPhone();
    await officeSeeker(known);
    const unknown = newPhone();
    expect(await start(known)).toEqual(await start(unknown));
    const sentKnown = (await send(known).expect(200)).body;
    const sentUnknown = (await send(unknown).expect(200)).body;
    expect(Object.keys(sentKnown).sort()).toEqual(Object.keys(sentUnknown).sort());

    const whatsapp = newPhone();
    const seeker = await officeSeeker(newPhone());
    await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { whatsappPhone: `+91${whatsapp}` } });
    const { requestId } = (await send(whatsapp).expect(200)).body as { requestId: string };
    expect((await check(whatsapp, requestId, otp.getCode(requestId)!).expect(200)).body.found).toEqual([]);
    expect((await setPin(whatsapp, '4826', requestId).expect(200)).body.linked ?? []).toEqual([]);
  });

  it('28 Dec: a banned job seeker is linked like any other and Home opens', async () => {
    const phone = newPhone();
    const seeker = await officeSeeker(phone);
    await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { status: 'banned' } });
    const set = (await setPin(phone, '4826', await proven(phone)).expect(200)).body;
    const home = (await auth(http().get(`${API}/me/profiles/${set.account.profiles[0].id}/home`), set.accessToken as string).expect(200)).body;
    expect(home).toMatchObject({ kind: 'job_seeker', status: 'banned', money: { state: 'unpaid', paidPaise: 0, leftPaise: 0, balanceRequest: null } });
  });

  it('a PIN made before codes: the old PIN stops, the code comes once, and the old phone is signed out', async () => {
    codesOn = false;
    const phone = newPhone();
    const seeker = await officeSeeker(phone);
    const old = await setPin(phone, '4826').expect(200);
    const id = (await account(phone)).id;
    codesOn = true;
    expect(await start(phone)).toEqual({ state: 'create_pin', codeNeeded: true });
    expect((await signIn(phone, '4826').expect(403)).body.code).toBe('PIN_CODE_NEEDED');
    const set = await setPin(phone, '5937', await proven(phone)).expect(200);
    expect(set.body.account.id).toBe(id);
    expect(set.body.linked).toEqual([expect.objectContaining({ code: seeker.code })]);
    await auth(http().get(`${API}/me`), old.body.accessToken as string).expect(401);
    await signIn(phone, '5937').expect(200);
  });

  it('forgot PIN, also while locked: a code and a new PIN, with no call', async () => {
    const phone = newPhone();
    const first = await setPin(phone, '4826', await proven(phone)).expect(200);
    for (let i = 0; i < 4; i += 1) await signIn(phone, '0007').expect(400);
    await signIn(phone, '0007').expect(429);
    expect(await start(phone)).toEqual({ state: 'locked', lockedUntil: expect.any(String), resetByCode: true });
    expect((await setPin(phone, '5937').expect(429)).body.code).toBe('PIN_LOCKED');
    await setPin(phone, '5937', await proven(phone)).expect(200);
    await auth(http().get(`${API}/me`), first.body.accessToken as string).expect(401);
    await signIn(phone, '5937').expect(200);
    const log = await prisma.auditLog.findFirst({ where: { action: 'customer.pin_reset_done', entityCode: (await account(phone)).id } });
    expect(log?.after).toMatchObject({ proof: 'code' });
  });

  it('no WhatsApp: the code is refused plainly, staff help makes the account, and no code is asked for later', async () => {
    const phone = newPhone();
    const sender = jest.spyOn(otp, 'sendOtp').mockRejectedValueOnce(new CodeNotDeliveredException());
    expect((await send(phone).expect(409)).body.code).toBe('CODE_NOT_DELIVERED');
    sender.mockRestore();

    await pins.allowPinReset(staff, { phone, reason });
    expect(await start(phone)).toEqual({ state: 'create_pin' });
    const set = await setPin(phone, '4826').expect(200);
    // Checked by staff, not by a code; and it is no way to sign in.
    expect(set.body.account).toMatchObject({ phoneVerified: false, signInMethods: [] });
    expect(await start(phone)).toEqual({ state: 'enter_pin', resetByCode: true });
    await signIn(phone, '4826').expect(200);
  });

  it('the 30 minutes pass with no PIN: the number asks for a code again', async () => {
    const phone = newPhone();
    const { accountId } = await pins.allowPinReset(staff, { phone, reason });
    await prisma.customerAccount.update({ where: { id: accountId }, data: { pinSetupAllowedUntil: new Date(Date.now() - 60_000) } });
    expect(await start(phone)).toEqual({ state: 'create_pin', codeNeeded: true });
    expect((await setPin(phone, '4826').expect(403)).body.code).toBe('PIN_CODE_NEEDED');
  });

  it('a blocked account gets no code', async () => {
    const phone = newPhone();
    await prisma.customerAccount.create({ data: { phone: `+91${phone}`, createdVia: 'pin', language: 'en', status: 'blocked' } });
    expect(await start(phone)).toEqual({ state: 'needs_help' });
    expect((await send(phone).expect(403)).body.code).toBe('PIN_NEEDS_HELP');
  });

  it('too many codes: a wait in plain words, not a dead end', async () => {
    const phone = newPhone();
    // 28 Dec 2026: the mock check is never asked for (the app has none to show).
    for (let i = 0; i < 5; i += 1) await send(phone).expect(200);
    expect((await send(phone).expect(429)).body).toMatchObject({ code: 'OTP_LIMIT', retryAfterSeconds: expect.any(Number) });
    // The same installation may still ask for another number (10 an hour).
    await send(newPhone()).expect(200);
  });

  it('someone signed in on a number nobody checked is asked for the code once the switch is on', async () => {
    codesOn = false;
    const phone = newPhone();
    const first = (await setPin(phone, '4826').expect(200)).body as { refreshToken: string };
    const renewed = (await json(http().post(`${API}/auth/refresh`)).send({ refreshToken: first.refreshToken }).expect(200)).body as { refreshToken: string };
    codesOn = true;
    expect((await json(http().post(`${API}/auth/refresh`)).send({ refreshToken: renewed.refreshToken }).expect(401)).body.code).toBe('CUSTOMER_REFRESH_INVALID');
    // A number that was checked stays signed in.
    const other = newPhone();
    const good = (await setPin(other, '4826', await proven(other)).expect(200)).body as { refreshToken: string };
    await json(http().post(`${API}/auth/refresh`)).send({ refreshToken: good.refreshToken }).expect(200);
  });

  it('back to a code at every sign-in: the first code throws out whoever took the number with a PIN', async () => {
    codesOn = false;
    const phone = newPhone();
    const stranger = (await setPin(phone, '4826').expect(200)).body as { accessToken: string; refreshToken: string };
    process.env.CUSTOMER_SIGNIN_MODE = 'otp';
    try {
      const owner = `${installation}-owner`;
      const { requestId } = (await json(http().post(`${API}/auth/otp/send`), owner).send({ phone }).expect(200)).body as { requestId: string };
      await json(http().post(`${API}/auth/otp/verify`), owner).send({ phone, requestId, code: otp.getCode(requestId)!, device: { installationId: owner, platform: 'android' } }).expect(200);
      await auth(http().get(`${API}/me`), stranger.accessToken).expect(401);
      await json(http().post(`${API}/auth/refresh`)).send({ refreshToken: stranger.refreshToken }).expect(401);
      expect((await account(phone)).pinHash).toBeNull();
    } finally {
      process.env.CUSTOMER_SIGNIN_MODE = 'pin';
    }
  });
});
