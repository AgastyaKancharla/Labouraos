import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { AttendanceClock } from './attendance-clock';

jest.setTimeout(180000);

const shared = { at: localCalendarToUtc(2027, 7, 5, 11, 0) };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Row = { staff: { id: string }; status: string; atBusiness: { id: string | null; code: string | null; name: string } | null };

/**
 * 18 Dec 2026 (owner: "which agent is doing what"): the live board says at which shop a field agent on a visit is
 * right now — his visit started and not ended — for the CEO's "Who's doing what now" and the live boards.
 */
describe('Live board: the shop a field agent is in right now', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`.slice(-8);
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  let ceo: { id: string; role: string; code: string };
  let lead: { id: string; role: string; code: string };
  let fieldIn: { id: string; role: string; code: string };
  let fieldOut: { id: string; role: string; code: string };
  let fieldNew: { id: string; role: string; code: string };
  let caller: { id: string; role: string; code: string };

  const token = (s: { id: string; role: string; code: string }) => jwt.sign({ sub: s.id, email: `${s.id}@laboura.local`, role: s.role, code: s.code });
  const get = (s: { id: string; role: string; code: string }, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(s)}`);
  const post = (s: { id: string; role: string; code: string }, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(s)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string) {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} live`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        city: 'Bengaluru',
        teamLeadId: agent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function signInAs(person: { id: string; role: string; code: string }, status: string) {
    // Field agents save their location at login.
    const login = await post(person, '/attendance/login', person.role === 'field_agent' ? { latitude: 12.97, longitude: 77.59 } : {});
    expect([login.status, login.body?.message]).toEqual([201, undefined]);
    const set = await post(person, '/attendance/status', { status });
    expect([set.status, set.body?.message]).toEqual([201, undefined]);
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOLB');
    lead = await make('team_lead', 'TLLB', ceo.id);
    fieldIn = await make('field_agent', 'FALB', lead.id);
    fieldOut = await make('field_agent', 'FBLB', lead.id);
    fieldNew = await make('field_agent', 'FCLB', lead.id);
    caller = await make('call_agent', 'CALB', lead.id);
  });

  afterAll(async () => {
    try {
      await prisma.businessVisit.deleteMany({ where: { staffId: { in: staffIds } } });
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
      await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
      await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    } finally {
      await app.close();
    }
  });

  it('names the business of an open visit, the board name of an unregistered shop, and nothing once the visit ended', async () => {
    shared.at = localCalendarToUtc(2027, 7, 5, 10, 0);
    // On visit is set by the visit itself (check-in); the shop is read from the open visit whatever the status.
    for (const person of [fieldIn, fieldOut, fieldNew]) await signInAs(person, 'available');
    await signInAs(caller, 'available');
    const shop = await prisma.business.create({ data: { code: `BZ-LB-${stamp}`, name: 'Tumble Dry', phone: `9${stamp.padStart(9, '0')}`, ownerName: 'Owner', verificationStatus: 'lead' } });
    businessIds.push(shop.id);
    const startedAt = localCalendarToUtc(2027, 7, 5, 10, 30);
    // An open visit to a registered business, and an older visit of the same agent that ended.
    await prisma.businessVisit.create({ data: { businessId: shop.id, staffId: fieldIn.id, latitude: 12.97, longitude: 77.59, startedAt: localCalendarToUtc(2027, 7, 5, 9, 0), endedAt: localCalendarToUtc(2027, 7, 5, 9, 20), visitedAt: localCalendarToUtc(2027, 7, 5, 9, 0) } });
    await prisma.businessVisit.create({ data: { businessId: shop.id, staffId: fieldIn.id, latitude: 12.97, longitude: 77.59, startedAt, visitedAt: startedAt } });
    // A visit that ended: he is no longer there.
    await prisma.businessVisit.create({ data: { businessId: shop.id, staffId: fieldOut.id, latitude: 12.97, longitude: 77.59, startedAt, endedAt: localCalendarToUtc(2027, 7, 5, 10, 45), visitedAt: startedAt } });
    // "Visit a shop" before it is registered: the name on the board.
    await prisma.businessVisit.create({ data: { staffId: fieldNew.id, shopName: 'Art of Brass', latitude: 12.97, longitude: 77.59, startedAt, visitedAt: startedAt } });
    shared.at = localCalendarToUtc(2027, 7, 5, 11, 0);

    for (const reader of [ceo, lead]) {
      const res = await get(reader, '/attendance/live').expect(200);
      const rows = res.body.people as Row[];
      const of = (id: string) => rows.find((row) => row.staff.id === id);
      expect(of(fieldIn.id)?.atBusiness).toEqual({ id: shop.id, code: shop.code, name: 'Tumble Dry' });
      expect(of(fieldOut.id)?.atBusiness).toBeNull();
      expect(of(fieldNew.id)?.atBusiness).toEqual({ id: null, code: null, name: 'Art of Brass' });
      expect(of(caller.id)?.atBusiness).toBeNull();
    }
  });
});
