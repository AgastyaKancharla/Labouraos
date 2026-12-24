import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { AttendanceService } from '../attendance/attendance.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';

/**
 * Owner, 21 Dec 2026: each extra number is marked for calls, WhatsApp or both; the right one is picked automatically;
 * a Team Lead, Manager and the CEO may call from a chat (inside their own scope).
 */
describe('Number picker: use-for marks, WhatsApp start, call from a chat for seniors', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  type S = { id: string; role: string; code: string };
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());
  let ceo: S;
  let manager: S;
  let tl1: S;
  let tl2: S;
  let agentA: S;
  let hr: S;

  async function makeStaff(role: string, boss?: S, callPhone?: string): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `NP-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Picker ${role} ${i}`, email: `np-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Picker-Password-1', 4), role, status: 'active',
        teamLeadId: boss && role === 'call_agent' ? boss.id : null, reportsToId: boss?.id ?? null,
        callRoutingPhone: callPhone ? encryptCallRoutingPhone(callPhone) : null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function seeker(by: S, whatsappPhone: string | null = null) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-NP${stamp.slice(-6)}${seekerIds.length}`, name: 'Ravi Kumar', phone: newPhone(), whatsappPhone, status: 'lead', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: by.id,
      },
    });
    seekerIds.push(s.id);
    return s;
  }

  const addExtra = (who: S, id: string, body: Record<string, unknown>) => api().post(`/job-seekers/${id}/extra-numbers`).set('Authorization', bearer(who)).send(body);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER).useValue(provider)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await makeStaff('ceo', undefined, newPhone());
    manager = await makeStaff('manager', ceo, newPhone());
    tl1 = await makeStaff('team_lead', manager, newPhone());
    tl2 = await makeStaff('team_lead', manager, newPhone());
    agentA = await makeStaff('call_agent', tl1, newPhone());
    hr = await makeStaff('hr');
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: [...convIds, ...seekerIds] } }, { relatedId: { in: convIds } }] } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.extraContactNumber.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('useFor: calls, whatsapp, both or empty are saved and returned; anything else is 400; roles stay as before', async () => {
    const s = await seeker(agentA);
    const bad = await addExtra(agentA, s.id, { phone: newPhone(), name: 'Uncle', relation: 'family', useFor: 'sms' });
    expect(bad.status).toBe(400);
    expect(bad.body.field).toBe('useFor');
    const ok = await addExtra(agentA, s.id, { phone: newPhone(), name: 'Uncle', relation: 'family', useFor: 'calls' }).expect(201);
    expect(ok.body.useFor).toBe('calls');
    const plain = await addExtra(agentA, s.id, { phone: newPhone(), name: 'Friend', relation: 'friend' }).expect(201);
    expect(plain.body.useFor).toBeNull();
    // Change the mark, then clear it.
    const patched = await api().patch(`/job-seekers/${s.id}/extra-numbers/${ok.body.id}`).set('Authorization', bearer(agentA)).send({ useFor: 'both' }).expect(200);
    expect(patched.body.useFor).toBe('both');
    expect((await api().patch(`/job-seekers/${s.id}/extra-numbers/${ok.body.id}`).set('Authorization', bearer(agentA)).send({ useFor: 'nope' })).status).toBe(400);
    const cleared = await api().patch(`/job-seekers/${s.id}/extra-numbers/${ok.body.id}`).set('Authorization', bearer(agentA)).send({ useFor: null }).expect(200);
    expect(cleared.body.useFor).toBeNull();
    const list = await api().get(`/job-seekers/${s.id}/extra-numbers`).set('Authorization', bearer(agentA)).expect(200);
    expect(list.body.numbers.map((x: { useFor: string | null }) => x.useFor)).toEqual([null, null]);
    // HR never edits or reads them.
    expect((await addExtra(hr, s.id, { phone: newPhone(), name: 'X', relation: 'other', useFor: 'both' })).status).toBe(403);
    // The database refuses a wrong mark too.
    await expect(prisma.$executeRaw`UPDATE "ExtraContactNumber" SET "useFor" = 'sms' WHERE id = ${ok.body.id}`).rejects.toThrow();
  });

  it('Start WhatsApp: the extra number marked WhatsApp is used by itself; a picked saved number wins; a number of another record is 404; no mark = today', async () => {
    const plain = await seeker(agentA);
    const first = await api().post('/whatsapp/start').set('Authorization', bearer(agentA)).send({ subjectType: 'job_seeker', subjectId: plain.id }).expect(200);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: first.body.conversationId } })).phone).toBe(plain.phone);

    const waNumber = newPhone();
    const withMark = await seeker(agentA);
    await addExtra(agentA, withMark.id, { phone: newPhone(), name: 'Caller', relation: 'family', useFor: 'calls' }).expect(201);
    const marked = await addExtra(agentA, withMark.id, { phone: waNumber, name: 'Chatty', relation: 'friend', useFor: 'whatsapp' }).expect(201);
    const auto = await api().post('/whatsapp/start').set('Authorization', bearer(agentA)).send({ subjectType: 'job_seeker', subjectId: withMark.id }).expect(200);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: auto.body.conversationId } })).phone).toBe(waNumber);
    expect(marked.body.useFor).toBe('whatsapp');

    // A number marked for calls only is picked only when the agent picks it.
    const callOnly = await prisma.extraContactNumber.findFirstOrThrow({ where: { subjectId: withMark.id, useFor: 'calls' } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: auto.body.conversationId } });
    const picked = await api().post('/whatsapp/start').set('Authorization', bearer(agentA)).send({ subjectType: 'job_seeker', subjectId: withMark.id, extraNumberId: callOnly.id }).expect(200);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: picked.body.conversationId } })).phone).toBe(callOnly.phone);

    // Start chat body:extraNumberId: a number of another record is 404
    const mine = await seeker(agentA);
    const missing = await api().post('/whatsapp/start').set('Authorization', bearer(agentA)).send({ subjectType: 'job_seeker', subjectId: mine.id, extraNumberId: callOnly.id });
    expect(missing.status).toBe(404);
  });

  it('Call from a chat: the CEO, a Manager and the assigned team\'s Team Lead may; another team\'s Team Lead gets 404; HR gets 403', async () => {
    const attendance = app.get(AttendanceService);
    for (const who of [agentA, tl1, tl2, manager]) {
      await attendance.login(who.id, {});
      await attendance.setStatus(who.id, 'available');
    }
    const post = (who: S, id: string) => api().post(`/whatsapp/conversations/${id}/call`).set('Authorization', bearer(who));
    const makeChat = async () => {
      const conv = await prisma.whatsAppConversation.create({ data: { phone: newPhone(), status: 'open', openedAt: new Date(), assignedStaffId: agentA.id, assignedAt: new Date(), assignmentReason: 'taken' } });
      return conv.id;
    };
    const one = await makeChat();
    expect((await post(tl2, one)).status).toBe(404);
    expect((await post(hr, one)).status).toBe(403);
    const byTl = await post(tl1, one);
    expect(byTl.status).toBe(200);
    const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: byTl.body.callRecordId } });
    expect(record).toMatchObject({ staffId: tl1.id, relatedType: 'whatsapp_conversation', relatedId: one });
    const two = await makeChat();
    expect((await post(manager, two)).status).toBe(200);
    const three = await makeChat();
    expect((await post(ceo, three)).status).toBe(200);
    // A call agent still only calls his own chat.
    const foreign = await prisma.whatsAppConversation.create({ data: { phone: newPhone(), status: 'open', openedAt: new Date(), assignedStaffId: tl1.id } });
    expect((await post(agentA, foreign.id)).status).toBe(404);
  });
});
