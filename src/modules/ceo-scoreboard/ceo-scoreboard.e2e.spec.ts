import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { scoreboardDay } from './ceo-scoreboard.service';

// A day far from any other test's data, so the counts are exactly this file's.
const DAY = '2031-04-15';
const NEXT = '2031-04-16';
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

describe('CEO scoreboard (owner, 21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = { now: () => at(NEXT, '12:00') };
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const base = String(Math.floor(1000 + Math.random() * 8999));
  let n = 0;
  const phone = () => `+9190${base}${String(1000 + (n += 1))}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const convIds: string[] = [];
  const taskIds: string[] = [];
  const callIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const paymentIds: string[] = [];
  const placementIds: string[] = [];
  const interviewIds: string[] = [];
  const slotIds: string[] = [];
  const outcomeIds: string[] = [];
  const tradeIds: string[] = [];
  const tradeName = `SB Trade ${tag}`;
  let ceoId = '';

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({
      data: { code: `SB-${key}-${tag}`, name: `SB ${key}`, email: `sb_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active' },
    });
    staffIds.push(row.id);
    if (key === 'CEO') ceoId = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);

  async function chat(p: string, day: string, hhmm: string, botAnswers?: Record<string, string>) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: p, status: 'open', openedAt: at(day, hhmm), lastInboundAt: at(day, hhmm), waitingSince: at(day, hhmm), botAnswers } });
    convIds.push(c.id);
    await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', status: 'received', createdAt: at(day, hhmm), body: 'hi' } as never });
    return c;
  }
  /** A message from the chat to the person: `staff` = an agent wrote it, else the software did (auto reply, bot). */
  async function sent(conversationId: string, day: string, hhmm: string, who: 'staff' | 'software', status = 'sent') {
    await prisma.whatsAppMessage.create({ data: { conversationId, direction: 'out', kind: who === 'staff' ? 'text' : 'auto', status, body: 'hello', sentByStaffId: who === 'staff' ? ceoId : null, createdAt: at(day, hhmm) } as never });
    // A person on staff who really sent a reply ends the wait (as the inbox does); a bot or automatic message, or a failed one, does not.
    // A reply sent BEFORE the person's last message does not end the wait (they wrote last).
    if (who === 'staff' && status !== 'failed') await prisma.whatsAppConversation.updateMany({ where: { id: conversationId, waitingSince: { lte: at(day, hhmm) } }, data: { waitingSince: null } });
  }
  /** A call a staff member made to the number. */
  async function outboundCall(p: string, day: string, hhmm: string) {
    const c = await prisma.callRecord.create({
      data: { code: `CR-SB-${tag}-${callIds.length}`, provider: 'mock_telephony', providerCallId: `sb_${tag}_${callIds.length}`, direction: 'outbound', staffId: ceoId, providerStatus: 'completed', answered: false, createdAt: at(day, hhmm), dialledPhoneEncrypted: encryptDialledNumber(p), dialledPhoneLast4: p.slice(-4) },
    });
    callIds.push(c.id);
    return c;
  }
  async function missed(p: string, day: string, hhmm: string) {
    const t = await prisma.callbackTask.create({ data: { callId: `sb_${tag}_${taskIds.length}`, phone: p, createdAt: at(day, hhmm) } });
    taskIds.push(t.id);
    return t;
  }
  async function inboundCall(p: string, day: string, hhmm: string) {
    const c = await prisma.callRecord.create({
      data: { code: `CR-SB-${tag}-${callIds.length}`, provider: 'mock_telephony', providerCallId: `sb_${tag}_${callIds.length}`, direction: 'inbound', providerStatus: 'completed', answered: true, createdAt: at(day, hhmm), dialledPhoneEncrypted: encryptDialledNumber(p), dialledPhoneLast4: p.slice(-4) },
    });
    callIds.push(c.id);
    return c;
  }
  async function seeker(p: string) {
    const s = await prisma.jobSeeker.create({ data: { code: `JS-SB-${tag}-${seekerIds.length}`, name: 'Seeker', phone: p, status: 'lead', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00' } });
    seekerIds.push(s.id);
    return s;
  }
  async function pay(data: Record<string, unknown>) {
    const p = await prisma.payment.create({ data: { code: `PY-SB-${tag}-${paymentIds.length}`, amount: 49900, status: 'succeeded', type: 'activation', subjectType: 'job_seeker', subjectId: 'x', ...data } as never });
    paymentIds.push(p.id);
    return p;
  }
  async function business(key: string, ownPhone?: string) {
    const b = await prisma.business.create({ data: { code: `BZ-SB-${tag}-${key}`, name: `Shop ${key}`, phone: ownPhone ?? phone(), ownerName: 'Owner', verificationStatus: 'verified' } });
    businessIds.push(b.id);
    return b;
  }
  async function vacancy(businessId: string, key: string, confirmedAt: Date | null, tradeSkill = 'Cook') {
    const v = await prisma.vacancy.create({ data: { code: `VC-SB-${tag}-${key}`, businessId, tradeSkill, status: 'open', confirmedAt } });
    vacancyIds.push(v.id);
    return v;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CeoScoreboardClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [key, role] of [['CEO', 'ceo'], ['MGR', 'manager'], ['TL', 'team_lead'], ['CA', 'call_agent'], ['HR', 'hr'], ['FIN', 'finance'], ['FA', 'field_agent']]) await staff(key, role);

    // ---- leads on DAY: A by chat + missed call + answered call (ONE lead), B chat only, C missed call only, D call only,
    //      E chat that is old (first contact the day before), F pays that day, G (chat the day after: other day) ----
    const A = phone(), B = phone(), C = phone(), D = phone(), E = phone(), F = phone(), G = phone();
    await chat(A, DAY, '10:00');
    const aTask = await missed(A, DAY, '11:00');
    await inboundCall(A, DAY, '12:00');
    await prisma.callbackTask.update({ where: { id: aTask.id }, data: { status: 'completed' } }); // we reached A on the call: not waiting for a call back
    const bConv = await chat(B, DAY, '10:30');
    await missed(C, DAY, '10:40');
    await inboundCall(D, DAY, '10:50');
    const eConv = await chat(E, '2031-04-14', '09:00');
    await prisma.whatsAppMessage.create({ data: { conversationId: eConv.id, direction: 'in', kind: 'text', status: 'received', createdAt: at(DAY, '09:30'), body: 'again' } as never });
    await prisma.whatsAppConversation.update({ where: { id: eConv.id }, data: { waitingSince: at(DAY, '09:30') } }); // E wrote last: waiting again
    await chat(F, DAY, '13:00');
    await chat(G, NEXT, '09:00');

    // ---- touched or not (owner, 23 Dec 2026): A has a staff reply and a call; the rest is below ----
    const aConv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: A } });
    await sent(aConv.id, DAY, '10:30', 'staff');
    // E: a staff message the day BEFORE the lead wrote again does not count; F: only the software wrote, and a staff message that failed.
    await sent(eConv.id, '2031-04-14', '10:00', 'staff');
    const fConv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: F } });
    await sent(fConv.id, DAY, '13:05', 'software');
    await sent(fConv.id, DAY, '13:06', 'staff', 'failed');

    // ---- older and other leads, to test age, type and trade (a wider range) ----
    const trade = await prisma.trade.create({ data: { name: tradeName, nameKey: `sb-${tag.toLowerCase()}`, salaryMinPaise: 1200000, salaryMaxPaise: 2000000 } });
    tradeIds.push(trade.id);
    const H = phone(), I = phone(), J = phone(), K = phone(), L = phone();
    const hTask = await missed(H, '2031-04-12', '10:00'); // H: missed call, called back by an agent
    await outboundCall(H, '2031-04-12', '11:00');
    await prisma.callbackTask.update({ where: { id: hTask.id }, data: { status: 'completed' } });
    const iSeeker = await seeker(I); // I: chat 13 days ago, a job seeker we know, trade Cook; nobody answered
    await prisma.jobSeekerTrade.create({ data: { jobSeekerId: iSeeker.id, trade: 'Cook', isPrimary: true } });
    await chat(I, '2031-04-03', '09:00');
    const jConv = await chat(J, '2031-04-13', '10:00'); // J: a business of ours that wants an Electrician; an agent replied
    await sent(jConv.id, '2031-04-13', '11:00', 'staff');
    const jBiz = await business('J', J);
    await vacancy(jBiz.id, 'J', null, 'Electrician');
    const kConv = await chat(K, '2031-04-12', '09:00', { kind: 'staff' }); // K: the bot learned it is a business; only the software wrote back
    await sent(kConv.id, '2031-04-12', '09:01', 'software');
    await chat(L, '2031-04-14', '08:00', { kind: 'job', work: tradeName.toLowerCase() }); // L: job seeker by the bot, a listed trade

    // B said fee too high (agent outcome); E has no outcome.
    const o = await prisma.contactOutcome.create({ data: { channel: 'whatsapp', conversationId: bConv.id, staffId: ceoId, outcome: 'not_interested', reasons: ['fee_too_high'], createdAt: at(DAY, '15:00'), openedAt: at(DAY, '10:30') } });
    outcomeIds.push(o.id);
    await prisma.whatsAppConversation.update({ where: { id: bConv.id }, data: { status: 'closed', waitingSince: null } }); // recording the outcome closed B's chat: handled

    // ---- closed: F's Rs 499 on DAY; a refund on DAY and a Rs 499 on the next day are not counted ----
    const fSeeker = await seeker(F);
    await pay({ jobSeekerId: fSeeker.id, subjectId: fSeeker.id, confirmedAt: at(DAY, '14:00') });
    await pay({ type: 'refund', amount: 49900, jobSeekerId: fSeeker.id, subjectId: fSeeker.id, paidAt: at(DAY, '16:00') });
    const later = await seeker(phone());
    await pay({ jobSeekerId: later.id, subjectId: later.id, confirmedAt: at(NEXT, '10:00') });

    // ---- businesses: one vacancy confirmed on DAY (onboarded); one placement joined on DAY and one interview completed on DAY (staffed) ----
    const b1 = await business('1');
    await vacancy(b1.id, '1', at(DAY, '11:00'));
    await vacancy(b1.id, '1b', at(DAY, '12:00')); // the same business twice = once
    const b2 = await business('2');
    const v2 = await vacancy(b2.id, '2', null);
    const js = await seeker(phone());
    const placement = await prisma.placement.create({ data: { code: `PL-SB-${tag}`, vacancyId: v2.id, jobSeekerId: js.id, businessId: b2.id, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'active', joinedDate: at(DAY, '10:00') } });
    placementIds.push(placement.id);
    const b3 = await business('3');
    const v3 = await vacancy(b3.id, '3', null);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: v3.id, startsAt: at(DAY, '11:00'), endsAt: at(DAY, '12:00') } });
    slotIds.push(slot.id);
    const interview = await prisma.interview.create({
      data: { code: `INT-SB-${tag}`, vacancyId: v3.id, businessId: b3.id, jobSeekerId: js.id, vacancyInterviewSlotId: slot.id, slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, proposedByStaffId: ceoId, proposedAt: at('2031-04-10', '10:00'), suitabilitySnapshot: {}, status: 'completed', offerSentAt: at('2031-04-10', '10:00'), replyDueAt: at('2031-04-11', '10:00'), resultDueAt: at('2031-04-16', '10:00') } as never,
    });
    interviewIds.push(interview.id);
    // a business with an interview the day after: not staffed on DAY
    const b4 = await business('4');
    const v4 = await vacancy(b4.id, '4', null);
    const slot2 = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: v4.id, startsAt: at(NEXT, '11:00'), endsAt: at(NEXT, '12:00') } });
    slotIds.push(slot2.id);
    const interview2 = await prisma.interview.create({
      data: { code: `INT-SB-${tag}-2`, vacancyId: v4.id, businessId: b4.id, jobSeekerId: js.id, vacancyInterviewSlotId: slot2.id, slotStartsAt: slot2.startsAt, slotEndsAt: slot2.endsAt, proposedByStaffId: ceoId, proposedAt: at('2031-04-10', '10:00'), suitabilitySnapshot: {}, status: 'completed', offerSentAt: at('2031-04-10', '10:00'), replyDueAt: at('2031-04-11', '10:00'), resultDueAt: at('2031-04-17', '10:00') } as never,
    });
    interviewIds.push(interview2.id);
  }, 120000);

  afterAll(async () => {
    await prisma.interview.deleteMany({ where: { id: { in: interviewIds } } });
    await prisma.trade.deleteMany({ where: { id: { in: tradeIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { id: { in: slotIds } } });
    await prisma.placement.deleteMany({ where: { id: { in: placementIds } } });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.contactOutcome.deleteMany({ where: { id: { in: outcomeIds } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: taskIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('counts each number once however it reached us, and every figure for the day', async () => {
    const res = await get(`/ceo/scoreboard?date=${DAY}`, 'CEO');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      date: DAY,
      leads: 6, // A (chat + missed + call = 1), B, C, D, E, F; G is the next day
      newLeads: 5, // E wrote the day before
      closed: 1,
      closedDefinition: 'job_seeker_paid_499',
      couldNotClose: 5, // everyone but F
      couldNotCloseNoReason: 4, // only B has a recorded reason
      businessesOnboarded: 1, // two vacancies, one business
      businessesStaffed: 2, // one joined, one interview held; the next day's interview is not counted
      revenueTodayPaise: 49900, // the refund is not subtracted
    });
    expect(res.body.couldNotCloseReasons).toEqual([{ code: 'fee_too_high', label: expect.any(String), count: 1 }]);
  });

  it('the day before and the next day do not leak in; no date means today (the clock)', async () => {
    const next = await get(`/ceo/scoreboard?date=${NEXT}`, 'CEO');
    expect(next.body).toMatchObject({ leads: 1, closed: 1, revenueTodayPaise: 49900, businessesOnboarded: 0, businessesStaffed: 1 });
    const today = await get('/ceo/scoreboard', 'CEO');
    expect(today.body.date).toBe(NEXT);
    expect(today.body.leads).toBe(1);
  });

  /** Every split of a breakdown adds up to its total, exactly. */
  function expectAddsUp(d: { total: number; touched: number; notTouched: number; needsUsNow: { count: number }; byAge: { total: number; touched: number; notTouched: number }[]; bySource: { count: number }[]; byType: { jobSeeker: number; business: number; notKnown: number }; byTrade: { trades: { count: number }[]; notKnown: number } }) {
    expect(d.touched + d.notTouched).toBe(d.total);
    expect(d.needsUsNow.count).toBe(d.notTouched);
    expect(d.byAge).toHaveLength(4);
    expect(d.byAge.reduce((n, a) => n + a.total, 0)).toBe(d.total);
    for (const a of d.byAge) expect(a.touched + a.notTouched).toBe(a.total);
    expect(d.byAge.reduce((n, a) => n + a.touched, 0)).toBe(d.touched);
    expect(d.bySource.reduce((n, x) => n + x.count, 0)).toBe(d.total);
    expect(d.byType.jobSeeker + d.byType.business + d.byType.notKnown).toBe(d.total);
    expect(d.byTrade.trades.reduce((n, x) => n + x.count, 0) + d.byTrade.notKnown).toBe(d.total);
  }

  it('one day: who was touched (a staff reply, a call, an outcome) and who was not, and the splits add up', async () => {
    const res = await get(`/ceo/scoreboard?date=${DAY}`, 'CEO');
    const d = res.body.leadsDetail;
    expect(res.body.from).toBe(DAY);
    expect(res.body.to).toBe(DAY);
    expectAddsUp(d);
    expectAddsUp(res.body.couldNotCloseDetail);
    expect(d.total).toBe(res.body.leads);
    // Strict (27 Dec 2026): answered = nobody of ours owes them a reply or a call back right now.
    // A (staff reply, and the missed call was reached), B (the chat was closed with an outcome), D (answered call) are answered; C (missed call, nobody called back),
    // E (a staff message from the day BEFORE does not count: they wrote again and wait), F (only the software wrote; a staff message that failed) are waiting.
    expect(d).toMatchObject({ total: 6, touched: 3, notTouched: 3, needsUsNow: { count: 3 } });
    expect(d.needsUsNow.oldestWaitingSince).toBe(at(DAY, '09:30').toISOString()); // E, whose first contact in the range was 09:30
    // The clock says it is the 16th: everyone first reached us yesterday.
    expect(d.byAge).toEqual([
      { group: 'today', total: 0, touched: 0, notTouched: 0 },
      { group: 'yesterday', total: 6, touched: 3, notTouched: 3 },
      { group: 'days_2_7', total: 0, touched: 0, notTouched: 0 },
      { group: 'older', total: 0, touched: 0, notTouched: 0 },
    ]);
    expect(d.bySource).toEqual([{ source: 'chat', count: 4 }, { source: 'missed_call', count: 1 }, { source: 'answered_call', count: 1 }]); // A: its chat came first
    expect(d.byType).toEqual({ jobSeeker: 1, business: 0, notKnown: 5 }); // F has a job seeker record
    expect(d.byTrade).toEqual({ trades: [], notKnown: 6 });
    // Could not close = everyone but F.
    expect(res.body.couldNotCloseDetail).toMatchObject({ total: 5, touched: 3, notTouched: 2 });
  });

  it('a range: age groups, first way in, job seeker or business and the trade wanted, each adding up to the leads', async () => {
    const res = await get(`/ceo/scoreboard?from=2031-04-01&to=${NEXT}`, 'CEO');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: '2031-04-01', from: '2031-04-01', to: NEXT, leads: 12, closed: 2, couldNotClose: 11 });
    const d = res.body.leadsDetail;
    expectAddsUp(d);
    expectAddsUp(res.body.couldNotCloseDetail);
    // Answered: A, B, D, H (an agent called back), J (an agent replied). Waiting: C, E (wrote again after the agent's message), F, G, I, K (only the
    // software wrote), L.
    expect(d).toMatchObject({ total: 12, touched: 5, notTouched: 7, needsUsNow: { count: 7, oldestWaitingSince: at('2031-04-03', '09:00').toISOString() } });
    expect(d.byAge).toEqual([
      { group: 'today', total: 1, touched: 0, notTouched: 1 }, // G
      { group: 'yesterday', total: 5, touched: 3, notTouched: 2 }, // A B C D F
      { group: 'days_2_7', total: 5, touched: 2, notTouched: 3 }, // E H J K L: H and J answered
      { group: 'older', total: 1, touched: 0, notTouched: 1 }, // I
    ]);
    expect(d.bySource).toEqual([{ source: 'chat', count: 9 }, { source: 'missed_call', count: 2 }, { source: 'answered_call', count: 1 }]);
    expect(d.byType).toEqual({ jobSeeker: 3, business: 2, notKnown: 7 }); // F, I, L / J, K
    expect(d.byTrade.trades).toEqual(expect.arrayContaining([{ trade: 'Cook', count: 1 }, { trade: 'Electrician', count: 1 }, { trade: tradeName, count: 1 }]));
    expect(d.byTrade.trades).toHaveLength(3);
    expect(d.byTrade.notKnown).toBe(9);
    // Could not close leaves out F only (F paid on the 15th).
    expect(res.body.couldNotCloseDetail).toMatchObject({ total: 11, touched: 5, notTouched: 6 });
  });

  it('a range of one day is the same as date, and a bad range is refused', async () => {
    const one = await get(`/ceo/scoreboard?from=${DAY}&to=${DAY}`, 'CEO');
    const date = await get(`/ceo/scoreboard?date=${DAY}`, 'CEO');
    expect(one.body).toEqual(date.body);
    expect((await get(`/ceo/scoreboard?from=${NEXT}&to=${DAY}`, 'CEO')).status).toBe(400);
    expect((await get('/ceo/scoreboard?from=2029-01-01&to=2031-01-01', 'CEO')).status).toBe(400);
    expect((await get('/ceo/scoreboard?from=2031-04-01&to=nope', 'CEO')).status).toBe(400);
  });

  it('rejects a bad date', async () => {
    expect((await get('/ceo/scoreboard?date=15-04-2031', 'CEO')).status).toBe(400);
    expect((await get('/ceo/scoreboard?date=2031-13-40', 'CEO')).status).toBe(400);
    expect(scoreboardDay('2031-04-15', new Date()).toISOString()).toBe('2031-04-14T18:30:00.000Z');
  });

  it('is for the CEO only: manager, team lead, call agent, field agent, HR and finance are refused', async () => {
    for (const key of ['MGR', 'TL', 'CA', 'FA', 'HR', 'FIN']) expect((await get(`/ceo/scoreboard?date=${DAY}`, key)).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/ceo/scoreboard')).status).toBe(401);
  });

  it('carries no phone number', async () => {
    const res = await get(`/ceo/scoreboard?date=${DAY}`, 'CEO');
    expect(JSON.stringify(res.body)).not.toMatch(/\d{10}/);
    expect(JSON.stringify(res.body)).not.toContain(`90${base}`); // with the 90 of the test numbers: a bare 4 digits can equal a rupee amount (9900 = ₹99)
  });
});
