import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';

/**
 * Matches: business payment and vacancies on top of each job (owner, 23 Dec 2026, "per vacancy").
 * A payment ties to a vacancy only through its placement; the first-hire Rs 499 is business-level until the first person
 * is chosen, then it is credited to that person's vacancy.
 */
describe('Matches: business payment on top of each job', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let idService: IdService;
  const stamp = String(Date.now()).slice(-8);
  const trade = `Paytrade ${stamp}`;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const paymentIds: string[] = [];
  const placementIds: string[] = [];
  const ids: Record<string, string> = {};
  const people: Record<string, { id: string; role: string; code: string }> = {};
  let n = 0;
  const phone = () => `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  const bearer = (key: string) => `Bearer ${jwt.sign({ sub: people[key].id, role: people[key].role, code: people[key].code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function staff(key: string, role: string, reportsToId?: string) {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `MP-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Pay ${key}`, email: `mp-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Match-Password-1', 4), role, status: 'active', reportsToId: reportsToId ?? null,
        teamLeadId: role.endsWith('_agent') ? reportsToId ?? null : null,
      },
    });
    staffIds.push(s.id);
    people[key] = { id: s.id, role: s.role, code: s.code };
  }

  async function business(key: string, extra: { firstHirePaid?: boolean; plan?: string } = {}) {
    const b = await prisma.business.create({
      data: {
        code: `BZ-MP${stamp}${businessIds.length}`, name: `${key} Shop`, phone: phone(), ownerName: 'Owner', accountAgentId: people.agentA.id,
        verificationStatus: 'verified', pincode: '560078', locality: 'JP Nagar', firstHirePlan: extra.plan ?? 'starter',
        ...(extra.firstHirePaid ? { firstHireRequired: true, firstHirePaidAt: new Date() } : {}),
      },
    });
    businessIds.push(b.id);
    ids[key] = b.id;
  }

  async function vacancy(key: string, businessKey: string, headcount = 1) {
    const v = await prisma.vacancy.create({
      data: {
        code: `VC-MP${stamp}${vacancyIds.length}`, businessId: ids[businessKey], tradeSkill: trade, status: 'open', headcount,
        capturedByStaffId: people.agentA.id, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
      },
    });
    vacancyIds.push(v.id);
    ids[key] = v.id;
  }

  async function payment(businessKey: string, type: string, amount: number, placementId?: string) {
    const p = await prisma.payment.create({
      data: {
        code: await idService.generateCode('payment'), type, amount, status: 'succeeded', subjectType: placementId ? 'placement' : 'business',
        subjectId: placementId ?? ids[businessKey], businessId: ids[businessKey], ...(placementId ? { placementId } : {}), paidAt: new Date(), confirmedAt: new Date(),
      },
    });
    paymentIds.push(p.id);
  }

  async function placement(key: string, vacancyKey: string, businessKey: string, creditPaise: number) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-MP${stamp}${seekerIds.length}`, name: `Placed ${key}`, phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', registeredByStaffId: people.agentA.id,
      },
    });
    seekerIds.push(s.id);
    const p = await prisma.placement.create({
      data: {
        code: `PL-MP${stamp}${placementIds.length}`, vacancyId: ids[vacancyKey], businessId: ids[businessKey], jobSeekerId: s.id,
        placementFee: creditPaise, gstAmount: 0, status: 'confirmed', paidAt: new Date(), firstHirePlan: 'starter', firstHireCreditPaise: creditPaise,
      },
    });
    placementIds.push(p.id);
    ids[key] = p.id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    idService = app.get(IdService);
    await staff('mgr', 'manager');
    await staff('tl', 'team_lead', people.mgr.id);
    await staff('agentA', 'call_agent', people.tl.id);
    await staff('field', 'field_agent', people.tl.id);
    await staff('finance', 'finance');
    await staff('hr', 'hr');
    await staff('ceo', 'ceo');
    // A: paid the Rs 499, two vacancies (one needs 2). The first person is chosen on A1 and the Rs 499 is credited to it.
    await business('A', { firstHirePaid: true });
    await vacancy('A1', 'A', 2);
    await vacancy('A2', 'A', 1);
    await payment('A', 'first_hire_fee', 49900);
    await placement('pA1', 'A1', 'A', 49900);
    // B: has paid nothing, one vacancy.
    await business('B');
    await vacancy('B1', 'B');
    // C: paid the Rs 499 and has not chosen anyone yet; two open vacancies. The Rs 499 goes to the oldest open one (C1).
    await business('C', { firstHirePaid: true });
    await vacancy('C1', 'C');
    await vacancy('C2', 'C');
    await payment('C', 'first_hire_fee', 49900);
    // F: paid the Rs 499, no open vacancy (only a draft): the business is paid, no vacancy is marked.
    await business('F', { firstHirePaid: true });
    await vacancy('F1', 'F');
    await prisma.vacancy.update({ where: { id: ids.F1 }, data: { status: 'draft' } });
    await payment('F', 'first_hire_fee', 49900);
    // D: nothing is due before a hire ("15% at selection").
    await business('D', { plan: 'full_at_selection' });
    await vacancy('D1', 'D');
    // E: three vacancies each with a hire paid at 15% (placement fee tied through the placement), plus a ₹0 covered fee.
    await business('E', { firstHirePaid: true });
    await vacancy('E1', 'E', 2);
    await vacancy('E2', 'E', 2);
    await vacancy('E3', 'E');
    await vacancy('E4', 'E');
    await payment('E', 'first_hire_fee', 49900);
    await placement('pE1', 'E1', 'E', 49900);
    await placement('pE2', 'E2', 'E', 0);
    await payment('E', 'placement_fee', 250000, ids.pE2);
    await payment('E', 'placement_fee', 0, ids.pE1);
  }, 120000);

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.placement.deleteMany({ where: { id: { in: placementIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  type Pay = { paid: boolean; paidCount: number; firstHirePaid: boolean; paysAtSelection: boolean; paidAmountPaise?: number; vacancyCount: number; paidVacancies: number; notPaidVacancies: number; vacancies: Array<{ id: string; code: string; needs: number; paid: boolean; openings: number; chosen: number; paidPeople: number; words: string; amountPaise?: number }> };
  const today = async (who: string) => (await api().get('/matches/today').query({ trade, perJob: '20' }).set('Authorization', bearer(who))).body;
  const byVacancy = async (who: string) => (await api().get('/matches/vacancies').query({ trade }).set('Authorization', bearer(who)).expect(200)).body;
  const payOf = (rows: Array<{ id: string; businessPayment?: Pay | null }>, id: string) => rows.find((r) => r.id === id)?.businessPayment as Pay;

  // Today's matches only lists jobs somebody fits, so one paid job seeker with the same trade makes every job show.
  beforeAll(async () => {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-MPX${stamp}`, name: 'Fits Everyone', phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', minSalary: 1500000, maxSalary: 2000000,
        salaryPeriod: 'monthly', registeredByStaffId: people.agentA.id, pincode: '560078', locality: 'JP Nagar', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        paymentReceivedAt: new Date(), guaranteeStartsAt: new Date(), trades: { create: [{ trade, yearsExperience: 3, isPrimary: true }] },
      },
    });
    seekerIds.push(s.id);
  });

  it('CEO: business paid, how many, how much, and each vacancy with its own state and amount', async () => {
    const rows = (await today('ceo')).rows;
    const a = payOf(rows, ids.A1);
    expect(a).toMatchObject({ paid: true, paidCount: 1, firstHirePaid: true, paysAtSelection: false, paidAmountPaise: 49900, vacancyCount: 2, paidVacancies: 1, notPaidVacancies: 1 });
    // A1 needed 2 and one is taken: needs 1; the Rs 499 is credited to it. A2 is not paid.
    expect(a.vacancies).toEqual([
      expect.objectContaining({ id: ids.A1, needs: 1, paid: true, amountPaise: 49900 }),
      expect.objectContaining({ id: ids.A2, needs: 1, paid: false }),
    ]);
    expect(a.vacancies[1]).not.toHaveProperty('amountPaise');
  });

  it('not paid yet, and "15% at selection" (nothing due before a hire)', async () => {
    const rows = (await today('ceo')).rows;
    expect(payOf(rows, ids.B1)).toMatchObject({ paid: false, paidCount: 0, paysAtSelection: false, paidAmountPaise: 0, notPaidVacancies: 1 });
    expect(payOf(rows, ids.D1)).toMatchObject({ paid: false, paysAtSelection: true });
  });

  it('the Rs 499 paid before anyone is chosen belongs to the OLDEST open vacancy only; the others stay not paid', async () => {
    const c = payOf((await today('ceo')).rows, ids.C2);
    expect(c).toMatchObject({ paid: true, paidCount: 1, firstHirePaid: true, paidAmountPaise: 49900, paidVacancies: 1, notPaidVacancies: 1 });
    expect(c.vacancies[0]).toMatchObject({ id: ids.C1, paid: true, amountPaise: 49900 });
    expect(c.vacancies[1]).toMatchObject({ id: ids.C2, paid: false });
    expect(c.vacancies[1]).not.toHaveProperty('amountPaise');
    // The same for a call agent: paid, in words, and no amount at all (owner, 26 Dec 2026: only the CEO sees rupees).
    const agent = payOf((await today('agentA')).rows, ids.C1);
    expect(agent.vacancies[0]).toMatchObject({ id: ids.C1, paid: true });
    expect(agent.vacancies[0]).not.toHaveProperty('amountPaise');
    expect(agent).not.toHaveProperty('paidAmountPaise');
  });

  it('a Rs 499 already credited to a placement is not counted twice: the oldest-open rule does not apply to it', async () => {
    // Business A: its Rs 499 is credited to the first person's placement on A1; A2 (open, newer) stays not paid.
    const a = payOf((await today('ceo')).rows, ids.A1);
    expect(a.vacancies).toEqual([
      expect.objectContaining({ id: ids.A1, paid: true, amountPaise: 49900 }),
      expect.objectContaining({ id: ids.A2, paid: false }),
    ]);
    // Business E: Rs 499 credited to E1, fee paid on E2; the oldest open vacancy gets nothing extra (E1 is 49900, not 99800).
    const e = payOf((await today('ceo')).rows, ids.E3);
    expect(e.vacancies.find((v) => v.id === ids.E1)).toMatchObject({ amountPaise: 49900 });
  });

  it('a Rs 499 and no open vacancy: the business is paid and no vacancy is marked', async () => {
    const f = payOf((await byVacancy('ceo')).rows, ids.F1);
    expect(f).toMatchObject({ paid: true, paidCount: 1, paidAmountPaise: 49900, paidVacancies: 0 });
    expect(f.vacancies.every((v) => !v.paid)).toBe(true);
  });

  it('a hire fee ties to its vacancy through the placement; a ₹0 covered fee is not a payment; many vacancies keep their own amounts', async () => {
    const e = payOf((await today('ceo')).rows, ids.E3);
    // Two payments of money (the Rs 499 and the 2,500 fee); the 0 fee is not one.
    expect(e).toMatchObject({ paid: true, paidCount: 2, paidAmountPaise: 299900, vacancyCount: 4, paidVacancies: 2, notPaidVacancies: 2 });
    const byId = Object.fromEntries(e.vacancies.map((v) => [v.id, v]));
    expect(byId[ids.E1]).toMatchObject({ paid: true, amountPaise: 49900, needs: 1 });
    expect(byId[ids.E2]).toMatchObject({ paid: true, amountPaise: 250000, needs: 1 });
    expect(byId[ids.E3]).toMatchObject({ paid: false, needs: 1 });
  });

  /** The payment block of one job, as one string: nothing in it may be a rupee figure for anyone but the CEO. */
  const RUPEES = /paise|amount|₹|\bRs\b/i;

  it('a call agent, a field agent, a Team Lead and a Manager get no rupee amount in the payment block; only the CEO does', async () => {
    for (const who of ['agentA', 'field', 'tl', 'mgr']) {
      for (const body of [await today(who), await byVacancy(who)]) {
        const a = payOf(body.rows, ids.A1);
        expect(a).toMatchObject({ paid: true, paidCount: 1, paidVacancies: 1, notPaidVacancies: 1 });
        expect(JSON.stringify(a)).not.toMatch(RUPEES);
        // Not one block on the page carries an amount either.
        for (const row of body.rows) expect(JSON.stringify(row.businessPayment ?? {})).not.toMatch(RUPEES);
      }
    }
    const ceo = payOf((await today('ceo')).rows, ids.A1);
    expect(ceo.paidAmountPaise).toBe(49900);
    expect(ceo.vacancies[0].amountPaise).toBe(49900);
  });

  it('the payment says in words how many people are paid for, the same for every role', async () => {
    for (const who of ['ceo', 'agentA', 'tl', 'mgr']) {
      const a = payOf((await today(who)).rows, ids.A1);
      // A1 asks for 2 people and one is chosen and paid for (his fee is credited by the Rs 499).
      expect(a.vacancies[0]).toMatchObject({ id: ids.A1, openings: 2, chosen: 1, paidPeople: 1, words: 'Paid for 1 of 2 people · 1 not paid yet' });
      expect(a.vacancies[1]).toMatchObject({ id: ids.A2, paidPeople: 0, words: 'Not paid yet' });
    }
    const body = await today('agentA');
    expect(payOf(body.rows, ids.C1).vacancies[0]).toMatchObject({ id: ids.C1, words: 'Business fee paid · nobody chosen yet' });
    expect(payOf((await today('ceo')).rows, ids.D1).vacancies[0].words).toBe('Not paid yet · pays when a person is selected');
  });

  it('the by-vacancy list carries the same block, and asks for it once for the whole page (no query per row)', async () => {
    const body = await byVacancy('ceo');
    expect(payOf(body.rows, ids.A2)).toMatchObject({ paid: true, paidAmountPaise: 49900, vacancyCount: 2 });
    expect(payOf(body.rows, ids.B1)).toMatchObject({ paid: false });
    const spy = jest.spyOn(prisma.payment, 'findMany');
    await byVacancy('ceo');
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('Finance and HR still have no Matches tab', async () => {
    for (const who of ['finance', 'hr']) await api().get('/matches/today').set('Authorization', bearer(who)).expect(403);
  });
});
