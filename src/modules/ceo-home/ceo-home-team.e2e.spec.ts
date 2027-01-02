import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { seededPricingService, SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';
import { PricingService } from '../pricing/pricing.service';
import type { fieldSummary } from './field/field.read';
import type { qualitySummary } from './quality/quality.read';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { CeoScoreboardClock } from '../ceo-scoreboard/ceo-scoreboard.clock';

/**
 * CEO Home sections 2 (Agents), 3 (Staff day), 7 (Field) and 8 (Quality and system) against a real database, on a day no other
 * test uses. Numbers that are "right now" for the whole company are compared before and after seeding.
 */
const DAY = '2031-09-10'; // a Wednesday
const at = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00+05:30`);
const RANGE = `from=${DAY}&to=${DAY}`;
/** The attendance settings the numbers below are worked out with. */
const POLICY = { ...SEEDED_PRICING_POLICY, shiftStart: '09:30', shiftEnd: '18:30', lateGraceMinutes: 10, productionHoursFullDay: 8, shortBreakMinutes: 15, lunchMinutes: 30, weeklyOffDays: [0] };

describe('CEO Home sections 2, 3, 7 and 8', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = { now: () => at('20:00') };
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const stem = String(Math.floor(1000 + Math.random() * 8999));
  let n = 0;
  const phone = () => `+9187${stem}${String(1000 + (n += 1))}`;
  const made = { staff: [] as string[], seekers: [] as string[], businesses: [] as string[], tasks: [] as string[], calls: [] as string[], payments: [] as string[], chats: [] as string[], flags: [] as string[], messages: [] as string[], scores: [] as string[] };
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let before: { field: Awaited<ReturnType<typeof fieldSummary>>; quality: Awaited<ReturnType<typeof qualitySummary>> };

  async function staff(key: string, role: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({ data: { code: `H-${key}-${tag}`, name: `H ${key} ${tag}`, email: `h_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', ...extra } });
    made.staff.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
    return row;
  }
  const get = (path: string, key = 'CEO') => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);

  async function seeker(staffId: string, status = 'active') {
    const s = await prisma.jobSeeker.create({ data: { code: `JS-H-${tag}-${made.seekers.length}`, name: 'Seeker', phone: phone(), status, registeredByStaffId: staffId, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', createdAt: at('10:00') } });
    made.seekers.push(s.id);
    return s;
  }
  async function business(data: Record<string, unknown>) {
    const b = await prisma.business.create({ data: { code: `BZ-H-${tag}-${made.businesses.length}`, name: `H Shop ${made.businesses.length}`, phone: phone(), createdAt: at('10:00'), ...data } });
    made.businesses.push(b.id);
    return b;
  }
  async function task(staffId: string, number: string, opts: { at?: Date; tried?: boolean; status?: string; jobSeekerId?: string } = {}) {
    const when = opts.at ?? at('10:00');
    const t = await prisma.callbackTask.create({ data: { callId: `h_${tag}_${made.tasks.length}`, phone: number, assignedToStaffId: staffId, assignedAt: when, createdAt: when, status: opts.status ?? 'assigned', firstAttemptAt: opts.tried ? at('11:00') : null, jobSeekerId: opts.jobSeekerId } });
    made.tasks.push(t.id);
  }
  async function call(staffId: string, data: Record<string, unknown>) {
    const c = await prisma.callRecord.create({ data: { code: `CR-H-${tag}-${made.calls.length}`, provider: 'mock_telephony', providerCallId: `h_${tag}_${made.calls.length}`, direction: 'outbound', providerStatus: 'completed', staffId, createdAt: at('11:00'), ...data } });
    made.calls.push(c.id);
    return c;
  }
  async function day(staffId: string, loginAt: Date, logoutAt: Date | null, segments: [string, string, string | null][], totals: Record<string, number> = {}) {
    await prisma.attendanceDay.create({
      data: {
        staffId,
        date: new Date(`${DAY}T00:00:00.000Z`),
        loginAt,
        logoutAt,
        ...totals,
        segments: { create: segments.map(([status, from, to]) => ({ staffId, status, startedAt: at(from), endedAt: to ? at(to) : null, source: 'staff' })) },
      },
    });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CeoScoreboardClock)
      .useValue(clock)
      .overrideProvider(PricingService)
      .useValue(seededPricingService(POLICY))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo');
    for (const [key, role] of [['MGR', 'manager'], ['TL', 'team_lead'], ['FIN', 'finance'], ['HR', 'hr']]) await staff(key, role);
    before = { field: (await get(`/ceo/home/field?${RANGE}`).expect(200)).body, quality: (await get(`/ceo/home/quality?${RANGE}`).expect(200)).body };

    const a = await staff('A', 'call_agent');
    const b = await staff('B', 'call_agent');
    await staff('C', 'call_agent');
    const fa = await staff('FA', 'field_agent');

    // Section 3: A's day as in the design, B still signed in, C never signed in.
    await day(
      a.id,
      at('09:42'),
      at('18:24'),
      [
        ['available', '09:42', '11:36'],
        ['short_break', '11:36', '11:58'],
        ['available', '11:58', '14:29'],
        ['idle', '14:29', '14:52'],
        ['lunch', '14:52', '15:15'],
        ['available', '15:15', '16:47'],
        ['short_break', '16:47', '17:05'],
        ['available', '17:05', '18:24'],
      ],
      { lateMinutes: 12, productionSeconds: 436 * 60, breakSeconds: 63 * 60, idleSeconds: 23 * 60 },
    );
    await day(b.id, at('10:00'), null, [['available', '10:00', null]], { lateMinutes: 30 });

    // Section 2, block 1: four people given to A, one of them ringing twice; one old finished task is not counted.
    const reached = await seeker(a.id);
    await seeker(a.id, 'banned');
    const byNumber = phone();
    await task(a.id, reached.phone, { tried: true, jobSeekerId: reached.id });
    await task(a.id, reached.phone, { tried: true, at: at('10:30'), jobSeekerId: reached.id });
    await task(a.id, byNumber, { tried: true });
    await task(a.id, phone());
    await task(a.id, phone(), { at: at('10:00', '2031-09-01') });
    await task(a.id, phone(), { at: at('10:00', '2031-09-01'), status: 'completed' });
    // Reached: by the record. Not reached: rang back before the missed call, and an unanswered try.
    await call(a.id, { answered: true, subjectType: 'job_seeker', subjectId: reached.id, recordingStoragePath: 'x' });
    await call(a.id, { answered: true, customerPhoneHash: phoneProofHash(byNumber), createdAt: at('09:00') });
    await call(a.id, { answered: false, customerPhoneHash: phoneProofHash(byNumber) });
    // Block 2: one call to her picked up.
    await call(a.id, { direction: 'inbound', answered: true });
    // Rings to her phone that day: one answered, one missed, one with no report yet.
    for (const [i, outcome] of ['answered', 'missed', 'unknown'].entries()) {
      await prisma.agentRing.create({ data: { staffId: a.id, providerCallId: `h_${tag}_ring_${i}`, rangAt: at('11:00'), outcome } });
    }
    // Owner, 30 Dec 2026: a ring while she was at lunch is no ring to her and no call she missed.
    await prisma.agentRing.create({ data: { staffId: a.id, providerCallId: `h_${tag}_ring_lunch`, rangAt: at('15:00'), outcome: 'missed' } });
    // Block 3 and 4: the seeker above, one business; the Rs 99 and Rs 400 of one person count once.
    const shop = await business({ leadCreatedByStaffId: a.id });
    for (const [type, amount, subject] of [['activation', 9900, { jobSeekerId: reached.id }], ['activation_balance', 40000, { jobSeekerId: reached.id }], ['first_hire_fee', 49900, { businessId: shop.id }]] as const) {
      const p = await prisma.payment.create({ data: { code: `PY-H-${tag}-${made.payments.length}`, type, amount, status: 'succeeded', subjectType: 'x', subjectId: 'x', confirmedAt: at('12:00'), ...subject } });
      made.payments.push(p.id);
    }
    // Block 5: two chats given; one got a typed reply 10 minutes later, one only a link and still waits.
    for (const replied of [true, false]) {
      const chat = await prisma.whatsAppConversation.create({ data: { phone: phone(), assignedStaffId: a.id, assignedAt: at('12:00'), status: 'open', waitingSince: replied ? null : at('12:05') } });
      made.chats.push(chat.id);
      await prisma.whatsAppMessage.create({
        data: { conversationId: chat.id, direction: 'out', kind: replied ? 'text' : 'template', templateName: replied ? 'free_text' : 'consent_link', status: 'sent', sentByStaffId: a.id, createdAt: at('12:10') },
      });
    }

    // Section 7: an agent who left still holds two shops; three visits today, two flags and one far from the pin.
    const gone = await staff('GONE', 'field_agent', { status: 'deactivated', deactivatedAt: at('08:00') });
    const orphan = await business({ accountAgentId: gone.id });
    await business({ accountAgentId: gone.id });
    await business({ accountAgentId: fa.id });
    for (const [businessId, outcome] of [[orphan.id, 'interested_later'], [shop.id, 'owner_not_there'], [shop.id, null]] as const) {
      await prisma.businessVisit.create({ data: { businessId, staffId: gone.id, latitude: 12.9, longitude: 77.6, outcome, visitedAt: at('13:00') } });
    }
    for (const kind of ['visit_short', 'visit_short', 'visit_far_from_pin']) {
      const f = await prisma.reviewFlag.create({ data: { code: `FL-H-${tag}-${made.flags.length}`, kind, subjectType: 'business', subjectId: `h_${tag}_${made.flags.length}` } });
      made.flags.push(f.id);
    }

    // Section 8: two checks (one a critical fail) and the week's failed messages.
    for (const [i, score, fails] of [[0, 80, []], [3, 90, ['x']]] as const) {
      const s = await prisma.callQualityScore.create({ data: { callRecordId: made.calls[i], staffId: a.id, scoredByStaffId: ids.TL, checks: [], score, criticalFails: [...fails], createdAt: at('15:00') } });
      made.scores.push(s.id);
    }
    for (const [status, errorCode, template] of [
      ['failed', '131048', 'missed_call_thanks'],
      ['failed', '131048', 'consent_link'],
      ['failed', '132001', 'laboura_reach_out'],
      ['failed', '999', 'x'],
      ['blocked', null, 'call_attempt_notice'],
    ] as const) {
      const m = await prisma.messageLog.create({ data: { channel: 'whatsapp', status, errorCode, template, subjectType: 'job_seeker', subjectId: reached.id, createdAt: at('16:00') } });
      made.messages.push(m.id);
    }
  }, 120000);

  afterAll(async () => {
    await prisma.messageLog.deleteMany({ where: { id: { in: made.messages } } });
    await prisma.callQualityScore.deleteMany({ where: { id: { in: made.scores } } });
    await prisma.reviewFlag.deleteMany({ where: { id: { in: made.flags } } });
    await prisma.businessVisit.deleteMany({ where: { businessId: { in: made.businesses } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: made.chats } } });
    await prisma.payment.deleteMany({ where: { id: { in: made.payments } } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: made.tasks } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: made.calls } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: made.staff } } });
    await prisma.business.deleteMany({ where: { id: { in: made.businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: made.seekers } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: made.staff } } });
    await prisma.staff.deleteMany({ where: { id: { in: made.staff } } });
    await app.close();
  });

  it('agents: every number is the one expected and equals the list it opens', async () => {
    const body = (await get(`/ceo/home/agents?${RANGE}`).expect(200)).body;
    const row = (key: string) => body.rows.find((r: { staffId: string }) => r.staffId === ids[key]);
    expect(row('A')).toMatchObject({
      loggedIn: true,
      worked: true,
      missed: { given: 4, called: 2, pickedUp: 1, notPickedUp: 1, notCalledYet: 2, connectPercent: 50 },
      live: { rang: 3, picked: 1, missed: 1 },
      registered: { jobSeekers: 1, businesses: 1 },
      paymentsTaken: { jobSeekers: 1, businesses: 1 },
      chats: { given: 2, replied: 1, replyMedianMinutes: 10, needReply: 1 },
    });
    expect(row('B')).toMatchObject({ loggedIn: true, worked: false });
    expect(row('C')).toMatchObject({ loggedIn: false, worked: false });
    const a = row('A');
    const cells: [string, number][] = [
      ['given', a.missed.given], ['called', a.missed.called], ['picked_up', a.missed.pickedUp], ['not_picked_up', a.missed.notPickedUp], ['not_called_yet', a.missed.notCalledYet],
      ['picked', a.live.picked], ['job_seekers', 1], ['businesses', 1], ['pay_job_seekers', 1], ['pay_businesses', 1], ['chats_given', 2], ['replied', 1], ['need_reply', 1],
    ];
    for (const [cell, value] of cells) {
      const list = (await get(`/ceo/home/agents/list?${RANGE}&staffId=${ids.A}&cell=${cell}`).expect(200)).body;
      expect([cell, list.count, list.rows.length]).toEqual([cell, value, value]);
    }
    expect((await get(`/ceo/home/agents/list?${RANGE}&cell=given`).expect(200)).body.count).toBe(body.total.missed.given);
    expect(body.total.live).toEqual({ rang: expect.any(Number), picked: expect.any(Number), missed: expect.any(Number) });
    expect((await get(`/ceo/home/agents/list?${RANGE}&staffId=${ids.A}&cell=rang`).expect(200)).body.count).toBe(3);
    expect((await get(`/ceo/home/agents/list?${RANGE}&staffId=${ids.A}&cell=ring_missed`).expect(200)).body.count).toBe(1);
    expect(body.loggedIn).toBe(body.rows.filter((r: { loggedIn: boolean }) => r.loggedIn).length);
    expect(body.total.missed.given).toBe(body.total.missed.called + body.total.missed.notCalledYet);
    await get('/ceo/home/agents/list?cell=everything').expect(400);
  });

  it('staff day: the day adds up, an open day is counted live and nothing is saved', async () => {
    const body = (await get(`/ceo/home/staff-day?${RANGE}`).expect(200)).body;
    const row = (key: string) => body.rows.find((r: { staffId: string }) => r.staffId === ids[key]);
    expect(body.shift).toMatchObject({ start: '09:30', end: '18:30', productionSeconds: 8 * 3600, shortBreaks: 2 });
    expect(row('A')).toMatchObject({ now: 'signed_out', lateMinutes: 12, earlyMinutes: 6, productionSeconds: 436 * 60, breakSeconds: 63 * 60, idleSeconds: 23 * 60, shortSeconds: 44 * 60 });
    expect(row('A').shortParts).toEqual({ late: 12, early: 6, extraBreak: 3, idle: 23, startOfDay: 0, stayedExtra: 0, other: 0 });
    expect(row('A').breaks.map((x: { kind: string; overMinutes: number }) => [x.kind, x.overMinutes])).toEqual([['short', 7], ['lunch', -7], ['short', 3]]);
    expect(row('B')).toMatchObject({ now: 'available', logoutAt: null, productionSeconds: 10 * 3600, shortSeconds: 0 });
    expect(row('C')).toMatchObject({ now: 'not_signed_in', loginAt: null, shortSeconds: 0 });
    expect(await prisma.attendanceDay.findFirst({ where: { staffId: ids.B }, select: { productionSeconds: true } })).toEqual({ productionSeconds: 0 });
    const signedIn = body.rows.filter((r: { loginAt: string | null }) => r.loginAt);
    expect(body.team.loggedIn).toBe(signedIn.length);
    expect(body.team.productionSeconds).toBe(signedIn.reduce((s: number, r: { productionSeconds: number }) => s + r.productionSeconds, 0));
  });

  it('field: agents, visits, shops left behind and flags', async () => {
    const f = (await get(`/ceo/home/field?${RANGE}`).expect(200)).body;
    const was = before.field;
    expect(f.agents.active).toBe(was.agents.active + 1);
    expect(f.agents.switchedOff.map((a: { code: string }) => a.code)).toContain(`H-GONE-${tag}`);
    expect(f.visits.byOutcome).toEqual({ interested_later: 1, owner_not_there: 1, not_interested: 0, onboarded: 0, no_outcome: 1 });
    expect(f.visits.count).toBe(3);
    expect(f.visits.allDays).toBe(was.visits.allDays + 3);
    expect(f.shopsWithoutAgent.byAgent).toContainEqual({ name: `H GONE ${tag}`, shops: 2 });
    expect(f.shopsWithoutAgent.count).toBe(f.shopsWithoutAgent.byAgent.reduce((s: number, x: { shops: number }) => s + x.shops, 0));
    expect(f.visitsToCheck.visitShort).toBe(was.visitsToCheck.visitShort + 2);
    expect(f.visitsToCheck.visitFarFromPin).toBe(was.visitsToCheck.visitFarFromPin + 1);
    expect(f.visitsToCheck.count).toBe(f.visitsToCheck.visitShort + f.visitsToCheck.visitFarFromPin);
    expect(f.nobodyGoingBack).toBe(was.nobodyGoingBack + 1);
  });

  it('quality: calls checked, flags and message health add up', async () => {
    const q = (await get(`/ceo/home/quality?${RANGE}`).expect(200)).body;
    expect(q.calls).toMatchObject({ answered: 3, withRecording: 1, checked: 2, averageScore: 40, criticalFails: 1 });
    expect(q.calls.target).toBe(q.calls.targetPerAgent * q.calls.agents);
    expect(q.flags.count).toBe(before.quality.flags.count + 3);
    expect(q.flags.count).toBe(q.flags.byKind.reduce((s: number, x: { count: number }) => s + x.count, 0));
    // The same number as the Quality badge.
    expect(q.flags.count).toBe((await get('/review-flags?status=open').expect(200)).body.length);
    expect(q.messages).toMatchObject({ failed: 4, missedCallAmongMetaLimit: 1, consentLinksAmongMetaLimit: 1, stoppedBySwitch: 1, notApprovedTemplates: ['laboura_reach_out'] });
    expect(q.messages.byCode).toEqual([{ code: '131048', count: 2 }, { code: '132001', count: 1 }, { code: 'other', count: 1 }]);
    expect(q.switches.find((s: { key: string }) => s.key === 'link_chat_only')).toMatchObject({ default: 'on' });
  });

  it('a switched-off agent has no line, but their work stays in the Total', async () => {
    const before = { agents: (await get(`/ceo/home/agents?${RANGE}`).expect(200)).body, days: (await get(`/ceo/home/staff-day?${RANGE}`).expect(200)).body };
    await prisma.staff.update({ where: { id: ids.A }, data: { status: 'deactivated' } });
    await prisma.staff.update({ where: { id: ids.C }, data: { status: 'pending_invite' } });
    try {
      const agents = (await get(`/ceo/home/agents?${RANGE}`).expect(200)).body;
      const listed = agents.rows.map((r: { staffId: string }) => r.staffId);
      expect(listed).not.toContain(ids.A);
      expect(listed).toEqual(expect.arrayContaining([ids.B, ids.C]));
      expect(agents.switchedOff).toContain(`H A ${tag}`);
      expect(agents.total).toEqual(before.agents.total);
      expect((await get(`/ceo/home/agents/list?${RANGE}&cell=given`).expect(200)).body.count).toBe(agents.total.missed.given);
      const days = (await get(`/ceo/home/staff-day?${RANGE}`).expect(200)).body;
      expect(days.rows.map((r: { staffId: string }) => r.staffId)).not.toContain(ids.A);
      expect(days.switchedOff).toContain(`H A ${tag}`);
      expect(days.team).toEqual(before.days.team);
    } finally {
      await prisma.staff.updateMany({ where: { id: { in: [ids.A, ids.C] } }, data: { status: 'active' } });
    }
  });

  it('CEO only', async () => {
    for (const path of ['agents', 'agents/list?cell=given', 'staff-day', 'field', 'quality']) {
      for (const who of ['MGR', 'TL', 'FIN', 'HR', 'A', 'FA']) await get(`/ceo/home/${path}`, who).expect(403);
    }
  });
});
