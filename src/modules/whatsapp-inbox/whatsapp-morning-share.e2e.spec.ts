import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { AttendanceClock } from '../attendance/attendance-clock';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { WhatsAppInboxService } from './whatsapp-inbox.service';

/** Thursday 20 May 2027: a date no other suite opens attendance days on. 20:00 IST. */
const DAY = new Date('2027-05-20T00:00:00.000Z');
const NEXT = new Date('2027-05-21T00:00:00.000Z');
const AT_2000 = new Date('2027-05-20T14:30:00.000Z');
const NEXT_1030 = new Date('2027-05-21T05:00:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = AT_2000;
  now(): Date {
    return this.at;
  }
}

/**
 * Owner, 19 Dec 2026: an agent forgot to log out and every evening chat went to her. Now: after shift hours nobody
 * gets new chats; chats the software gave someone who is gone, with no reply, go back to waiting; the morning share-out
 * hands them to whoever logs in; and a Team Lead, Manager or the CEO can log a person out.
 */
describe('WhatsApp after hours, back to waiting, and Log out a person', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  const clock = new FrozenClock();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  type S = { id: string; role: string; code: string };
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  let tl: S;
  let otherTl: S;
  let agentA: S;

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `MS-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Share ${role} ${i}`, email: `ms-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Share-Password-1', 4), role, status: 'active',
        teamLeadId: boss && role === 'call_agent' ? boss.id : null, reportsToId: boss?.id ?? null,
        shiftStart: role === 'call_agent' ? '09:30' : null, shiftEnd: role === 'call_agent' ? '18:30' : null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function chat(over: { assignedStaffId?: string | null; assignedAt?: Date | null; assignmentReason?: string | null } = {}) {
    const phone = `+9175${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(phone);
    return prisma.whatsAppConversation.create({
      data: {
        phone, status: 'open', openedAt: clock.now(), lastInboundAt: clock.now(), waitingSince: clock.now(),
        assignedStaffId: over.assignedStaffId ?? null, assignedAt: over.assignedAt ?? null, assignmentReason: over.assignmentReason ?? null,
      },
    });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(new MockWhatsAppProvider())
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .overrideProvider(AttendanceClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    inbox = app.get(WhatsAppInboxService);
    tl = await makeStaff('team_lead');
    otherTl = await makeStaff('team_lead');
    agentA = await makeStaff('call_agent', tl);
    // She logged in at 09:30 and never logged out.
    await prisma.attendanceDay.create({ data: { staffId: agentA.id, date: DAY, loginAt: new Date('2027-05-20T04:00:00.000Z'), dayType: 'open' } });
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('after her shift (she forgot to log out): new chats wait; ones given to her with no reply go back to waiting; ones she answered stay', async () => {
    const fresh = await chat();
    const givenEarlier = await chat({ assignedStaffId: agentA.id, assignedAt: new Date(AT_2000.getTime() - 90 * MIN), assignmentReason: 'fair_share' });
    const answered = await chat({ assignedStaffId: agentA.id, assignedAt: new Date(AT_2000.getTime() - 90 * MIN), assignmentReason: 'fair_share' });
    await prisma.whatsAppMessage.create({ data: { conversationId: answered.id, direction: 'out', kind: 'text', body: 'Hello', status: 'sent', sentByStaffId: agentA.id, createdAt: new Date(AT_2000.getTime() - 60 * MIN) } });
    const own = await chat({ assignedStaffId: agentA.id, assignedAt: new Date(AT_2000.getTime() - 90 * MIN), assignmentReason: 'own_agent' });
    await inbox.sweep(clock.now());
    const get = (id: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { id } });
    expect((await get(fresh.id)).assignedStaffId).toBeNull();
    expect(await get(givenEarlier.id)).toMatchObject({ assignedStaffId: null, assignmentReason: null });
    expect((await get(answered.id)).assignedStaffId).toBe(agentA.id);
    expect((await get(own.id)).assignedStaffId).toBe(agentA.id);
  });

  it('a Team Lead logs her out: the day ends and every session ends; another Team Lead cannot, nor can she herself', async () => {
    await prisma.staffSession.create({
      data: { staffId: agentA.id, tokenHash: `ms-${stamp}`, expiresAt: new Date(AT_2000.getTime() + 60 * MIN), absoluteExpiresAt: new Date(AT_2000.getTime() + 120 * MIN) },
    });
    await request(app.getHttpServer()).post(`/attendance/people/${agentA.id}/log-out`).set('Authorization', bearer(otherTl)).send({}).expect(404);
    await request(app.getHttpServer()).post(`/attendance/people/${agentA.id}/log-out`).set('Authorization', bearer(agentA)).send({}).expect(403);
    const res = await request(app.getHttpServer()).post(`/attendance/people/${agentA.id}/log-out`).set('Authorization', bearer(tl)).send({ reason: 'Went home without logging out' }).expect(200);
    expect(res.body.loggedOut).toBe(true);
    const day = await prisma.attendanceDay.findFirstOrThrow({ where: { staffId: agentA.id, date: DAY } });
    expect(day.logoutAt).not.toBeNull();
    expect(await prisma.staffSession.count({ where: { staffId: agentA.id, revokedAt: null } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { actorId: tl.id, action: 'attendance.logged_out_by_senior' } })).toBe(1);
    // Nothing open any more.
    await request(app.getHttpServer()).post(`/attendance/people/${agentA.id}/log-out`).set('Authorization', bearer(tl)).send({}).expect(400);
  });

  it('next morning after the wait, the waiting chats go to whoever is logged in', async () => {
    clock.at = NEXT_1030;
    await prisma.attendanceDay.create({ data: { staffId: agentA.id, date: NEXT, loginAt: new Date('2027-05-21T04:00:00.000Z'), dayType: 'open' } });
    const waiting = await chat();
    await inbox.sweep(clock.now());
    const after = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: waiting.id } });
    // Other suites' agents may be logged in too on a shared database; it goes to someone logged in, in turn.
    expect(after.assignedStaffId).not.toBeNull();
    expect(after.assignmentReason).toBe('fair_share');
  });
});
