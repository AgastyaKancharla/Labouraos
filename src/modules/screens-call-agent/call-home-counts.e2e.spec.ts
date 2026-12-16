import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceService } from '../attendance/attendance.service';

/** 16 Dec 2026: the Home tile reads like a phone: calls dialled, received, missed (and the team average of dialled). */
describe('Call agent Home: calls dialled, received, missed', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  let agent: { id: string; code: string };
  let other: { id: string };

  const make = async (i: number) => {
    const s = await prisma.staff.create({
      data: { code: `CH-CA-${stamp}-${i}`, name: `Home ${i}`, email: `ch-${stamp}-${i}@laboura.local`, passwordHash: await bcrypt.hash('Home-Password-1', 4), role: 'call_agent', status: 'active' },
    });
    staffIds.push(s.id);
    return s;
  };
  const call = (n: number, data: { staffId: string; direction: string; answered: boolean; providerStatus: string; createdAt?: Date }) =>
    prisma.callRecord.create({
      data: { code: `CH-CALL-${stamp}-${n}`, provider: 'mock', providerCallId: `ch-${stamp}-${n}`, direction: data.direction, staffId: data.staffId, providerStatus: data.providerStatus, answered: data.answered, durationSec: data.answered ? 30 : 0, createdAt: data.createdAt },
    });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    agent = await make(1);
    other = await make(2);
    await app.get(AttendanceService).login(agent.id, {});
  }, 120000);

  afterAll(async () => {
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `ch-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.attendanceDay?.deleteMany?.({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('counts dialled (answered or not, never a refused one), received (answered incoming) and missed (handed to him today)', async () => {
    const yesterday = new Date(Date.now() - 36 * 60 * 60_000);
    await call(1, { staffId: agent.id, direction: 'outbound', answered: true, providerStatus: 'completed' });
    await call(2, { staffId: agent.id, direction: 'outbound', answered: false, providerStatus: 'no_answer' });
    await call(3, { staffId: agent.id, direction: 'outbound', answered: false, providerStatus: 'failed' });
    await call(4, { staffId: agent.id, direction: 'outbound', answered: true, providerStatus: 'completed', createdAt: yesterday });
    await call(5, { staffId: agent.id, direction: 'inbound', answered: true, providerStatus: 'completed' });
    await call(6, { staffId: other.id, direction: 'outbound', answered: true, providerStatus: 'completed' });
    await prisma.callbackTask.create({ data: { callId: `ch-${stamp}-1`, phone: '+919000000001', status: 'assigned', assignedToStaffId: agent.id, assignedAt: new Date() } });
    await prisma.callbackTask.create({ data: { callId: `ch-${stamp}-2`, phone: '+919000000002', status: 'assigned', assignedToStaffId: agent.id, assignedAt: new Date() } });
    await prisma.callbackTask.create({ data: { callId: `ch-${stamp}-3`, phone: '+919000000003', status: 'assigned', assignedToStaffId: other.id, assignedAt: new Date() } });
    await prisma.callbackTask.create({ data: { callId: `ch-${stamp}-4`, phone: '+919000000004', status: 'assigned', assignedToStaffId: agent.id, assignedAt: yesterday } });

    const res = await request(app.getHttpServer()).get('/call-work/home').set('Authorization', `Bearer ${jwt.sign({ sub: agent.id, role: 'call_agent', code: agent.code, email: null })}`);
    expect(res.status).toBe(200);
    expect(res.body.today).toMatchObject({ callsDialled: 2, callsReceived: 1, callsMissed: 2 });
    // The old figure stays for other readers: every answered call today (outgoing 1 + incoming 1).
    expect(res.body.today.callsAnswered).toBe(2);
    expect(typeof res.body.today.teamAverage.callsDialled).toBe('number');
    expect(typeof res.body.today.teamAverage.callsAnswered).toBe('number');
  });
});
