import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppMessageResult } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { openCallRequests } from './call-request.reach';
import { CallWorkService } from '../screens-call-agent/call-work.service';

/** Counts every send, so a test can prove nothing went to the person. */
class CountingWhatsApp extends MockWhatsAppProvider {
  sent = 0;
  async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
    this.sent += 1;
    return super.sendTemplateMessage(phone, templateName, params);
  }
  async sendTextMessage(phone: string, text: string): Promise<WhatsAppMessageResult> {
    this.sent += 1;
    return super.sendTextMessage!(phone, text);
  }
}

describe('Ask call team to ring (22 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const provider = new CountingWhatsApp();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9177${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let tlOther: S;
  let agent: S;
  let agent2: S;
  let field: S;
  let hr: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `CRQ-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Request ${role} ${i}`,
        email: `crq-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Request-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && (role === 'call_agent' || role === 'field_agent') ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function chat(over: { assignedStaffId?: string | null; subject?: { type: string; id: string } | null; text?: string } = {}) {
    const phone = newPhone();
    const c = await prisma.whatsAppConversation.create({
      data: {
        phone,
        profileName: 'Mohan',
        status: 'open',
        assignedStaffId: over.assignedStaffId === undefined ? agent.id : over.assignedStaffId,
        subjectType: over.subject?.type ?? null,
        subjectId: over.subject?.id ?? null,
        lastMessageAt: new Date(),
        lastMessagePreview: 'preview',
      },
    });
    if (over.text !== undefined) {
      await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', body: over.text, status: 'received' } });
    }
    return c;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    tlOther = await makeStaff('team_lead', manager);
    agent = await makeStaff('call_agent', tl);
    agent2 = await makeStaff('call_agent', tlOther);
    field = await makeStaff('field_agent', tl);
    hr = await makeStaff('hr');
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const ids = convs.map((c) => c.id);
    await prisma.callRequest.deleteMany({ where: { conversationId: { in: ids } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: ids } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('puts the person on the pile with a note (who asked, the last chat line, first 200 characters); a second press changes nothing', async () => {
    const long = `please call me ${'x'.repeat(300)}`;
    const c = await chat({ text: long });
    const before = { sent: provider.sent, messages: await prisma.whatsAppMessage.count({ where: { conversationId: c.id } }), logs: await prisma.messageLog.count() };
    const first = await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: c.id }).expect(200);
    expect(first.body.alreadyAsked).toBe(false);
    const second = await api().post('/call-requests').set('Authorization', bearer(ceo)).send({ conversationId: c.id }).expect(200);
    expect(second.body).toMatchObject({ id: first.body.id, alreadyAsked: true });
    const rows = await prisma.callRequest.findMany({ where: { conversationId: c.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.requestedByStaffId).toBe(agent.id);
    expect(rows[0]!.note.startsWith('Asked by Request call_agent')).toBe(true);
    const line = rows[0]!.note.split('Last chat line: "')[1]!.replace(/"$/, '');
    expect(line.length).toBeLessThanOrEqual(200);
    expect(line.startsWith('please call me')).toBe(true);
    // "Wants a call" flag shows on the chat too.
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: c.id } })).urgentAt).not.toBeNull();
    // Who pressed and when: on the audit trail, once.
    const audit = await prisma.auditLog.findMany({ where: { action: 'call_request.asked', entityCode: c.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actorId).toBe(agent.id);
    expect(JSON.stringify(audit[0])).not.toContain('please call me');
    // Nothing went to the person: no WhatsApp, no SMS, no new message row.
    expect(provider.sent).toBe(before.sent);
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: c.id } })).toBe(before.messages);
    expect(await prisma.messageLog.count()).toBe(before.logs);
  });

  it('two presses at the same moment still make one request', async () => {
    const c = await chat({ text: 'call me' });
    const results = await Promise.all([1, 2, 3].map(() => api().post('/call-requests').set('Authorization', bearer(manager)).send({ conversationId: c.id })));
    results.forEach((r) => expect(r.status).toBe(200));
    expect(await prisma.callRequest.count({ where: { conversationId: c.id } })).toBe(1);
  });

  it('lists newest first with note, who asked, waiting time, ring count, last chat line and stage words; no rupees', async () => {
    const paid = await prisma.jobSeeker.create({
      data: {
        code: `JS-R${stamp.slice(-6)}`, name: 'Ravi Paid', phone: newPhone(), minSalary: 1500000, maxSalary: 1800000,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', paymentReceivedAt: new Date(),
        registeredByStaffId: agent.id, trades: { create: { trade: 'Cook', isPrimary: true } },
      },
    });
    seekerIds.push(paid.id);
    const older = await chat({ text: 'older message' });
    const newer = await chat({ text: 'please call me back', subject: { type: 'job_seeker', id: paid.id } });
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: older.id }).expect(200);
    await new Promise((r) => setTimeout(r, 15));
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: newer.id }).expect(200);
    // One outbound ring since the request, not answered.
    await prisma.callRecord.create({ data: { code: `CR-${stamp}-1`, provider: 'mock', providerCallId: `p-${stamp}-1`, direction: 'outbound', staffId: agent2.id, subjectType: 'job_seeker', subjectId: paid.id, providerStatus: 'no_answer', answered: false } });
    const res = await api().get('/call-requests').set('Authorization', bearer(agent2)).expect(200);
    const ids = res.body.rows.map((r: { conversationId: string }) => r.conversationId);
    expect(ids.indexOf(newer.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
    const row = res.body.rows.find((r: { conversationId: string }) => r.conversationId === newer.id);
    expect(row).toMatchObject({ name: 'Ravi Paid', code: paid.code, stage: 'Registered and paid', rings: 1, lastChatLine: 'please call me back' });
    expect(row.askedBy.name).toContain('Request call_agent');
    expect(row.note).toContain('please call me back');
    expect(typeof row.waitingMinutes).toBe('number');
    const fresh = res.body.rows.find((r: { conversationId: string }) => r.conversationId === older.id);
    expect(fresh).toMatchObject({ stage: 'New person, not registered', rings: 0 });
    expect(JSON.stringify(res.body)).not.toMatch(/paise|rupee|₹|amount/i);
  });

  it('a request goes off the pile once an answered call reaches the person', async () => {
    const c = await chat({ text: 'call me please' });
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: c.id }).expect(200);
    const row = await prisma.callRequest.findFirstOrThrow({ where: { conversationId: c.id } });
    await prisma.callRecord.create({ data: { code: `CR-${stamp}-2`, provider: 'mock', providerCallId: `p-${stamp}-2`, direction: 'outbound', staffId: agent2.id, providerStatus: 'completed', answered: true, answeredAt: new Date(), dialledPhoneLast4: row.phone.slice(-4) } });
    const res = await api().get('/call-requests').set('Authorization', bearer(agent)).expect(200);
    expect(res.body.rows.some((r: { conversationId: string }) => r.conversationId === c.id)).toBe(false);
    const after = await prisma.callRequest.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.status).toBe('reached');
    expect(after.note).toBe('');
    // Asking again after it was reached makes a fresh request.
    const again = await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: c.id }).expect(200);
    expect(again.body.alreadyAsked).toBe(false);
  });

  it('is at the top of a call agent\'s work queue (above callbacks), for a person with a record', async () => {
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-Q${stamp.slice(-6)}`, name: 'Queue Person', phone: newPhone(), minSalary: 1500000, maxSalary: 1800000,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent2.id,
        trades: { create: { trade: 'Cook', isPrimary: true } },
      },
    });
    seekerIds.push(seeker.id);
    const c = await chat({ text: 'call me', subject: { type: 'job_seeker', id: seeker.id } });
    await api().post('/call-requests').set('Authorization', bearer(ceo)).send({ conversationId: c.id }).expect(200);
    const queue = await app.get(CallWorkService).queue(agent.id);
    const mine = queue.items.findIndex((i) => i.subjectId === seeker.id);
    expect(queue.items[mine]).toMatchObject({ kind: 'chat_request' });
    expect(String(queue.items[mine]!.detail.note)).toContain('Asked by');
    // Every request row sits before every other kind of row (nobody here is inside the refund-priority window).
    const lastRequest = queue.items.map((i) => i.kind).lastIndexOf('chat_request');
    expect(queue.items.slice(0, lastRequest + 1).every((i) => i.kind === 'chat_request')).toBe(true);
  });

  it('refuses a role without chat access (field agent, HR) on all three routes', async () => {
    const c = await chat({ text: 'call me' });
    for (const who of [field, hr]) {
      await api().post('/call-requests').set('Authorization', bearer(who)).send({ conversationId: c.id }).expect(403);
      await api().get('/call-requests').set('Authorization', bearer(who)).expect(403);
      await api().post('/call-requests/anything/call').set('Authorization', bearer(who)).expect(403);
    }
    await api().post('/call-requests').send({ conversationId: c.id }).expect(401);
  });

  it('a call agent cannot ask about a chat another agent holds; a bad body is refused', async () => {
    // call request ask: another agent's chat is 404
    const theirs = await chat({ assignedStaffId: agent2.id, text: 'call me' });
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: theirs.id }).expect(404);
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({}).expect(400);
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: 'nope' }).expect(404);
    expect(await prisma.callRequest.count({ where: { conversationId: theirs.id } })).toBe(0);
  });

  it('scope: call agents see the whole pile; a Team Lead only their team\'s chats and askers; the CEO all', async () => {
    const mine = await chat({ assignedStaffId: agent.id, text: 'call me one' });
    const other = await chat({ assignedStaffId: agent2.id, text: 'call me two' });
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: mine.id }).expect(200);
    await api().post('/call-requests').set('Authorization', bearer(agent2)).send({ conversationId: other.id }).expect(200);
    const seen = async (who: S) => ((await api().get('/call-requests').set('Authorization', bearer(who)).expect(200)).body.rows as Array<{ conversationId: string }>).map((r) => r.conversationId);
    for (const who of [agent, agent2, ceo]) {
      const ids = await seen(who);
      expect(ids).toEqual(expect.arrayContaining([mine.id, other.id]));
    }
    const tlIds = await seen(tl);
    expect(tlIds).toContain(mine.id);
    expect(tlIds).not.toContain(other.id);
    const otherTlIds = await seen(tlOther);
    expect(otherTlIds).toContain(other.id);
    expect(otherTlIds).not.toContain(mine.id);
  });

  it('Call goes through the dial rules: a number with no record is placed or refused by the same checks, never a message', async () => {
    const c = await chat({ text: 'call me' });
    const res = await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: c.id }).expect(200);
    const sentBefore = provider.sent;
    // The agent has no calling phone set: the dial pad's own rule answers (400), nothing is sent.
    const call = await api().post(`/call-requests/${res.body.id}/call`).set('Authorization', bearer(agent));
    expect([200, 400]).toContain(call.status);
    expect(provider.sent).toBe(sentBefore);
    // call request call: a request outside the viewer's list is 404
    await api().post('/call-requests/not-there/call').set('Authorization', bearer(agent)).expect(404);
    const hidden = await chat({ assignedStaffId: agent.id, text: 'hidden from the other team' });
    const hiddenAsk = await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: hidden.id }).expect(200);
    await api().post(`/call-requests/${hiddenAsk.body.id}/call`).set('Authorization', bearer(tlOther)).expect(404);
  });

  it('openCallRequests leaves a request with no way to match calls open (no crash on odd data)', async () => {
    const c = await chat({ text: 'x' });
    await api().post('/call-requests').set('Authorization', bearer(agent)).send({ conversationId: c.id }).expect(200);
    const open = await openCallRequests(prisma, new Date());
    expect(open.some((o) => o.conversationId === c.id)).toBe(true);
  });
});
