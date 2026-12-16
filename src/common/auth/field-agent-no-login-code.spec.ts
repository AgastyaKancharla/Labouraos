import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { applyTrustProxy } from '../http/trust-proxy';
import { FIELD_AGENT_LOGIN_CODE_ENV, fieldAgentLoginCodeOff } from './sign-in-roles';

/**
 * FIELD_AGENT_LOGIN_CODE=off (owner, 16 Dec 2026): a field agent signs in with staff code and password on an approved
 * phone, without a login code from a senior. The phone approval and the password still apply; call agents keep the code.
 */
describe('Field agents sign in without a login code (FIELD_AGENT_LOGIN_CODE=off)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const password = 'Field-No-Code-Password-1';
  const createdIds: string[] = [];
  let counter = 0;
  let ip = 0;
  const freshIp = () => `10.78.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
  const saved = process.env[FIELD_AGENT_LOGIN_CODE_ENV];

  async function makeAgent(role: 'field_agent' | 'call_agent', deviceStatus: 'approved' | 'pending' = 'approved') {
    counter += 1;
    const staff = await prisma.staff.create({
      data: { code: `FN-${role === 'field_agent' ? 'FA' : 'CA'}-${Date.now()}-${counter}`, name: `No code ${counter}`, passwordHash: await bcrypt.hash(password, 4), role, status: 'active' },
    });
    createdIds.push(staff.id);
    const deviceId = `fn-phone-${staff.id}`;
    await prisma.staffDevice.create({
      data: { staffId: staff.id, deviceId, label: 'Phone', platform: 'android', status: deviceStatus, approvedAt: deviceStatus === 'approved' ? new Date() : null },
    });
    return { staff, deviceId };
  }

  const login = (staffCode: string, deviceId: string, pw = password) =>
    request(app.getHttpServer()).post('/auth/login').set('X-Forwarded-For', freshIp()).send({ staffCode, password: pw, deviceId });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    applyTrustProxy(app, '1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterEach(() => {
    if (saved === undefined) delete process.env[FIELD_AGENT_LOGIN_CODE_ENV];
    else process.env[FIELD_AGENT_LOGIN_CODE_ENV] = saved;
  });

  afterAll(async () => {
    await prisma.staffSession.deleteMany({ where: { staffId: { in: createdIds } } });
    await prisma.loginCodeRequest.deleteMany({ where: { staffId: { in: createdIds } } });
    await prisma.staffDevice.deleteMany({ where: { staffId: { in: createdIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: createdIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: createdIds } } });
    await app.close();
  });

  it('reads the setting: only "off" turns the code off', () => {
    expect(fieldAgentLoginCodeOff({})).toBe(false);
    expect(fieldAgentLoginCodeOff({ [FIELD_AGENT_LOGIN_CODE_ENV]: 'on' })).toBe(false);
    expect(fieldAgentLoginCodeOff({ [FIELD_AGENT_LOGIN_CODE_ENV]: ' OFF ' })).toBe(true);
  });

  it('off: a field agent on an approved phone gets a session straight away, and the audit says why', async () => {
    process.env[FIELD_AGENT_LOGIN_CODE_ENV] = 'off';
    const { staff, deviceId } = await makeAgent('field_agent');
    const res = await login(staff.code, deviceId);
    expect(res.status).toBe(200);
    expect(res.body.status).not.toBe('awaiting_code');
    expect(typeof res.body.accessToken).toBe('string');
    expect(await prisma.loginCodeRequest.count({ where: { staffId: staff.id } })).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: staff.id, action: 'auth.login.succeeded' } });
    expect(JSON.stringify(audit)).toContain('field_agent_no_code');
  });

  it('off: a wrong password and an unapproved phone are still refused', async () => {
    process.env[FIELD_AGENT_LOGIN_CODE_ENV] = 'off';
    const approved = await makeAgent('field_agent');
    expect((await login(approved.staff.code, approved.deviceId, 'Wrong-Password-1')).status).toBe(401);
    const pending = await makeAgent('field_agent', 'pending');
    expect((await login(pending.staff.code, pending.deviceId)).status).toBe(401);
  });

  it('off: call agents still need the login code', async () => {
    process.env[FIELD_AGENT_LOGIN_CODE_ENV] = 'off';
    const { staff, deviceId } = await makeAgent('call_agent');
    const res = await login(staff.code, deviceId);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('awaiting_code');
  });

  it('on or unset: field agents keep the login code, as before', async () => {
    delete process.env[FIELD_AGENT_LOGIN_CODE_ENV];
    const { staff, deviceId } = await makeAgent('field_agent');
    const res = await login(staff.code, deviceId);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('awaiting_code');
  });
});
