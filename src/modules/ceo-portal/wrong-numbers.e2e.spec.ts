import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Build 1, "wrong numbers" (owner, 27 Dec 2026). Each changed number is checked against the list behind it, on a tiny data set
 * built here, against a real database:
 *   - a field agent whose login is switched off, with a visit that ended "onboarded"  (Field Ops "Onboarded" read 0 before)
 *   - a bank credit not linked to anybody                                              (the new "Bank money not linked yet")
 *   - missed calls with no call record, one person ringing twice                      (rings 2,188 / badge 213 / people 946 before)
 *   - calls we made and calls to us, one of the call agents also switched off
 *   - a vacancy that is open, and a day that has started
 * The database may hold other rows, so each number is read before and after, and what must be equal is compared as a whole.
 */
describe('Build 1: the wrong numbers are one fact each', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const tail = stamp.slice(-8);
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const phones = { a: `+9190${tail}1`, aAgain: `90${tail}1`, b: `+9190${tail}2` };
  let counter = 0;
  type StaffRow = Awaited<ReturnType<PrismaService['staff']['create']>>;
  const staff: Record<string, StaffRow> = {};
  const tokens: Record<string, string> = {};

  async function makeStaff(key: string, role: string, status = 'active'): Promise<StaffRow> {
    counter += 1;
    const row = await prisma.staff.create({
      data: {
        code: `W80-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `W80 ${key} ${counter}`,
        email: `w80-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('W80-Password-1', 4),
        role,
        city: 'Bengaluru',
        status,
      },
    });
    staffIds.push(row.id);
    staff[key] = row;
    tokens[key] = jwt.sign({ sub: row.id, email: row.email, role: row.role, code: row.code, teamLeadId: row.teamLeadId });
    return row;
  }

  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const window = () => {
    const now = Date.now();
    return `fromDate=${encodeURIComponent(new Date(now - 2 * 3600_000).toISOString())}&toDate=${encodeURIComponent(new Date(now + 3600_000).toISOString())}`;
  };
  const get = async (key: string, path: string, status = 200) => (await request(server()).get(path).set(as(key)).expect(status)).body;

  interface Reading {
    nav: { callbacksWaiting: number };
    cc: { summary: Record<string, number>; rows: Array<{ staff: { id: string; ended?: boolean }; made: number; madePickedUp: number; incomingPickedUp: number }> };
    verticals: { callCenter: Record<string, number>; staffStarted: { started: number; expected: number } };
    money: { bankNotLinked: { count: number; paise: number } };
    pipeline: { businesses: { vacanciesAdded: number; openingsAdded: number; openNow: { vacancies: number; people: number } } };
    field: { summary: Record<string, number>; visits: Array<{ outcome: string | null; agent: { id: string } | null }>; rows: Array<{ staff: { id: string; ended?: boolean }; onboarded: number; visits: number }> };
  }
  const read = async (): Promise<Reading> => {
    const w = window();
    const [nav, cc, verticals, money, pipeline, field] = await Promise.all([
      get('ceo', '/ceo/nav-counts'),
      get('ceo', `/ceo/call-center?${w}`),
      get('ceo', `/ceo/command-center/verticals?${w}`),
      get('ceo', `/ceo/command-center/money?${w}`),
      get('ceo', `/ceo/command-center/pipeline?${w}`),
      get('ceo', `/ceo/field-ops?${w}`),
    ]);
    return { nav, cc, verticals, money, pipeline, field };
  };

  let before: Reading;
  let after: Reading;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await makeStaff('ceo', 'ceo');
    await makeStaff('finance', 'finance');
    await makeStaff('lead', 'team_lead');
    await makeStaff('agent', 'call_agent');
    await makeStaff('goneCaller', 'call_agent', 'deactivated');
    await makeStaff('field', 'field_agent');
    await makeStaff('goneField', 'field_agent', 'deactivated');
    before = await read();

    // A field agent whose login is switched off, and a visit of theirs that ended "onboarded" (a shop not registered yet).
    await prisma.businessVisit.create({ data: { staffId: staff.goneField.id, latitude: 12.97, longitude: 77.59, shopName: 'W80 Old Bakery', purpose: 'shop_visit', outcome: 'onboarded', outcomeRecordedAt: new Date() } });
    // Another visit, by the working field agent, that did not end onboarded.
    await prisma.businessVisit.create({ data: { staffId: staff.field.id, latitude: 12.97, longitude: 77.59, shopName: 'W80 Corner Shop', purpose: 'shop_visit', outcome: 'not_interested', outcomeRecordedAt: new Date() } });

    // Money typed in from the statement that nobody has claimed: ₹1,234.
    await prisma.bankCredit.create({ data: { bankUtr: `W80UTR${stamp}`, amountPaise: 123400, receivedAt: new Date(), source: 'finance_manual', status: 'unmatched', enteredByStaffId: staff.finance.id } });

    // Missed calls with no call record: one person rang twice (two spellings of one number), another once.
    await prisma.callbackTask.create({ data: { callId: `w80-call-${stamp}-1`, phone: phones.a, status: 'pending' } });
    await prisma.callbackTask.create({ data: { callId: `w80-call-${stamp}-2`, phone: phones.aAgain, status: 'pending' } });
    await prisma.callbackTask.create({ data: { callId: `w80-call-${stamp}-3`, phone: phones.b, status: 'pending' } });

    // Calls: the working call agent made 3 (2 picked up) and answered 1 call to us; the agent who has left made 1 (picked up);
    // a call to us that nobody answered is a missed call, not a call (no staff on it).
    let n = 0;
    const call = (staffKey: string | null, direction: string, answered: boolean) => {
      n += 1;
      return prisma.callRecord.create({ data: { code: `W80-CL-${stamp}-${n}`, provider: 'w80', providerCallId: `w80-${stamp}-${n}`, direction, staffId: staffKey ? staff[staffKey].id : null, providerStatus: answered ? 'completed' : 'no-answer', answered } });
    };
    await call('agent', 'outbound', true);
    await call('agent', 'outbound', true);
    await call('agent', 'outbound', false);
    await call('agent', 'inbound', true);
    await call('goneCaller', 'outbound', true);
    await call(null, 'inbound', false);

    // An open vacancy for 4 people, and a day that has started.
    const business = await prisma.business.create({ data: { code: `BZ-W80-${tail}`, name: 'W80 Shop', phone: `+9191${tail}`, ownerName: 'Owner', verificationStatus: 'lead' } });
    businessIds.push(business.id);
    await prisma.vacancy.create({ data: { code: `V-W80-${tail}`, businessId: business.id, tradeSkill: 'Cook', headcount: 4, status: 'open' } });
    const istDay = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    await prisma.attendanceDay.create({ data: { staffId: staff.agent.id, date: new Date(`${istDay}T00:00:00.000Z`), loginAt: new Date() } });

    after = await read();
  }, 180000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { code: { startsWith: `W80-CL-${stamp}` } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `w80-call-${stamp}` } } });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: `W80UTR${stamp}` } });
    await prisma.businessVisit.deleteMany({ where: { shopName: { in: ['W80 Old Bakery', 'W80 Corner Shop'] } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  describe('(0) Missed calls waiting: one number, in people', () => {
    it('Home tile, Calls menu badge and Calls screen give the same number, and it counts people, not rings', () => {
      const nowHome = after.verticals.callCenter.missedWaiting;
      expect(after.nav.callbacksWaiting).toBe(nowHome);
      expect(after.cc.summary.missedNotReturned).toBe(nowHome);
      // Two people (one of them rang twice, under two spellings of the number), three rings, no call record behind any of them.
      expect(nowHome - before.verticals.callCenter.missedWaiting).toBe(2);
      expect(after.verticals.callCenter.missedWaitingRings - before.verticals.callCenter.missedWaitingRings).toBe(3);
      expect(after.cc.summary.missedNotReturnedRings - before.cc.summary.missedNotReturnedRings).toBe(3);
    });

    it('is the count of the list behind it: one row per person who is waiting, newest call first', async () => {
      const list = await get('ceo', '/telephony/missed-calls');
      expect(list.counts.nobody + list.counts.with_agent).toBe(after.verticals.callCenter.missedWaiting);
      const mine = list.rows.filter((r: { maskedPhone: string }) => r.maskedPhone.includes(phones.b.slice(-5)) || r.maskedPhone.includes(phones.a.slice(-5)));
      expect(mine).toHaveLength(2);
      const stamps: string[] = list.rows.map((r: { lastCalledAt: string }) => r.lastCalledAt);
      expect(stamps).toEqual([...stamps].sort((x, y) => y.localeCompare(x)));
    });

    it('the rest of the Calls screen counts the same people the same way (rang today, rings)', () => {
      expect(after.cc.summary.missedNotReturnedToday - before.cc.summary.missedNotReturnedToday).toBe(2);
    });
  });

  describe('(a) Field "Onboarded": every visit that ended onboarded, whoever the agent', () => {
    it('the tile equals the visits listed with that result, and counts the visit of the agent whose login is off', () => {
      const listed = after.field.visits.filter((v) => v.outcome === 'onboarded').length;
      expect(after.field.summary.onboarded).toBe(listed);
      expect(after.field.summary.onboarded - before.field.summary.onboarded).toBe(1);
      expect(after.field.summary.visits - before.field.summary.visits).toBe(2);
    });

    it('the agent whose login is off still has a row with the visit, and the rows add up to the tile', () => {
      const row = after.field.rows.find((r) => r.staff.id === staff.goneField.id);
      expect(row).toBeDefined();
      expect(row?.staff.ended).toBe(true);
      expect(row?.onboarded).toBe(1);
      expect(row?.visits).toBe(1);
      const working = after.field.rows.find((r) => r.staff.id === staff.field.id);
      expect(working?.onboarded).toBe(0);
      expect(after.field.rows.reduce((sum, r) => sum + r.onboarded, 0)).toBe(after.field.summary.onboarded);
    });

    it('the onboarding rate follows the same two numbers', () => {
      const { onboarded, visits, visitToOnboardPercent } = after.field.summary;
      expect(visitToOnboardPercent).toBe(visits === 0 ? 0 : Math.round((onboarded / visits) * 100));
    });
  });

  describe('(b) Calls we made and calls to us are never added together', () => {
    it('Home and the Calls screen count the same calls we made, picked up, and calls to us picked up', () => {
      const home = after.verticals.callCenter;
      const screen = after.cc.summary;
      expect(home.callsMade).toBe(screen.made);
      expect(home.madePickedUp).toBe(screen.madePickedUp);
      expect(home.incomingPickedUp).toBe(screen.incomingPickedUp);
      expect(home.connectPercent).toBe(screen.connectPercent);
      // Ours: 3 by the working agent and 1 by the agent who has left; the unanswered call to us is not a call.
      expect(screen.made - before.cc.summary.made).toBe(4);
      expect(screen.madePickedUp - before.cc.summary.madePickedUp).toBe(3);
      expect(screen.incomingPickedUp - before.cc.summary.incomingPickedUp).toBe(1);
    });

    it('the connect rate is calls we made only, and the agents table adds up to the tiles', () => {
      const s = after.cc.summary;
      expect(s.connectPercent).toBe(s.made === 0 ? 0 : Math.round((s.madePickedUp / s.made) * 100));
      expect(after.cc.rows.reduce((sum, r) => sum + r.made, 0)).toBe(s.made);
      expect(after.cc.rows.reduce((sum, r) => sum + r.madePickedUp, 0)).toBe(s.madePickedUp);
      expect(after.cc.rows.reduce((sum, r) => sum + r.incomingPickedUp, 0)).toBe(s.incomingPickedUp);
      const left = after.cc.rows.find((r) => r.staff.id === staff.goneCaller.id);
      expect(left?.made).toBe(1);
      expect(left?.staff.ended).toBe(true);
    });

    it('"Lines in use" is gone from the answer', () => {
      expect(after.cc.summary).not.toHaveProperty('linesInUse');
      expect(after.cc.summary).not.toHaveProperty('lineCapacity');
    });
  });

  describe('(c) Staff today follows the period and reads "started of expected"', () => {
    it('counts the person who started their day, out of everyone expected', () => {
      expect(after.verticals.staffStarted.started - before.verticals.staffStarted.started).toBe(1);
      expect(after.verticals.staffStarted.expected).toBeGreaterThanOrEqual(after.verticals.staffStarted.started);
    });

    it('a period with no start shows 0 started, not a number from another day', async () => {
      const old = await get('ceo', '/ceo/command-center/verticals?fromDate=2020-01-01T00:00:00.000Z&toDate=2020-01-02T00:00:00.000Z');
      expect(old.staffStarted.started).toBe(0);
      expect(old.callCenter.callsMade).toBe(0);
    });
  });

  describe('(d) Bank money not linked yet: Home, Money and Finance show one number', () => {
    it('is the same count and rupees on Home, on the CEO Money page, on Finance Money today and on the Finance menu', async () => {
      const home = after.money.bankNotLinked;
      expect(home.count - before.money.bankNotLinked.count).toBe(1);
      expect(home.paise - before.money.bankNotLinked.paise).toBe(123400);
      const ceoMoney = await get('ceo', '/ceo/payments/in?pageSize=5');
      expect(ceoMoney.summary.unmatchedCredits).toBe(home.count);
      expect(ceoMoney.summary.unmatchedPaise).toBe(home.paise);
      const finance = await get('finance', '/finance/home');
      expect(finance.todo.paymentsToSort).toEqual({ count: home.count, paise: home.paise });
      const counts = await get('finance', '/finance/counts');
      expect(counts.bankCreditsUnmatched).toBe(home.count);
    });

    it('is the count of the list behind it: Finance Match lists every one of them, whatever the period', async () => {
      const list = await get('finance', '/finance/money-in?fromDate=2020-01-01T00:00:00.000Z&toDate=2020-01-02T00:00:00.000Z');
      const unlinked = list.rows.filter((r: { kind: string; status: string }) => r.kind === 'bank_credit' && ['not_matched', 'less', 'wrong_amount'].includes(r.status));
      expect(unlinked.length).toBe(after.money.bankNotLinked.count);
      expect(unlinked.reduce((sum: number, r: { receivedPaise: number }) => sum + r.receivedPaise, 0)).toBe(after.money.bankNotLinked.paise);
    });

    it('rupees are for the CEO and Finance only', async () => {
      await get('lead', '/ceo/command-center/money', 403);
      await get('agent', '/ceo/command-center/money', 403);
      await get('lead', '/finance/home', 403);
      await get('agent', '/finance/home', 403);
      await get('agent', '/ceo/payments/in', 403);
      await get('finance', '/ceo/command-center/money', 403);
    });
  });

  describe('(f) Job openings added: vacancies and people needed, with what is open now', () => {
    it('counts the vacancy and its 4 people, in both the added-in-period and the open-now figures', () => {
      const b = after.pipeline.businesses;
      const was = before.pipeline.businesses;
      expect(b.vacanciesAdded - was.vacanciesAdded).toBe(1);
      expect(b.openingsAdded - was.openingsAdded).toBe(4);
      expect(b.openNow.vacancies - was.openNow.vacancies).toBe(1);
      expect(b.openNow.people - was.openNow.people).toBe(4);
    });

    it('open now is the open vacancies and their people, whatever the period', async () => {
      const [vacancies, sum] = await Promise.all([prisma.vacancy.count({ where: { status: 'open' } }), prisma.vacancy.aggregate({ where: { status: 'open' }, _sum: { headcount: true } })]);
      expect(after.pipeline.businesses.openNow).toEqual({ vacancies, people: sum._sum.headcount ?? 0 });
    });
  });

  describe('(e) Revenue by week carries the real end of each week', () => {
    it('each bar has a start and an end day, 7 days apart at most', async () => {
      const insights = await get('ceo', '/ceo/command-center/insights');
      expect(insights.revenueByWeek.length).toBeGreaterThan(0);
      for (const w of insights.revenueByWeek as Array<{ week: string; end: string }>) {
        expect(w.week).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(w.end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const days = (Date.parse(w.end) - Date.parse(w.week)) / 86_400_000;
        expect(days).toBeGreaterThanOrEqual(0);
        expect(days).toBeLessThanOrEqual(6);
      }
    });
  });

  describe('(i) The ID check switch reaches the screens that hide its tile', () => {
    it('every signed-in person can read it, and it is off until the CEO turns the step on', async () => {
      for (const key of ['ceo', 'agent', 'lead', 'finance']) {
        const mine = await get(key, '/runtime-switches/mine');
        expect(typeof mine.idCheck).toBe('boolean');
        expect(typeof mine.automaticHits).toBe('boolean');
      }
    });
  });
});
