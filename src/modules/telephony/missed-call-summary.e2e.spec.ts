import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { TelephonyService } from './telephony.service';

/**
 * Owner, 22 Dec 2026: the summary strip above the Missed calls board (GET /telephony/missed-calls/summary) and the standard
 * row (the `detail` of each row of GET /telephony/missed-calls). A fixed clock in 2031 keeps other specs' data out of the counts.
 */
const NOW = new Date('2031-03-12T10:00:00.000Z'); // Wednesday 15:30 IST; yesterday = Tuesday 11 Mar
const z = (iso: string) => new Date(iso);

describe('Missed calls summary strip and standard row', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let telephony: TelephonyService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const convIds: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const newTen = () => `78${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string };
  let agentA: S;
  let agentB: S;
  let leadA: S;
  let leadB: S;
  let mgr: S;
  let ceo: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const actor = (s: S) => ({ sub: s.id, role: s.role }) as never;

  async function makeStaff(role: string, extra: Record<string, unknown> = {}): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: { code: `MS-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Missed ${role} ${i}`, email: `ms-${role}-${stamp}-${i}@laboura.local`, passwordHash: await bcrypt.hash('Missed-Password-1', 4), role, status: 'active', ...extra },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }
  async function ring(ten: string, assignedToStaffId: string | null, at: string, status = 'assigned') {
    n += 1;
    return prisma.callbackTask.create({ data: { callId: `ms-${stamp}-${n}`, phone: `+91${ten}`, assignedToStaffId, status: assignedToStaffId || status !== 'assigned' ? status : 'pending', createdAt: z(at) } });
  }
  async function call(over: Record<string, unknown>) {
    n += 1;
    // A call's createdAt is when it was placed, the same as startedAt.
    return prisma.callRecord.create({ data: { code: `MS-C-${stamp}-${n}`, provider: 'mock', providerCallId: `ms-${stamp}-c${n}`, providerStatus: 'completed', answered: true, createdAt: over.startedAt as Date, ...over } });
  }
  const sealed = (ten: string) => ({ dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4) });
  async function chat(ten: string, assignedStaffId: string | null = null) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: `+91${ten}`, assignedStaffId, lastMessageAt: z('2031-03-12T05:00:00Z') } });
    convIds.push(c.id);
    return c;
  }
  const msg = (conversationId: string, direction: 'in' | 'out', at: string, extra: Record<string, unknown> = {}) =>
    prisma.whatsAppMessage.create({ data: { conversationId, direction, kind: 'text', body: direction === 'in' ? 'hello there' : 'hi from us', status: direction === 'in' ? 'received' : 'sent', createdAt: z(at), ...extra } });

  const T = { p1: '', p2: '', p3: '', p4: '', p5: '', p6: '', p7: '', p8: '', p9: '', p10: '', p11: '', s: '' };
  let p4Chat: string;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    telephony = app.get(TelephonyService);
    leadA = await makeStaff('team_lead');
    leadB = await makeStaff('team_lead');
    agentA = await makeStaff('call_agent', { teamLeadId: leadA.id, reportsToId: leadA.id });
    agentB = await makeStaff('call_agent', { teamLeadId: leadB.id, reportsToId: leadB.id });
    mgr = await makeStaff('manager');
    ceo = await makeStaff('ceo');
    for (const k of Object.keys(T) as Array<keyof typeof T>) T[k] = newTen();

    // ---- TODAY (Wed 12 Mar, IST day starts 2031-03-11T18:30Z)
    // p1: rang twice (one person), held by agentA; we called back and it was ANSWERED (call kept with the person's record).
    await ring(T.p1, agentA.id, '2031-03-12T04:00:00Z'); // 09:30 IST, office
    await ring(T.p1, agentA.id, '2031-03-12T05:00:00Z');
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-M${stamp.slice(-6)}`, name: 'Ravi Painter', phone: `+91${T.p1}`, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'consented', locality: 'JP Nagar', trades: { create: { trade: 'Painter', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    await call({ staffId: agentA.id, direction: 'outbound', subjectType: 'job_seeker', subjectId: seeker.id, answered: true, startedAt: z('2031-03-12T06:00:00Z') });
    // p2: 08:30 IST (outside); we rang, nobody picked up.
    await ring(T.p2, null, '2031-03-12T03:00:00Z');
    await call({ staffId: agentA.id, direction: 'outbound', answered: false, providerStatus: 'no_answer', startedAt: z('2031-03-12T04:00:00Z'), ...sealed(T.p2) });
    // p3: 08:00 IST (outside), nothing from us.
    await ring(T.p3, null, '2031-03-12T02:30:00Z');
    // p4: we wrote, they replied (chat held by agentA).
    await ring(T.p4, null, '2031-03-12T05:30:00Z');
    const c4 = await chat(T.p4, agentA.id);
    p4Chat = c4.id;
    await msg(c4.id, 'out', '2031-03-12T06:00:00Z', { sentByStaffId: agentA.id });
    await msg(c4.id, 'in', '2031-03-12T07:00:00Z');
    // p5: we wrote one hour ago, no reply yet.
    await ring(T.p5, null, '2031-03-12T05:00:00Z');
    const c5 = await chat(T.p5, null);
    await msg(c5.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agentA.id });
    // p6: only the bot wrote (no staff id): NOT a touch.
    await ring(T.p6, null, '2031-03-12T05:00:00Z');
    const c6 = await chat(T.p6, null);
    await msg(c6.id, 'out', '2031-03-12T05:10:00Z', { kind: 'bot', sentByStaffId: null });
    await msg(c6.id, 'out', '2031-03-12T05:11:00Z', { kind: 'auto', sentByStaffId: null });
    // p9: rang at 00:00:00 IST today (belongs to Today, outside office hours), nothing from us.
    await ring(T.p9, null, '2031-03-11T18:30:00Z');
    // s: held by agentB (another team).
    await ring(T.s, agentB.id, '2031-03-12T06:00:00Z');

    // ---- YESTERDAY (Tue 11 Mar)
    // p7: rang 09:30 IST; we wrote 29 h before NOW, never answered.
    await ring(T.p7, null, '2031-03-11T04:00:00Z');
    const c7 = await chat(T.p7, null);
    await msg(c7.id, 'out', '2031-03-11T05:00:00Z', { sentByStaffId: agentA.id });
    // p8: rang at 23:59:59 IST yesterday, nothing from us.
    await ring(T.p8, null, '2031-03-11T18:29:59Z');
    // p10: rang yesterday; we called the next morning and it was answered (a number with no record: found by the sealed number).
    await ring(T.p10, null, '2031-03-11T06:00:00Z');
    await call({ staffId: agentA.id, direction: 'outbound', answered: true, startedAt: z('2031-03-12T05:00:00Z'), ...sealed(T.p10) });
    // p11: rang yesterday; later they rang again and an agent ANSWERED that live call.
    await ring(T.p11, null, '2031-03-11T06:00:00Z');
    await call({ staffId: agentB.id, direction: 'inbound', answered: true, startedAt: z('2031-03-11T09:00:00Z'), ...sealed(T.p11) });
  }, 120000);

  afterAll(async () => {
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `ms-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { providerCallId: { startsWith: `ms-${stamp}` } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('the CEO sees every person: rings of one person count once, an answered call back is "reached", the bot is not a touch', async () => {
    const s = await telephony.missedCallSummary(actor(ceo), NOW);
    expect(s.today.day).toBe('2031-03-12');
    expect(s.yesterday.day).toBe('2031-03-11');
    // p1 (two rings = one person), p2, p3, p4, p5, p6, p9, and the other team's person s.
    expect(s.today).toMatchObject({
      people: 8,
      inOfficeHours: 5, // p1 09:30, p4 11:00, p5 10:30, p6 10:30, s 11:30 IST
      outsideOfficeHours: 3, // p2 08:30, p3 08:00, p9 00:00 IST
      reachedByCall: 1, // p1
      reachedByWhatsApp: 1, // p4
      waitingForReply: 1, // p5
      triedNoAnswer: 1, // p2
      notTouchedYet: 4, // p3, p6 (bot only), p9, s
      inChatWaitingForUs: 1, // p4: they wrote last
      messagedNoReplyOver24h: 0,
    });
    // The exclusive stages: one per person, adding up to the people (23 Dec 2026).
    expect(s.today.stages).toEqual({ reached: 2, waiting: 1, noReply24h: 0, triedNoAnswer: 1, notTouched: 4 }); // reached = p1 (call) + p4 (WhatsApp)
    expect(s.yesterday.stages).toEqual({ reached: 2, waiting: 0, noReply24h: 1, triedNoAnswer: 0, notTouched: 1 });
    // The longest wait: p9 rang 00:00 IST, 15.5 hours before NOW.
    expect(s.today.oldestUntouchedHours).toBe(15.5);
    expect(s.yesterday).toMatchObject({
      people: 4,
      inOfficeHours: 3, // p7, p10, p11
      outsideOfficeHours: 1, // p8 at 23:59:59 IST
      reachedByCall: 2, // p10 (our call, answered) and p11 (an answered live call from them)
      reachedByWhatsApp: 0,
      waitingForReply: 0,
      messagedNoReplyOver24h: 1, // p7
      triedNoAnswer: 0,
      notTouchedYet: 1, // p8
    });
    expect(s.yesterday.oldestUntouchedHours).toBe(15.5);
  });

  it('scope: a Team Lead sees their own team and nobody-held numbers, a Manager their tree, never another team', async () => {
    const a = await telephony.missedCallSummary(actor(leadA), NOW);
    expect(a.today.people).toBe(7); // everything except s (held by agentB's team)
    expect(a.today.reachedByCall).toBe(1);
    const b = await telephony.missedCallSummary(actor(leadB), NOW);
    expect(b.today.people).toBe(7); // not p1 (agentA's), but s (agentB's)
    expect(b.today.reachedByCall).toBe(0);
    expect(b.today.notTouchedYet).toBe(4);
    const m = await telephony.missedCallSummary(actor(mgr), NOW);
    expect(m.today.people).toBe(6); // only the numbers nobody holds
    const c = await telephony.missedCallSummary(actor(ceo), NOW);
    expect(c.today.people).toBe(8);
    // In every scope and on both days the five stages add up to the people.
    for (const r of [a, b, m, c]) for (const day of [r.today, r.yesterday]) expect((Object.values(day.stages) as number[]).reduce((x, y) => x + y, 0)).toBe(day.people);
  });

  it('HTTP: team lead, manager and CEO may read it, a call agent may not (like the missed-calls list), and it carries no phone number', async () => {
    const get = (s: S) => request(app.getHttpServer()).get('/telephony/missed-calls/summary').set('Authorization', bearer(s));
    for (const s of [leadA, mgr, ceo]) {
      const res = await get(s).expect(200);
      expect(Object.keys(res.body).sort()).toEqual(['now', 'officeHours', 'today', 'yesterday']);
      expect(JSON.stringify(res.body)).not.toContain(T.p1);
    }
    await get(agentA).expect(403);
    await request(app.getHttpServer()).get('/telephony/missed-calls/summary').expect(401);
  });

  it('standard row: who it is, paid status in words, ring count, last chat line (first 80 characters) and tries', async () => {
    // A person with a 100-character last chat line and 2 calls from us.
    const long = 'x'.repeat(100);
    const c = await chat(T.p1, agentA.id);
    await msg(c.id, 'in', '2031-03-12T05:30:00Z', { body: long });
    const list = await request(app.getHttpServer()).get('/telephony/missed-calls?status=all&from=2031-03-12&to=2031-03-12').set('Authorization', bearer(ceo)).expect(200);
    const row = list.body.rows.find((r: { caller: { name: string } | null }) => r.caller?.name === 'Ravi Painter');
    expect(row).toBeTruthy();
    expect(row.count).toBe(2);
    expect(row.detail).toMatchObject({ kind: 'job_seeker', registered: true, payment: 'not_paid', trade: 'Painter', area: 'JP Nagar', tries: 1 });
    expect(row.detail.chat.lastLine).toMatchObject({ from: 'them', text: long.slice(0, 80) });
    // Another team's chat text is hidden from a Team Lead who does not hold it (p4's chat is agentA's).
    const asB = await request(app.getHttpServer()).get('/telephony/missed-calls?status=all&from=2031-03-12&to=2031-03-12').set('Authorization', bearer(leadB)).expect(200);
    const p4Visible = asB.body.rows.filter((r: { detail: { chat: { id: string } | null } | null }) => r.detail?.chat?.id === p4Chat);
    expect(p4Visible).toHaveLength(0);
    // Paying: ₹499 received shows as words only.
    await prisma.jobSeeker.update({ where: { id: seekerIds[0] }, data: { paymentReceivedAt: z('2031-03-12T08:00:00Z') } });
    const paid = await request(app.getHttpServer()).get('/telephony/missed-calls?status=all&from=2031-03-12&to=2031-03-12').set('Authorization', bearer(ceo)).expect(200);
    const paidRow = paid.body.rows.find((r: { caller: { name: string } | null }) => r.caller?.name === 'Ravi Painter');
    expect(paidRow.detail.payment).toBe('paid_499');
    expect(JSON.stringify(paidRow.detail)).not.toMatch(/₹|paise|amount/i);
  });

  it('a missed caller who also wrote on WhatsApp: staff vs bot messages and number spellings (last 10 digits) in the strip and the row', async () => {
    const ten = newTen();
    const other = newTen();
    // rang once as 91..., once as 0...: one person; their chat is saved as +91 and a second chat under the plain 10 digits.
    await ring(ten, null, '2031-03-12T05:00:00Z');
    await prisma.callbackTask.create({ data: { callId: `ms-${stamp}-sp${n}`, phone: `91${ten}`, status: 'pending', createdAt: z('2031-03-12T05:30:00Z') } });
    const c1 = await chat(ten, null);
    const c2 = await prisma.whatsAppConversation.create({ data: { phone: ten, lastMessageAt: z('2031-03-12T08:00:00Z') } });
    convIds.push(c2.id);
    // The bot wrote first, a person on staff answered, then THEY wrote last on the plain-digits chat: waiting for us.
    await msg(c1.id, 'out', '2031-03-12T05:10:00Z', { kind: 'bot', sentByStaffId: null });
    await msg(c1.id, 'out', '2031-03-12T06:00:00Z', { sentByStaffId: agentA.id });
    await msg(c2.id, 'in', '2031-03-12T08:00:00Z', { body: 'I will come tomorrow' });
    const base = (await telephony.missedCallSummary(actor(ceo), NOW)).today;
    // Counted once, as one person, although they rang as two spellings and wrote on the other chat.
    expect(base.reachedByWhatsApp).toBeGreaterThanOrEqual(2); // p4 and this person (staff wrote, they replied after)
    await ring(other, null, '2031-03-12T05:00:00Z');
    // The other person only got bot messages and wrote back: waiting for us too, never "reached" by a bot.
    const c3 = await chat(other, null);
    await msg(c3.id, 'out', '2031-03-12T05:10:00Z', { kind: 'bot', sentByStaffId: null });
    await msg(c3.id, 'in', '2031-03-12T05:20:00Z');
    const after = (await telephony.missedCallSummary(actor(ceo), NOW)).today;
    expect(after.people).toBe(base.people + 1);
    expect(after.inChatWaitingForUs).toBe(base.inChatWaitingForUs + 1);
    expect(after.reachedByWhatsApp).toBe(base.reachedByWhatsApp); // the bot is not a touch
    expect(after.notTouchedYet).toBe(base.notTouchedYet + 1);
    // Our staff answers the first person on the plain-digits chat: no longer waiting for us.
    const waitingNow = after.inChatWaitingForUs;
    await msg(c2.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agentA.id, body: 'see you tomorrow' });
    expect((await telephony.missedCallSummary(actor(ceo), NOW)).today.inChatWaitingForUs).toBe(waitingNow - 1);
    // The row shows the newest chat line across both chats of the person: ours, from an agent.
    const list = await request(app.getHttpServer()).get('/telephony/missed-calls?status=all&from=2031-03-12&to=2031-03-12').set('Authorization', bearer(ceo)).expect(200);
    const row = list.body.rows.find((r: { detail: { chat: { id: string } | null } | null }) => r.detail?.chat?.id === c2.id);
    expect(row?.detail.chat.lastLine).toMatchObject({ from: 'agent', text: 'see you tomorrow' });
    expect(row?.count).toBe(2);
  });
  it('stages: a person who was both called and messaged is counted once, in the highest stage, and the stages always add up to the people', async () => {
    const sum = (d: { stages: object }) => (Object.values(d.stages) as number[]).reduce((x, y) => x + y, 0);
    const base = (await telephony.missedCallSummary(actor(ceo), NOW)).today;
    expect(sum(base)).toBe(base.people);
    // A: we wrote an hour ago (no reply yet) AND we called and they answered -> ONE person, in "reached" (not in waiting).
    const a = newTen();
    await ring(a, null, '2031-03-12T05:00:00Z');
    const ca = await chat(a, null);
    await msg(ca.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agentA.id });
    await call({ staffId: agentA.id, direction: 'outbound', answered: true, startedAt: z('2031-03-12T09:30:00Z'), ...sealed(a) });
    // B: we rang (nobody picked up) AND we wrote an hour ago (no reply) -> "waiting" (a message beats an unanswered call).
    const b = newTen();
    await ring(b, null, '2031-03-12T05:00:00Z');
    const cb = await chat(b, null);
    await msg(cb.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agentA.id });
    await call({ staffId: agentA.id, direction: 'outbound', answered: false, providerStatus: 'no_answer', startedAt: z('2031-03-12T08:00:00Z'), ...sealed(b) });
    // C: we rang twice, nobody picked up, no message -> "tried, no answer".
    const c = newTen();
    await ring(c, null, '2031-03-12T05:00:00Z');
    await call({ staffId: agentA.id, direction: 'outbound', answered: false, providerStatus: 'no_answer', startedAt: z('2031-03-12T06:00:00Z'), ...sealed(c) });
    await call({ staffId: agentA.id, direction: 'outbound', answered: false, providerStatus: 'no_answer', startedAt: z('2031-03-12T07:00:00Z'), ...sealed(c) });
    const after = (await telephony.missedCallSummary(actor(ceo), NOW)).today;
    expect(after.people).toBe(base.people + 3);
    expect(sum(after)).toBe(after.people);
    expect(after.stages.reached).toBe(base.stages.reached + 1);
    expect(after.stages.waiting).toBe(base.stages.waiting + 1);
    expect(after.stages.triedNoAnswer).toBe(base.stages.triedNoAnswer + 1);
    expect(after.stages.notTouched).toBe(base.stages.notTouched);
    expect(after.stages.noReply24h).toBe(base.stages.noReply24h);
    // The older fields keep their meaning and still overlap: A counts in reachedByCall AND waitingForReply, B in waitingForReply AND triedNoAnswer.
    expect(after.reachedByCall).toBe(base.reachedByCall + 1);
    expect(after.waitingForReply).toBe(base.waitingForReply + 2); // A and B
    expect(after.triedNoAnswer).toBe(base.triedNoAnswer + 2); // B and C
    // Nothing in the answer is a phone number.
    expect(JSON.stringify(after)).not.toMatch(/\d{10}/);
  });
});
