import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { liveKeyOf, phoneHash } from '../call/contact-block';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';

class FrozenClock {
  at = new Date('2027-04-23T05:30:00.000Z');
  now(): Date {
    return this.at;
  }
}

/** Owner, 19 Dec 2026: an agent starts a WhatsApp chat with someone in our records who has not written to us. */
describe('Start a WhatsApp chat', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9176${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  type S = { id: string; role: string; code: string };
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());
  let agentA: S;
  let agentB: S;
  let tl1: S;
  let tl2: S;
  let finance: S;

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `WS-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Start ${role} ${i}`, email: `ws-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Start-Password-1', 4), role, status: 'active',
        teamLeadId: boss && role === 'call_agent' ? boss.id : null, reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function seeker(by: S) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-WS${stamp.slice(-6)}${seekerIds.length}`, name: 'Ravi Kumar', phone: newPhone(), status: 'lead', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: by.id,
      },
    });
    seekerIds.push(s.id);
    return s;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    tl1 = await makeStaff('team_lead');
    tl2 = await makeStaff('team_lead');
    agentA = await makeStaff('call_agent', tl1);
    agentB = await makeStaff('call_agent', tl2);
    finance = await makeStaff('finance');
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: [...convIds, ...seekerIds] } }, { relatedId: { in: convIds } }] } });
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const start = (who: S, subjectId: string, subjectType = 'job_seeker') =>
    api().post('/whatsapp/start').set('Authorization', bearer(who)).send({ subjectType, subjectId });

  it('makes his chat, gives it to the agent and sends the approved first message; a second start in the 24 hours sends nothing', async () => {
    const s = await seeker(agentB);
    const res = await start(agentA, s.id).expect(200);
    expect(res.body).toMatchObject({ sent: true, windowOpen: false });
    const conversation = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: res.body.conversationId } });
    expect(conversation).toMatchObject({ phone: s.phone, subjectType: 'job_seeker', subjectId: s.id, assignedStaffId: agentA.id, assignmentReason: 'taken', status: 'open' });
    const sent = await prisma.whatsAppMessage.findMany({ where: { conversationId: conversation.id } });
    expect(sent).toEqual([expect.objectContaining({ direction: 'out', kind: 'template', templateName: 'laboura_reach_out', sentByStaffId: agentA.id, status: 'sent' })]);
    expect(sent[0].body).toContain('Hi Ravi, this is Laboura.');
    expect(await prisma.auditLog.count({ where: { action: 'whatsapp.chat_started', actorId: agentA.id } })).toBe(1);
    // He writes back: the 24 hours are open, so starting again just opens the chat.
    await prisma.whatsAppConversation.update({ where: { id: conversation.id }, data: { lastInboundAt: clock.now() } });
    expect((await start(agentA, s.id).expect(200)).body).toMatchObject({ sent: false, windowOpen: true });
    // Another call agent cannot take a chat that is agent A's.
    const other = await start(agentB, s.id).expect(409);
    expect(other.body.code).toBe('NOT_YOURS');
  });

  it('refuses do not contact, and Finance', async () => {
    const s = await seeker(agentA);
    await prisma.contactBlock.create({
      data: { subjectType: 'job_seeker', subjectId: s.id, kind: 'do_not_call', phoneHash: phoneHash(s.phone), liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: s.id }, 'do_not_call'), byStaffId: agentA.id },
    });
    const blocked = await start(agentA, s.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('DO_NOT_CONTACT');
    await start(finance, s.id).expect(403);
  });

  it("a Team Lead starts chats only inside his team", async () => {
    const mine = await seeker(agentA);
    const theirs = await seeker(agentB);
    // Start chat body:subjectId: another team's record is 404 for a Team Lead
    await start(tl1, theirs.id).expect(404);
    const ok = await start(tl1, mine.id).expect(200);
    // A senior's start leaves the chat for the usual hand-out.
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: ok.body.conversationId } })).assignedStaffId).toBeNull();
    await start(tl1, 'not-a-real-id').expect(404);
    await start(tl1, mine.id, 'staff').expect(400);
  });
});
