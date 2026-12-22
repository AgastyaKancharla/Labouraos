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

  async function chat(p: string, day: string, hhmm: string) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: p, status: 'open', openedAt: at(day, hhmm), lastInboundAt: at(day, hhmm) } });
    convIds.push(c.id);
    await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', status: 'received', createdAt: at(day, hhmm), body: 'hi' } as never });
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
  async function business(key: string) {
    const b = await prisma.business.create({ data: { code: `BZ-SB-${tag}-${key}`, name: `Shop ${key}`, phone: phone(), ownerName: 'Owner', verificationStatus: 'verified' } });
    businessIds.push(b.id);
    return b;
  }
  async function vacancy(businessId: string, key: string, confirmedAt: Date | null) {
    const v = await prisma.vacancy.create({ data: { code: `VC-SB-${tag}-${key}`, businessId, tradeSkill: 'Cook', status: 'open', confirmedAt } });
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
    await missed(A, DAY, '11:00');
    await inboundCall(A, DAY, '12:00');
    const bConv = await chat(B, DAY, '10:30');
    await missed(C, DAY, '10:40');
    await inboundCall(D, DAY, '10:50');
    const eConv = await chat(E, '2031-04-14', '09:00');
    await prisma.whatsAppMessage.create({ data: { conversationId: eConv.id, direction: 'in', kind: 'text', status: 'received', createdAt: at(DAY, '09:30'), body: 'again' } as never });
    await chat(F, DAY, '13:00');
    await chat(G, NEXT, '09:00');

    // B said fee too high (agent outcome); E has no outcome.
    const o = await prisma.contactOutcome.create({ data: { channel: 'whatsapp', conversationId: bConv.id, staffId: ceoId, outcome: 'not_interested', reasons: ['fee_too_high'], createdAt: at(DAY, '15:00'), openedAt: at(DAY, '10:30') } });
    outcomeIds.push(o.id);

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
    expect(JSON.stringify(res.body)).not.toContain(base);
  });
});
