import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { MessagingService } from '../message/messaging.service';

/** One-link business onboarding (16 Dec 2026): wherever staff save a business, the one link goes to the owner on save. */
describe('one link on save: every staff entry point that creates a business', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  let send: jest.SpyInstance;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const stamp = Date.now();
  const lat = 12.5678;
  const lng = 76.5678;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const server = () => app.getHttpServer();
  let n = 0;

  const staffToken = async (role: string) => {
    const staff = await prisma.staff.create({
      data: { code: `${role.slice(0, 2).toUpperCase()}-E-${suffix}`, name: `Entry ${role}`, email: `entry_${role}_${suffix.toLowerCase()}@laboura.local`, passwordHash: await bcrypt.hash('Entry-Test-Password-1', 4), role: role as 'call_agent', status: 'active', city: 'Bengaluru' },
    });
    staffIds.push(staff.id);
    return jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email });
  };
  const verifiedPhone = async (phone: string) => {
    const sent = await otp.sendOtp(phone);
    await otp.verifyOtp(sent.requestId, (otp.getProvider() as MockOtpProvider).getCode(sent.requestId)!);
    return sent.requestId;
  };
  const save = async (token: string, extra: Record<string, unknown> = {}) => {
    n += 1;
    const phone = `${60 + n}${String(stamp).slice(-8)}`;
    return request(server()).post('/businesses').set('Authorization', `Bearer ${token}`).send({
      name: `Entry Cafe ${n} ${suffix}`, phone, otpRequestId: await verifiedPhone(phone), contactPersonName: 'Asha Rao', contactPersonRole: 'owner',
      heardFrom: 'field_visit', businessLatitude: lat + 0.001, businessLongitude: lng + 0.001, ...extra,
    });
  };

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);
    send = jest.spyOn(app.get(MessagingService), 'send');
    await prisma.area.create({ data: { name: `Entry Area ${stamp}`, nameKey: `entry area ${stamp}`, latitude: lat, longitude: lng, active: true } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const ids = (await prisma.business.findMany({ where: { name: { contains: suffix } }, select: { id: true } })).map((b) => b.id);
    businessIds.push(...ids);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.messageLog.deleteMany({ where: { subjectType: 'business', subjectId: { in: businessIds } } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await prisma.area.deleteMany({ where: { nameKey: `entry area ${stamp}` } });
    await app.close();
  });

  it.each(['field_agent', 'call_agent', 'team_lead', 'manager', 'ceo'])('%s: saving a business sends the one link to the owner and starts the journey', async (role) => {
    const token = await staffToken(role);
    // 21 Dec 2026: a senior's save names the call agent who handles the business.
    let extra: Record<string, unknown> = {};
    if (['team_lead', 'manager', 'ceo'].includes(role)) {
      const senior = await prisma.staff.findFirstOrThrow({ where: { code: `${role.slice(0, 2).toUpperCase()}-E-${suffix}` } });
      const agent = await prisma.staff.create({
        data: { code: `AG-${role.slice(0, 2).toUpperCase()}-${suffix}`, name: `Entry agent ${role}`, email: `entry_agent_${role}_${suffix.toLowerCase()}@laboura.local`, passwordHash: 'unused-in-test', role: 'call_agent', status: 'active', city: 'Bengaluru', reportsToId: senior.id, ...(role === 'team_lead' ? { teamLeadId: senior.id } : {}) },
      });
      staffIds.push(agent.id);
      extra = { forStaffId: agent.id };
    }
    const before = send.mock.calls.length;
    const res = await save(token, extra);
    expect(res.status).toBe(201);
    expect(res.body.agreementLink).toMatchObject({ sent: true, error: null });
    expect(JSON.stringify(res.body)).not.toMatch(/\/p\/agreement\//);
    const sent = send.mock.calls.slice(before).filter(([m]) => m.template === 'agreement_link' && m.subjectId === res.body.id);
    expect(sent).toHaveLength(1);
    const saved = await prisma.business.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(saved.journeyStartedAt).not.toBeNull();
    expect(saved.journeyDoneAt).toBeNull();
    const link = await prisma.publicLink.findFirstOrThrow({ where: { subjectId: res.body.id, purpose: 'business_agreement' } });
    expect(link.revokedAt).toBeNull();
  });

  it('a link that cannot be sent never undoes the saved business, and sendAgreementLink:false sends nothing', async () => {
    const staff = await prisma.staff.findFirstOrThrow({ where: { code: `CA-E-${suffix}` } });
    const token = jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email });
    const off = await save(token, { sendAgreementLink: false });
    expect(off.status).toBe(201);
    expect(off.body.agreementLink).toBeUndefined();
    expect(await prisma.publicLink.count({ where: { subjectId: off.body.id } })).toBe(0);
    const bad = await save(token, { linkChannel: 'pigeon' });
    expect(bad.status).toBe(201);
    expect(bad.body.agreementLink).toMatchObject({ sent: false });
  });

  it('owner, 19 Dec 2026: the plan the agent picks on the form is saved with the business; a wrong one saves nothing', async () => {
    const staff = await prisma.staff.findFirstOrThrow({ where: { code: `CA-E-${suffix}` } });
    const token = jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email });
    const picked = await save(token, { sendAgreementLink: false, firstHirePlan: 'guarantee' });
    expect(picked.status).toBe(201);
    const saved = await prisma.business.findUniqueOrThrow({ where: { id: picked.body.id } });
    expect(saved.firstHirePlan).toBe('guarantee');
    expect(saved.firstHirePlanChangedAt).not.toBeNull();
    const before = await prisma.business.count();
    const wrong = await save(token, { sendAgreementLink: false, firstHirePlan: 'free' });
    expect(wrong.status).toBe(400);
    expect(await prisma.business.count()).toBe(before);
  });
});
