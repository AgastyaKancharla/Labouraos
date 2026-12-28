import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { istDayKey } from '../ceo-portal/ceo-common';

jest.setTimeout(180000);

/** Owner, 28 Dec 2026: the Businesses list. The database is shared, so exact numbers come from a Team Lead's own team. */
describe('PBL business', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const people: Record<string, { id: string; token: string }> = {};
  const ids: Record<string, string> = {};

  async function mk(key: string, role: string, boss: { reportsToId?: string; teamLeadId?: string } = {}) {
    const staff = await prisma.staff.create({
      data: {
        code: `PBL-${key}-${ts}`, name: `PBL ${key}`, email: `PBL_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active',
        reportsToId: boss.reportsToId ?? null, teamLeadId: boss.teamLeadId ?? null, city: 'Bengaluru',
      },
    });
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const phone = (n: number) => `+917${tail}${String(n).padStart(3, '0')}`.slice(0, 13);

  async function business(key: string, n: number, owner: string, o: { name?: string; signed?: boolean; plan?: string; paid?: boolean; asked?: boolean } = {}) {
    const paidAt = o.paid ? new Date(Date.now() - 2 * 86_400_000) : null;
    const row = await prisma.business.create({
      data: {
        code: `BZ-PBL-${tail}-${key}`, name: o.name ?? `PBL Shop ${key} ${tail}`, phone: phone(n), ownerName: 'Owner', accountAgentId: owner,
        verificationStatus: 'verified', businessType: 'restaurant', firstHireRequired: true, firstHirePlan: o.plan ?? 'starter', firstHirePaidAt: paidAt,
      },
    });
    if (o.signed) {
      await prisma.businessAgreement.create({
        data: {
          businessId: row.id, version: '1.3', termsHash: 'h', noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
          signedName: 'Owner', signedPhone: phone(n), signedAt: new Date(Date.now() - 3 * 86_400_000), documentStoragePath: 'x',
        },
      });
    }
    if (o.paid || o.asked) {
      await pay(`${key}F`, { type: 'first_hire_fee', businessId: row.id, amount: o.paid ? 49900 : 0, expectedAmountPaise: 49900, status: o.paid ? 'succeeded' : 'pending', confirmedAt: paidAt });
    }
    return row.id;
  }
  async function pay(key: string, data: { type: string; amount: number; status: string; businessId: string; placementId?: string; expectedAmountPaise?: number; confirmedAt?: Date | null }) {
    const row = await prisma.payment.create({
      data: {
        code: `PY-PBL-${tail}-${key}`, type: data.type, amount: data.amount, status: data.status, subjectType: 'business', subjectId: data.businessId,
        businessId: data.businessId, placementId: data.placementId ?? null, expectedAmountPaise: data.expectedAmountPaise ?? null, confirmedAt: data.confirmedAt ?? null,
      },
    });
    return row.id;
  }
  async function vacancy(key: string, businessId: string, trade: string, status: string, headcount: number) {
    const row = await prisma.vacancy.create({
      data: { code: `VC-PBL-${tail}-${key}`, businessId, tradeSkill: trade, status, headcount, salaryMinPaise: 1500000, salaryMaxPaise: 1800000 },
    });
    return row.id;
  }
  /** Every key ending "Paise" but the job salary ones a Manager is shown. */
  const paiseKeys = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => paiseKeys(v, out));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.endsWith('Paise') && !k.startsWith('salary')) out.push(k);
        paiseKeys(v, out);
      }
    }
    return out;
  };

  async function boot() {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager');
    const leadA = await mk('leadA', 'team_lead', { reportsToId: mgr.id });
    const leadB = await mk('leadB', 'team_lead');
    await mk('agentA', 'call_agent', { teamLeadId: leadA.id, reportsToId: leadA.id });
    await mk('agentB', 'call_agent', { teamLeadId: leadB.id, reportsToId: leadB.id });
    await mk('hr', 'hr');
    await mk('finance', 'finance');
    await mk('field', 'field_agent');
  }

  const WORK = `Zpbl${tail}`;
  const mine = (path: string, extra = '') => `/lists/businesses${path}?section=team&from=${istDayKey(new Date())}${extra}`;

  beforeAll(async () => {
    await boot();
    const a = people.agentA.id;
    ids.unsigned = await business('1', 1, a);
    await vacancy('1', ids.unsigned, WORK, 'draft', 2);
    ids.noVacancy = await business('2', 2, a, { signed: true });
    ids.asked = await business('3', 3, a, { signed: true, asked: true });
    await vacancy('3', ids.asked, WORK, 'open', 3);
    ids.paid = await business('4', 4, a, { signed: true, paid: true });
    await vacancy('4', ids.paid, WORK, 'open', 1);
    ids.percent = await business('5', 5, a, { signed: true, plan: 'full_at_selection' });
    await vacancy('5', ids.percent, WORK, 'open', 1);
    ids.other = await business('6', 6, people.agentB.id, { signed: true });
  });

  const sum = (o: Record<string, number>) => Object.values(o).reduce((x, y) => x + y, 0);

  it('tiles: each business and vacancy counted once, parts adding up to the total', async () => {
    const res = await get('leadA', mine('/summary'));
    expect(res.status).toBe(200);
    const { steps, money, vacancies, promise, whoPays, work } = res.body;
    expect(steps.total).toBe(5);
    expect(sum(steps.stuck)).toBe(5);
    expect(steps.stuck).toEqual({ unsigned_no_vacancy: 0, unsigned_has_vacancy: 1, signed_link_not_sent: 1, signed_link_not_paid: 1, signed_pays_at_selection: 1, paid: 1 });
    expect(money.firstHire499).toEqual({ total: 4, paid: 1, linkSentNotPaid: 1, notAsked: 2 });
    expect(money.firstHirePercent).toEqual({ total: 1, paid: 0, linkSentNotPaid: 0, notAsked: 0, nothingUntilSelection: 1 });
    expect(vacancies.total).toBe(4);
    expect(sum(vacancies.byState)).toBe(4);
    expect(vacancies.people).toBe(7);
    expect(sum(vacancies.peopleByState)).toBe(7);
    expect(promise.total).toBe(1);
    expect(promise.rows[0]).toMatchObject({ id: ids.paid, state: 'running', day: 2, daysLeft: 13 });
    expect(whoPays.totals).toMatchObject({ businesses: 4, people: 7, firstAtPercent: 1, laterPeople: 3 });
    expect(work).toEqual([expect.objectContaining({ trade: WORK, vacancies: 4, people: 7 })]);
    expect(res.body.showsMoney).toBe(false);
  });

  it('rupee totals are the CEO\'s only; a Manager gets no amount at all', async () => {
    const [ceo, lead, mgr] = await Promise.all([get('ceo', '/lists/businesses/summary'), get('leadA', mine('/summary')), get('mgr', '/lists/businesses/summary')]);
    expect(ceo.body.money.receivedPaise).toBeGreaterThanOrEqual(49900);
    expect(ceo.body.promise.paidPaise).toBeGreaterThanOrEqual(49900);
    for (const res of [lead, mgr]) {
      expect(res.status).toBe(200);
      expect(paiseKeys(res.body)).toEqual([]);
      expect(JSON.stringify(res.body)).not.toContain('₹');
    }
    // The Manager's money filter removes any key ending "fee": the payment state must not be one.
    const rows = await get('mgr', mine(''));
    expect(rows.body.rows.length).toBeGreaterThan(0);
    for (const row of [...rows.body.rows, ...mgr.body.whoPays.rows]) expect(row.first499).toEqual(expect.objectContaining({ state: expect.any(String) }));
  });

  it('scope: own team for a Team Lead, own businesses for an agent, nobody else', async () => {
    const lead = await get('leadA', mine(''));
    expect(lead.body.rows.map((r: { id: string }) => r.id).sort()).toEqual([ids.unsigned, ids.noVacancy, ids.asked, ids.paid, ids.percent].sort());
    const agent = await get('agentB', '/lists/businesses');
    expect(agent.body.rows.map((r: { id: string }) => r.id)).toEqual([ids.other]);
    const manager = await get('mgr', mine(''));
    expect(manager.body.rows.map((r: { id: string }) => r.id)).not.toContain(ids.other);
    for (const who of ['hr', 'finance', 'field']) {
      for (const path of ['', '/summary', '/facets', '/export']) expect((await get(who, `/lists/businesses${path}`)).status).toBe(403);
    }
  });

  it('rows: tabs, date range and search', async () => {
    const all = await get('leadA', mine(''));
    expect(all.body).toMatchObject({ total: 5, matched: 5 });
    expect(sum(all.body.tabs)).toBe(5);
    const needs = await get('leadA', mine('', '&tab=needs'));
    expect(needs.body.rows.map((r: { id: string }) => r.id)).toEqual([ids.unsigned]);
    const none = await get('leadA', '/lists/businesses?section=team&to=2020-01-01');
    expect(none.body.total).toBe(0);
    const found = await get('leadA', mine('', `&q=${encodeURIComponent(`Shop 3 ${tail}`)}`));
    expect(found.body.rows.map((r: { id: string }) => r.id)).toEqual([ids.asked]);
    expect((await get('leadA', '/lists/businesses?from=yesterday')).status).toBe(400);
    expect((await get('leadA', '/lists/businesses?sort=rich')).status).toBe(400);
  });

  it('every filter choice counts exactly the rows it shows', async () => {
    const facets = (await get('leadA', mine('/facets'))).body.facets as Record<string, Array<{ value: string; count: number }>>;
    let checked = 0;
    for (const [key, choices] of Object.entries(facets)) {
      for (const choice of choices) {
        const res = await get('leadA', mine('', `&${key}=${encodeURIComponent(choice.value)}`));
        expect([key, choice.value, res.body.matched]).toEqual([key, choice.value, choice.count]);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(10);
    expect(facets.first499).toEqual(expect.arrayContaining([expect.objectContaining({ value: 'paid', count: 1 }), expect.objectContaining({ value: 'link_sent', count: 1 })]));
    expect((await get('leadA', mine('', '&first499=paid&agreement=link_sent'))).body.matched).toBe(0);
  });

  it('download: Manager and CEO only, no money column for a Manager, audited without the search text', async () => {
    expect((await get('agentA', '/lists/businesses/export')).status).toBe(403);
    expect((await get('leadA', '/lists/businesses/export')).status).toBe(403);
    const ceo = await get('ceo', `/lists/businesses/export?what=filtered&q=${tail}`);
    expect(ceo.status).toBe(200);
    expect(ceo.headers['content-type']).toContain('text/csv');
    expect(ceo.text.startsWith('\uFEFF')).toBe(true);
    expect(ceo.text).toContain('Total received (Rs)');
    const mgr = await get('mgr', `/lists/businesses/export?what=filtered&q=${tail}`);
    expect(mgr.status).toBe(200);
    expect(mgr.text).not.toContain('(Rs)');
    expect(mgr.text).toContain(`BZ-PBL-${tail}-4`);
    expect(mgr.text).not.toContain(`BZ-PBL-${tail}-6`);
    const log = await prisma.auditLog.findFirst({ where: { actorId: people.mgr.id, action: 'business.list_exported' }, orderBy: { createdAt: 'desc' } });
    expect(log).not.toBeNull();
    expect((log!.after as { rows: number }).rows).toBe(5);
    expect(JSON.stringify(log!.after)).not.toContain(tail);
  });

  afterAll(async () => {
    await app.close();
  });
});
