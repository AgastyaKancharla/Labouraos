import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DAY_MS, istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { graphRange } from './list-graphs.rules';

jest.setTimeout(180000);

/**
 * Owner, 23 Dec 2026: the graph strips on the Job Seekers and Businesses pages. The database is shared with other suites, so
 * exact numbers are asserted through a Team Lead's own team (every fixture row carries a trade that only this run uses), and
 * the CEO with "at least" and with the difference before and after the fixture.
 */
describe('Graph strips on the Job Seekers and Businesses pages', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const TA = `ZgrapA${tail}`;
  const TB = `ZgrapB${tail}`;
  const TV = `ZgrapV${tail}`;
  const TU = `ZgrapU${tail}`;
  const TX = `ZgrapX${tail}`; // team B's trade
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const seekers: string[] = [];
  const businesses: string[] = [];
  const vacancies: string[] = [];
  const placements: string[] = [];
  const payments: string[] = [];
  const bans: string[] = [];
  const saved: Record<string, string | undefined> = {};
  let ceoBefore: { seekers: number; businesses: number };

  async function mk(key: string, role: string, boss: { reportsToId?: string; teamLeadId?: string; city?: string } = {}) {
    const staff = await prisma.staff.create({
      data: {
        code: `LGR-${key}-${ts}`, name: `LGR ${key}`, email: `lgr_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active',
        reportsToId: boss.reportsToId ?? null, teamLeadId: boss.teamLeadId ?? null, city: boss.city ?? 'Bengaluru',
      },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const phone = (n: number) => `+918${tail}${String(n).padStart(3, '0')}`.slice(0, 13);
  /** An instant on the IST day `k` days ago (k = 0: just now). */
  const at = (k: number) => (k === 0 ? new Date(Date.now() - 3000) : new Date(istStartOfDay(istDayKey(new Date(Date.now() - k * DAY_MS))).getTime() + 12 * 3600 * 1000));
  const dayOf = (k: number) => istDayKey(at(k));
  const dailyOf = (body: { daily: Array<{ day: string } & Record<string, number>> }, k: number) => body.daily.find((d) => d.day === dayOf(k))!;
  const paiseKeys = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => paiseKeys(v, out));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.toLowerCase().endsWith('paise')) out.push(k);
        paiseKeys(v, out);
      }
    }
    return out;
  };
  const noMoney = (res: { body: unknown }) => {
    expect(paiseKeys(res.body)).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain('₹');
    expect((res.body as { showsMoney: boolean }).showsMoney).toBe(false);
  };

  async function seeker(key: string, n: number, owner: string | null, createdAt: Date, trades: string[], o: { status?: string; anonymised?: boolean; code?: string } = {}) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: o.code ?? `JS-LGR-${tail}-${key}`, name: `Lgr Seeker ${key}`, phone: phone(n), status: o.status ?? 'lead', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner, createdAt,
        anonymisedAt: o.anonymised ? new Date() : null,
      },
    });
    seekers.push(row.id);
    for (const trade of trades) await prisma.jobSeekerTrade.create({ data: { jobSeekerId: row.id, trade } });
    return row.id;
  }
  async function business(key: string, n: number, owner: string | null, createdAt: Date, anonymised = false) {
    const row = await prisma.business.create({
      data: { code: `BZ-LGR-${tail}-${key}`, name: `Lgr Shop ${key}`, phone: phone(n), ownerName: 'Owner', accountAgentId: owner, verificationStatus: 'verified', createdAt, anonymisedAt: anonymised ? new Date() : null },
    });
    businesses.push(row.id);
    return row.id;
  }
  async function pay(key: string, data: { type: string; amount: number; status: string; jobSeekerId?: string; businessId?: string; placementId?: string; confirmedAt?: Date | null; paidAt?: Date | null; confirmedBy?: string | null; expectedAmountPaise?: number | null }) {
    const row = await prisma.payment.create({
      data: {
        code: `PY-LGR-${tail}-${key}`, type: data.type, amount: data.amount, status: data.status,
        subjectType: data.jobSeekerId ? 'job_seeker' : data.businessId ? 'business' : 'placement', subjectId: data.jobSeekerId ?? data.businessId ?? data.placementId ?? 'x',
        jobSeekerId: data.jobSeekerId ?? null, businessId: data.businessId ?? null, placementId: data.placementId ?? null,
        confirmedAt: data.confirmedAt ?? null, paidAt: data.paidAt ?? null, confirmedBy: data.confirmedBy ?? null, expectedAmountPaise: data.expectedAmountPaise ?? null,
      },
    });
    payments.push(row.id);
    return row.id;
  }
  async function agreement(businessId: string, signedAt: Date) {
    await prisma.businessAgreement.create({
      data: {
        businessId, version: '1.3', termsHash: 'h', noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
        signedName: 'Owner', signedPhone: phone(150), signedAt, documentStoragePath: 'x',
      },
    });
  }
  async function vacancy(key: string, businessId: string, trade: string, status: string, headcount: number, createdAt: Date, replacementForPlacementId: string | null = null) {
    const row = await prisma.vacancy.create({
      data: { code: `VC-LGR-${tail}-${key}`, businessId, tradeSkill: trade, status, headcount, createdAt, replacementForPlacementId },
    });
    vacancies.push(row.id);
    return row.id;
  }

  const ceoTotals = async () => {
    const [s, b] = await Promise.all([get('ceo', '/ceo/graphs/job-seekers'), get('ceo', '/ceo/graphs/businesses')]);
    expect(s.status).toBe(200);
    expect(b.status).toBe(200);
    return { seekers: s.body.inRange.receivedPaise as number, businesses: b.body.inRange.receivedPaise as number };
  };

  beforeAll(async () => {
    for (const k of ['LABOURA_SETUP', 'GRAPHS_LEAVE_OUT_PHONES', 'LIST_GRAPHS_CACHE_SECONDS']) saved[k] = process.env[k];
    process.env.LABOURA_SETUP = 'graphs-check'; // not the test setup, so a JS-T code is left out (the value 'live' is refused at start-up with the mock human check)
    process.env.LIST_GRAPHS_CACHE_SECONDS = '0';
    process.env.GRAPHS_LEAVE_OUT_PHONES = `${phone(7)}, ${phone(106)}`;

    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const ceo = await mk('ceo', 'ceo');
    const mgrA = await mk('mgrA', 'manager', { reportsToId: ceo.id, city: 'Bengaluru' });
    const mgrB = await mk('mgrB', 'manager', { reportsToId: ceo.id, city: 'Bengaluru' });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgrA.id, city: 'Bengaluru' });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgrB.id, city: 'Bengaluru' });
    await mk('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('caB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    await mk('fa', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('fin', 'finance', { reportsToId: ceo.id });
    await mk('hr', 'hr', { reportsToId: ceo.id });

    ceoBefore = await ceoTotals();

    // ---- Team A: job seekers
    const s1 = await seeker('1', 1, people.caA.id, at(0), [TA], { status: 'lead' });
    const s2 = await seeker('2', 2, people.caA.id, at(2), [TA, TB], { status: 'active' });
    const s3 = await seeker('3', 3, people.caA.id, at(20), [TB], { status: 'placed' });
    await seeker('4', 4, people.caA.id, at(0), [TA], { status: 'active', anonymised: true });
    const s5 = await seeker('5', 5, people.caA.id, at(0), [TA], { status: 'banned' });
    await seeker('T6', 6, people.caA.id, at(0), [TA], { status: 'active', code: `JS-T9${tail}` });
    await seeker('7', 7, people.caA.id, at(0), [TA], { status: 'active' });
    const s8 = await seeker('8', 8, people.caA.id, at(0), [], { status: 'paid_waiting_id' });
    // An unowned job seeker (Not assigned) with a trade only this run uses.
    await seeker('U', 9, null, at(1), [TU], { status: 'lead' });

    // Team B (clean fixture, for the same-number check): two today, one 3 days ago.
    await seeker('B1', 21, people.caB.id, at(0), [TX]);
    await seeker('B2', 22, people.caB.id, at(0), [TX]);
    await seeker('B3', 23, people.caB.id, at(3), [TX]);

    // ---- Team A: businesses
    const b1 = await business('1', 101, people.caA.id, at(0));
    const b2 = await business('2', 102, people.caA.id, at(3));
    const b3 = await business('3', 103, people.caA.id, at(0), true);
    const b4 = await business('4', 104, people.caA.id, at(0));
    const b5 = await business('5', 105, people.caA.id, at(0));
    await business('6', 106, people.caA.id, at(0)); // phone left out
    await business('B1', 121, people.caB.id, at(0));
    await prisma.permanentBan.create({ data: { subjectType: 'business', subjectId: b4, category: 'fraud', reason: 'test', phoneHash: `h4${tail}`, bannedByStaffId: ceo.id, bannedAt: new Date() } }).then((r) => bans.push(r.id));
    await prisma.permanentBan.create({ data: { subjectType: 'business', subjectId: b5, category: 'fraud', reason: 'test', phoneHash: `h5${tail}`, bannedByStaffId: ceo.id, bannedAt: new Date(), liftedAt: new Date(), liftedByStaffId: ceo.id, liftReason: 'test' } }).then((r) => bans.push(r.id));

    // Signed: b1 first on 1 day ago and again today (counts once, on the first day); b2 today.
    await agreement(b1, at(1));
    await agreement(b1, at(0));
    await agreement(b2, at(0));
    await agreement(b3, at(0));

    // ---- Vacancies
    const v1 = await vacancy('1', b1, TV, 'open', 3, at(0));
    await vacancy('2', b1, TV, 'draft', 2, at(0));
    await vacancy('3', b1, TV, 'cancelled', 9, at(0));
    await vacancy('5', b3, TV, 'open', 7, at(0)); // a left-out business
    await vacancy('6', b2, TV, 'filled', 5, at(0));

    // ---- Placement (joined today) and a replacement vacancy for it
    const pl = await prisma.placement.create({
      data: { code: `PL-LGR-${tail}`, vacancyId: v1, jobSeekerId: s3, businessId: b1, placementFee: 900000, gstAmount: 0, status: 'confirmed', joinedDate: at(0) },
    });
    placements.push(pl.id);
    await vacancy('4', b1, TV, 'open', 4, at(0), pl.id);

    // ---- Job seeker payments
    await pay('q1', { type: 'activation', amount: 9900, expectedAmountPaise: 9900, status: 'succeeded', jobSeekerId: s2, confirmedAt: at(0) });
    await pay('q2', { type: 'activation_balance', amount: 40000, status: 'completed', jobSeekerId: s2, confirmedAt: at(1) });
    await pay('q3', { type: 'activation', amount: 9900, status: 'pending', jobSeekerId: s1 });
    await pay('q4', { type: 'activation', amount: 9900, status: 'succeeded', jobSeekerId: s5, confirmedAt: at(0) });
    await pay('q5', { type: 'activation', amount: 49900, status: 'completed', jobSeekerId: s8, paidAt: at(0) });

    // ---- Business payments
    await pay('p1', { type: 'first_hire_fee', amount: 49900, status: 'succeeded', businessId: b1, confirmedAt: at(0) });
    await pay('p2', { type: 'placement_fee', amount: 300000, status: 'completed', placementId: pl.id, confirmedAt: at(0) });
    await pay('p3', { type: 'placement_fee', amount: 0, status: 'completed', businessId: b1, confirmedAt: at(0), confirmedBy: 'first_hire_credit' });
    await pay('p4', { type: 'first_hire_fee', amount: 49900, status: 'pending', businessId: b1 });
    await pay('p5', { type: 'first_hire_fee', amount: 49900, status: 'succeeded', businessId: b3, confirmedAt: at(0) });
    await pay('p6', { type: 'guarantee_upgrade', amount: 10000, status: 'succeeded', businessId: b2, confirmedAt: at(2) });
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await prisma.payment.deleteMany({ where: { id: { in: payments } } });
    await prisma.vacancy.updateMany({ where: { id: { in: vacancies } }, data: { replacementForPlacementId: null } });
    await prisma.placement.deleteMany({ where: { id: { in: placements } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancies } } });
    await prisma.permanentBan.deleteMany({ where: { id: { in: bans } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const bar = (body: { byTrade: Array<{ trade: string }> }, trade: string) => body.byTrade.find((b) => b.trade === trade) as unknown as Record<string, number> | undefined;

  it('Team Lead, job seekers: registered per day, paid people, by trade and totals are exactly the fixture', async () => {
    const res = await get('tlA', '/team-lead/graphs/job-seekers?section=team');
    expect(res.status).toBe(200);
    noMoney(res);
    expect(res.body.days).toBe(14);
    expect(res.body.daily).toHaveLength(14);
    // Left out: anonymised (4), banned (5), JS-T code (6), phone on the leave-out list (7). Left: s1, s2, s3, s8.
    expect(res.body.totals).toEqual({ people: 4, notPaid: 1, paid: 2, placed: 1, ended: 0, noTrade: 1 });
    expect(bar(res.body, TA)).toMatchObject({ people: 2, notPaid: 1, paid: 1, placed: 0, ended: 0, listed: false });
    expect(bar(res.body, TB)).toMatchObject({ people: 2, notPaid: 0, paid: 1, placed: 1 });
    expect(res.body.noTradeBar).toMatchObject({ people: 1, paid: 1 });
    // Every trade by name (27 Dec 2026): the typed trades are in `allTrades` with the name as typed, the old fields stay for older screens.
    const all = res.body.allTrades as Array<{ trade: string; listed: boolean; people: number }>;
    expect(all.find((b) => b.trade === TA)).toMatchObject({ people: 2, listed: false });
    expect(all.find((b) => b.trade === TB)).toMatchObject({ people: 2, listed: false });
    expect(all.length).toBeGreaterThanOrEqual(res.body.byTrade.length);
    expect(all.map((b) => b.people)).toEqual([...all.map((b) => b.people)].sort((x, y) => y - x));
    expect(res.body).toHaveProperty('otherTrades');
    // s1 and s8 today, s2 two days ago, s3 outside the 14 days.
    expect(res.body.inRange.registered).toBe(3);
    expect(dailyOf(res.body, 0).registered).toBe(2);
    expect(dailyOf(res.body, 2).registered).toBe(1);
    expect(res.body.daily.reduce((s: number, d: { registered: number }) => s + d.registered, 0)).toBe(res.body.inRange.registered);
    // Paid people today: s2 (Rs 99) and s8 (full fee, by paidAt). The balance, a pending payment and a banned person's payment do not count.
    expect(dailyOf(res.body, 0).paidPeople).toBe(2);
    expect(res.body.inRange).toMatchObject({ paidPeople: 2, paymentsCount: 3, joined: 1 });
    expect(res.body.paymentKinds).toEqual([
      { kind: 'first_part', paymentsCount: 1 },
      { kind: 'full', paymentsCount: 1 },
      { kind: 'balance', paymentsCount: 1 },
      { kind: 'again', paymentsCount: 0 },
    ]);
  });

  it('Team Lead, businesses: added, signed once, vacancies, payments are exactly the fixture', async () => {
    const res = await get('tlA', '/team-lead/graphs/businesses?section=team&days=30');
    expect(res.status).toBe(200);
    noMoney(res);
    expect(res.body.daily).toHaveLength(30);
    // Left out: anonymised b3, banned b4, phone-left-out b6. A business whose ban was lifted (b5) counts again.
    // Added: b1 (today), b2 (3 days ago), b5 (today).
    expect(res.body.inRange.added).toBe(3);
    expect(dailyOf(res.body, 0).added).toBe(2);
    // Signed: b1 on its FIRST agreement (1 day ago; the second one today does not count), b2 today.
    expect(res.body.inRange.signed).toBe(2);
    expect(dailyOf(res.body, 1).signed).toBe(1);
    expect(dailyOf(res.body, 0).signed).toBe(1);
    // Vacancies added: open 3, draft 2, filled 5. Not: cancelled, the replacement, a left-out business's.
    expect(res.body.inRange).toMatchObject({ vacancies: 3, openings: 10 });
    // Live now (the replacement is live too): open 3 + 4, waiting 2.
    expect(res.body.vacanciesByTrade).toEqual([{ trade: TV, vacancies: 3, openings: 9, openOpenings: 7, waitingOpenings: 2 }]);
    expect(res.body.allVacanciesByTrade).toEqual([{ trade: TV, vacancies: 3, openings: 9, openOpenings: 7, waitingOpenings: 2 }]);
    expect(res.body).toHaveProperty('otherTrades');
    // Payments: first-hire 1, placement 1 (through its placement), guarantee 1. Not: Rs 0 first-hire credit, pending, left-out business.
    expect(res.body.inRange).toMatchObject({ paymentsCount: 3, businessesPaid: 2 });
    expect(res.body.paymentKinds).toEqual([
      { kind: 'first_hire', paymentsCount: 1 },
      { kind: 'placement', paymentsCount: 1 },
      { kind: 'guarantee', paymentsCount: 1 },
      { kind: 'other', paymentsCount: 0 },
    ]);
  });

  it('CEO: has the rupees, adds up to the fixture, and sees at least the fixture', async () => {
    const after = await ceoTotals();
    expect(after.seekers - ceoBefore.seekers).toBe(9900 + 40000 + 49900);
    expect(after.businesses - ceoBefore.businesses).toBe(49900 + 300000 + 10000);
    const js = await get('ceo', '/ceo/graphs/job-seekers');
    expect(js.body.showsMoney).toBe(true);
    expect(js.body.inRange.registered).toBeGreaterThanOrEqual(3);
    expect(js.body.paymentKinds[0].receivedPaise).toBeGreaterThanOrEqual(9900);
    expect(js.body.daily[13].receivedPaise).toBeGreaterThanOrEqual(0);
    const bz = await get('ceo', '/ceo/graphs/businesses');
    expect(bz.body.showsMoney).toBe(true);
    expect(bz.body.inRange.added).toBeGreaterThanOrEqual(3);
    expect(bz.body.vacanciesByTrade.find((v: { trade: string }) => v.trade === TV)).toMatchObject({ vacancies: 3, openings: 9 });
  });

  it('Manager A sees his own tree, never Manager B\'s; Not assigned shows only unowned records', async () => {
    const a = await get('mgrA', '/manager/graphs/job-seekers?section=team');
    expect(a.status).toBe(200);
    noMoney(a);
    expect(a.body.totals.people).toBe(4);
    expect(bar(a.body, TA)).toBeDefined();
    expect(bar(a.body, TX)).toBeUndefined();
    expect(bar(a.body, TU)).toBeUndefined();
    const b = await get('mgrB', '/manager/graphs/job-seekers?section=team');
    expect(b.status).toBe(200);
    expect(b.body.totals.people).toBe(3);
    expect(bar(b.body, TX)).toMatchObject({ people: 3 });
    expect(bar(b.body, TA)).toBeUndefined();
    const unassigned = await get('mgrA', '/manager/graphs/job-seekers?section=unassigned');
    expect(unassigned.status).toBe(200);
    noMoney(unassigned);
    expect(bar(unassigned.body, TU)).toMatchObject({ people: 1, notPaid: 1 });
    expect(bar(unassigned.body, TA)).toBeUndefined();
    expect(bar(unassigned.body, TX)).toBeUndefined();
    const tlUn = await get('tlA', '/team-lead/graphs/job-seekers?section=unassigned');
    expect(bar(tlUn.body, TU)).toMatchObject({ people: 1 });
    expect(bar(tlUn.body, TA)).toBeUndefined();
    // Businesses: the same tree rule, no money.
    const bzA = await get('mgrA', '/manager/graphs/businesses?section=team');
    noMoney(bzA);
    expect(bzA.body.inRange).toMatchObject({ added: 3, signed: 2, paymentsCount: 3 });
    const bzB = await get('mgrB', '/manager/graphs/businesses?section=team');
    expect(bzB.body.inRange.added).toBe(1);
    expect(bzB.body.vacanciesByTrade.find((v: { trade: string }) => v.trade === TV)).toBeUndefined();
  });

  it('a Manager and a Team Lead never receive a rupee figure; the CEO\'s own answer has it', async () => {
    for (const [who, path] of [
      ['mgrA', '/manager/graphs/job-seekers'],
      ['mgrA', '/manager/graphs/businesses'],
      ['tlA', '/team-lead/graphs/job-seekers'],
      ['tlA', '/team-lead/graphs/businesses'],
    ] as const) {
      const res = await get(who, `${path}?days=30`);
      expect(res.status).toBe(200);
      noMoney(res);
      expect(res.text).not.toMatch(/Paise/i);
    }
    const ceo = await get('ceo', '/ceo/graphs/businesses?days=30');
    expect(ceo.text).toMatch(/receivedPaise/);
  });

  it('bad query: days=7 and section=foo are 400', async () => {
    for (const path of ['/ceo/graphs/job-seekers?days=7', '/ceo/graphs/businesses?days=abc', '/manager/graphs/job-seekers?days=7', '/team-lead/graphs/businesses?days=15']) {
      const who = path.startsWith('/ceo') ? 'ceo' : path.startsWith('/manager') ? 'mgrA' : 'tlA';
      expect((await get(who, path)).status).toBe(400);
    }
    expect((await get('mgrA', '/manager/graphs/job-seekers?section=foo')).status).toBe(400);
    expect((await get('tlA', '/team-lead/graphs/businesses?section=foo')).status).toBe(400);
    expect((await get('ceo', '/ceo/graphs/job-seekers?days=30')).status).toBe(200);
  });

  it('roles: finance, hr, call agent and field agent get 403 on all six routes; a Team Lead not on /ceo or /manager', async () => {
    const six = ['/ceo/graphs/job-seekers', '/ceo/graphs/businesses', '/manager/graphs/job-seekers', '/manager/graphs/businesses', '/team-lead/graphs/job-seekers', '/team-lead/graphs/businesses'];
    for (const who of ['fin', 'hr', 'caA', 'fa']) for (const path of six) expect((await get(who, path)).status).toBe(403);
    for (const path of six.slice(0, 4)) expect((await get('tlA', path)).status).toBe(403);
    for (const path of [...six.slice(0, 2), ...six.slice(4)]) expect((await get('mgrA', path)).status).toBe(403);
    for (const path of six.slice(2)) expect((await get('ceo', path)).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/ceo/graphs/job-seekers')).status).toBe(401);
  });

  it('same number on two screens: registered equals the list total for the same range (clean team) and the daily bars add up', async () => {
    const res = await get('tlB', '/team-lead/graphs/job-seekers?section=team');
    expect(res.status).toBe(200);
    const range = graphRange(new Date(res.body.generatedAt), 14);
    const list = await get('tlB', `/team-lead/job-seekers?section=team&fromDate=${encodeURIComponent(range.from.toISOString())}&toDate=${encodeURIComponent(range.to.toISOString())}&pageSize=50`);
    expect(list.status).toBe(200);
    expect(res.body.inRange.registered).toBe(3);
    expect(res.body.inRange.registered).toBe(list.body.total);
    expect(res.body.daily.reduce((s: number, d: { registered: number }) => s + d.registered, 0)).toBe(res.body.inRange.registered);
    expect(res.body.totals.people).toBe(3);
  });

  it('cache (on): a CEO answer is never served to a Team Lead, and one Team Lead never gets another\'s', async () => {
    process.env.LIST_GRAPHS_CACHE_SECONDS = '60';
    try {
      const ceo = await get('ceo', '/ceo/graphs/job-seekers');
      expect(ceo.body.showsMoney).toBe(true);
      const tl = await get('tlA', '/team-lead/graphs/job-seekers?section=team');
      noMoney(tl);
      expect(bar(tl.body, TA)).toBeDefined();
      const tlB = await get('tlB', '/team-lead/graphs/job-seekers?section=team');
      noMoney(tlB);
      expect(bar(tlB.body, TX)).toBeDefined();
      expect(bar(tlB.body, TA)).toBeUndefined();
      const again = await get('tlA', '/team-lead/graphs/job-seekers?section=team');
      expect(again.body.generatedAt).toBe(tl.body.generatedAt);
      const other = await get('tlA', '/team-lead/graphs/job-seekers?section=unassigned');
      expect(bar(other.body, TA)).toBeUndefined();
    } finally {
      process.env.LIST_GRAPHS_CACHE_SECONDS = '0';
    }
  });
});
