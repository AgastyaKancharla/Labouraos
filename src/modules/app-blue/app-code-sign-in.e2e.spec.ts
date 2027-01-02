import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { OTP_PROVIDER } from '../../common/otp/otp.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_CODE_SIGN_IN_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

jest.setTimeout(60000);

const API = '/customer-api/v1';

/** Number and WhatsApp code, no PIN (docs/customer-app-api.md §30.1; switch app_code_sign_in), on a server that signs in by PIN. */
describe('Sign-in by code only, beside the PIN', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: MockOtpProvider;
  let on = false;
  const savedMode = process.env.CUSTOMER_SIGNIN_MODE;
  const stamp = Date.now();
  const phones: string[] = [];
  let installation = '';

  const http = () => request(app.getHttpServer());
  const json = (r: request.Test) => r.set('Accept', 'application/json').set('X-Laboura-Installation', installation);
  const auth = (r: request.Test, token: string) => json(r).set('Authorization', `Bearer ${token}`);
  const device = () => ({ installationId: installation, platform: 'android' });
  const newPhone = () => {
    const digits = `7${String((stamp + (phones.length + 1) * 6101) % 1_000_000_000).padStart(9, '0')}`;
    phones.push(`+91${digits}`);
    return digits;
  };
  const send = (phone: string) => json(http().post(`${API}/auth/otp/send`)).send({ phone });
  const signIn = async (phone: string) => {
    const { requestId } = (await send(phone).expect(200)).body as { requestId: string };
    return (await json(http().post(`${API}/auth/otp/verify`)).send({ phone, requestId, code: otp.getCode(requestId), device: device() }).expect(200)).body as { accessToken: string; account: { phoneVerified: boolean; pinSet: boolean } };
  };

  beforeAll(async () => {
    process.env.CUSTOMER_SIGNIN_MODE = 'pin';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OTP_PROVIDER) as MockOtpProvider;
    const switches = app.get(RuntimeSwitchService);
    const real = switches.isOn.bind(switches);
    jest.spyOn(switches, 'isOn').mockImplementation(async (key: string) => (key === APP_CODE_SIGN_IN_SWITCH ? on : real(key)));
  });

  beforeEach(() => {
    installation = `code-only-${stamp}-${phones.length}`;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    if (savedMode === undefined) delete process.env.CUSTOMER_SIGNIN_MODE;
    else process.env.CUSTOMER_SIGNIN_MODE = savedMode;
    await prisma.customerAccount.deleteMany({ where: { phone: { in: phones } } });
    await app.close();
  });

  it('off: as today, config says no and a sign-in code is refused', async () => {
    expect((await json(http().get(`${API}/config`)).expect(200)).body).toMatchObject({ signInMode: 'pin', codeSignIn: false });
    expect((await send(newPhone()).expect(409)).body.code).toBe('SIGN_IN_BY_PIN');
  });

  it('on: the code opens a session without a PIN, and sensitive steps take a code', async () => {
    on = true;
    expect((await json(http().get(`${API}/config`)).expect(200)).body).toMatchObject({ signInMode: 'pin', codeSignIn: true });
    const phone = newPhone();
    const session = await signIn(phone);
    expect(session.account).toMatchObject({ phoneVerified: true, pinSet: false });
    await auth(http().get(`${API}/me`), session.accessToken).expect(200);
    const { requestId } = (await auth(http().post(`${API}/auth/step-up/send`), session.accessToken).send({ purpose: 'change_phone' }).expect(200)).body as { requestId: string };
    await auth(http().post(`${API}/auth/step-up/verify`), session.accessToken).send({ purpose: 'change_phone', requestId, code: otp.getCode(requestId) }).expect(200);
  });

  it('nobody can set a first PIN on a number that signs in by code; a PIN that is there keeps working', async () => {
    on = true;
    const phone = newPhone();
    await signIn(phone);
    const pin = (path: string, body: object) => json(http().post(`${API}/auth/pin/${path}`)).send({ phone, device: device(), ...body });
    expect((await pin('start', {}).expect(200)).body.state).toBe('needs_help');
    expect((await pin('set', { pin: '4826', pinAgain: '4826' }).expect(403)).body.code).toMatch(/^PIN_/);

    on = false;
    const older = newPhone();
    await json(http().post(`${API}/auth/pin/set`)).send({ phone: older, pin: '4826', pinAgain: '4826', device: device() }).expect(200);
    on = true;
    await json(http().post(`${API}/auth/pin/verify`)).send({ phone: older, pin: '4826', device: device() }).expect(200);
    // The same account by code: one account, not two.
    await signIn(older);
    expect(await prisma.customerAccount.count({ where: { phone: `+91${older}` } })).toBe(1);
  });
});
