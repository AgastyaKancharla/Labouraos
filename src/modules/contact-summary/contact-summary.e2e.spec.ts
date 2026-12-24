import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';

/** The "same person" strip: GET /contact-summary (inbox plan PR B, 21 Dec 2026). */
describe('GET /contact-summary', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const convIds: string[] = [];
  let n = 0;
  const newTen = () => `79${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string };
  let agentA: S;
  let agentB: S;
  let leadA: S;
  let leadB: S;
  let mgr: S;
  let ceo: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const get = (s: S, query: Record<string, string>) => request(app.getHttpServer()).get('/contact-summary').query(query).set('Authorization', bearer(s));
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

  async function makeStaff(role: string, extra: Record<string, unknown> = {}): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `CS-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Strip ${role} ${i}`,
        email: `cs-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Strip-Password-1', 4),
        role,
        status: 'active',
        ...extra,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    leadA = await makeStaff('team_lead');
    leadB = await makeStaff('team_lead');
    agentA = await makeStaff('call_agent', { teamLeadId: leadA.id, reportsToId: leadA.id });
    agentB = await makeStaff('call_agent', { teamLeadId: leadB.id, reportsToId: leadB.id });
    mgr = await makeStaff('manager');
    ceo = await makeStaff('ceo');
  }, 120000);

  afterAll(async () => {
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `cs-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { providerCallId: { startsWith: `cs-${stamp}` } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  async function chat(ten: string, assignedStaffId: string | null) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: `+91${ten}`, assignedStaffId, lastMessageAt: minutesAgo(5) } });
    convIds.push(c.id);
    return c;
  }
  async function ring(ten: string, assignedToStaffId: string | null, ago: number, status = 'assigned') {
    n += 1;
    return prisma.callbackTask.create({
      data: { callId: `cs-${stamp}-${n}`, phone: `+91${ten}`, assignedToStaffId, status, createdAt: minutesAgo(ago), completedAt: status === 'completed' ? minutesAgo(ago - 1) : null },
    });
  }
  async function call(over: Record<string, unknown>) {
    n += 1;
    return prisma.callRecord.create({
      data: { code: `CS-C-${stamp}-${n}`, provider: 'mock', providerCallId: `cs-${stamp}-c${n}`, providerStatus: 'completed', answered: true, ...over },
    });
  }

  it('one person across channels: chat, missed calls (answered on WhatsApp is NOT called back) and calls with no record', async () => {
    const ten = newTen();
    const conv = await chat(ten, agentA.id);
    const missed = await ring(ten, agentA.id, 60);
    await prisma.whatsAppMessage.create({ data: { conversationId: conv.id, direction: 'in', kind: 'text', body: 'hello', status: 'received', createdAt: minutesAgo(50) } });
    await prisma.whatsAppMessage.create({ data: { conversationId: conv.id, direction: 'out', kind: 'text', body: 'hi', status: 'sent', sentByStaffId: agentA.id, createdAt: minutesAgo(40) } });
    // A call to this number with no record: found by last 4 digits, confirmed by opening the sealed number.
    await call({ staffId: agentA.id, direction: 'outbound', dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4), agentOutcome: 'call_back' });
    // Same last 4 digits, another number: must NOT be counted.
    await call({ staffId: agentA.id, direction: 'outbound', dialledPhoneEncrypted: encryptDialledNumber('+919000000000'), dialledPhoneLast4: ten.slice(-4) });

    const res = await get(agentA, { callbackTaskId: missed.id });
    expect(res.status).toBe(200);
    expect(res.body.missedCalls).toMatchObject({ total: 1, waiting: 1, calledBack: false, answeredOnWhatsApp: true, latestId: missed.id });
    expect(res.body.chat).toMatchObject({ id: conv.id, lastMessageFrom: 'agent', lastAgentReplyBy: { id: agentA.id } });
    expect(res.body.owner).toMatchObject({ id: agentA.id });
    expect(res.body.calls).toMatchObject({ total: 1, outbound: 1, answered: 1, latestOutcome: 'call_back', latestDirection: 'outbound' });
  });

  it('a call back (not a WhatsApp reply) is what makes the missed call called back', async () => {
    const ten = newTen();
    await ring(ten, agentA.id, 90, 'completed');
    const res = await get(agentA, { phone: ten });
    expect(res.status).toBe(200);
    expect(res.body.missedCalls).toMatchObject({ total: 1, waiting: 0, calledBack: true, answeredOnWhatsApp: false });
    expect(res.body.chat).toBeNull();
  });

  it('never returns a phone number, a money amount, or a sealed number', async () => {
    const ten = newTen();
    const conv = await chat(ten, agentA.id);
    await ring(ten, agentA.id, 30);
    await call({ staffId: agentA.id, direction: 'outbound', dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4) });
    const res = await get(agentA, { conversationId: conv.id });
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(ten);
    expect(body).not.toContain(ten.slice(0, 5));
    expect(body).not.toMatch(/dialled|encrypted|phone/i);
    const keys: string[] = [];
    JSON.stringify(res.body, (k, v) => (keys.push(k), v));
    expect(keys.filter((k) => /amount|paise|rupee|price|fee|money|salary|payment/i.test(k))).toEqual([]);
  });

  it('scope: an agent sees own + nobody\'s, a Team Lead his team, a Manager his tree, the CEO all', async () => {
    const tenOther = newTen();
    const convOther = await chat(tenOther, agentB.id);
    const taskOther = await ring(tenOther, agentB.id, 20);
    const callOther = await call({ staffId: agentB.id, direction: 'outbound', dialledPhoneEncrypted: encryptDialledNumber(`+91${tenOther}`), dialledPhoneLast4: tenOther.slice(-4) });
    // Contact summary query:conversationId: another team's chat is 404
    await get(agentA, { conversationId: convOther.id }).expect(404);
    await get(leadA, { conversationId: convOther.id }).expect(404);
    // Contact summary query:callbackTaskId: another team's missed call is 404
    await get(agentA, { callbackTaskId: taskOther.id }).expect(404);
    await get(leadA, { callbackTaskId: taskOther.id }).expect(404);
    // Contact summary query:callRecordId: another agent's call is 404
    await get(agentA, { callRecordId: callOther.id }).expect(404);
    await get(leadA, { callRecordId: callOther.id }).expect(404);
    // By number the other team's work is left out, never leaked.
    const byNumber = await get(agentA, { phone: tenOther });
    expect(byNumber.status).toBe(200);
    expect(byNumber.body).toMatchObject({ chat: null, owner: null, missedCalls: { total: 0 }, calls: { total: 0 } });
    // Their own Team Lead and the CEO see it. A Manager sees it only inside his tree.
    await get(leadB, { conversationId: convOther.id }).expect(200);
    await get(ceo, { conversationId: convOther.id }).expect(200);
    await get(ceo, { callRecordId: callOther.id }).expect(200);
    await get(mgr, { conversationId: convOther.id }).expect(404);
    await prisma.staff.update({ where: { id: leadB.id }, data: { reportsToId: mgr.id } });
    await prisma.staff.update({ where: { id: agentB.id }, data: { reportsToId: leadB.id } });
    await get(mgr, { conversationId: convOther.id }).expect(200);
    // Nobody's (the pile) is open to an agent.
    const tenPile = newTen();
    const convPile = await chat(tenPile, null);
    const pile = await get(agentA, { conversationId: convPile.id });
    expect(pile.status).toBe(200);
    expect(pile.body.owner).toBeNull();
  });

  it('asks for exactly one reference, rejects a bad number, and keeps other roles out', async () => {
    await get(agentA, {}).expect(400);
    await get(agentA, { phone: newTen(), conversationId: 'x' }).expect(400);
    await get(agentA, { phone: '12345' }).expect(400);
    const field = await makeStaff('field_agent');
    await get(field, { phone: newTen() }).expect(403);
    await request(app.getHttpServer()).get('/contact-summary').query({ phone: newTen() }).expect(401);
  });
});
