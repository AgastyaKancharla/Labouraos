import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { VacancyListResponse, VacancyRow, VacancySummary } from './vacancy-list.types';

/** The Vacancies pages' server (owner, locked 28 Dec 2026): tiles, one list, "He wants this". */
describe('Vacancies pages: tiles, list and "He wants this"', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now()).slice(-8);
  const trade = `Listtrade ${stamp}`;
  const rareTrade = `Raretrade ${stamp}`;
  const nearArea = `Near Area ${stamp}`;
  const shop = `Shop ${stamp}`;
  const DAY = 86_400_000;
  // A far corner of the map, so no other test's pin or area is near these.
  const LAT = 8.5;
  const LON = 73.0;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  let areaId = '';
  const people: Record<string, { id: string; role: string; code: string }> = {};
  const codes: Record<string, string> = {};
  const vacancyId: Record<string, string> = {};
  let seekerId = '';
  let seekerCode = '';
  let n = 0;
  const phone = () => `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  const bearer = (key: string) => `Bearer ${jwt.sign({ sub: people[key].id, role: people[key].role, code: people[key].code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function staff(role: string) {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `VL-${stamp}-${i}`, name: `List ${role}`, email: `vl-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('List-Password-1', 4), role, status: 'active',
      },
    });
    staffIds.push(s.id);
    people[role] = { id: s.id, role: s.role, code: s.code };
  }

  async function business(key: string, plan: string, opts: { signed?: boolean; required?: boolean; paidDaysAgo?: number } = {}) {
    const paidAt = opts.paidDaysAgo === undefined ? null : new Date(Date.now() - opts.paidDaysAgo * DAY);
    const b = await prisma.business.create({
      data: {
        code: `BZ-VL${stamp}${businessIds.length}`, name: `${key} ${shop}`, phone: phone(), ownerName: 'Owner', verificationStatus: 'verified',
        pincode: '560078', locality: nearArea, firstHirePlan: plan, firstHireRequired: opts.required ?? false, firstHirePaidAt: paidAt,
      },
    });
    businessIds.push(b.id);
    if (opts.signed) {
      await prisma.businessAgreement.create({
        data: {
          businessId: b.id, version: '1.4', termsHash: 'test', noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
          signedName: 'Owner', signedPhone: b.phone, signedAt: new Date(), documentStoragePath: 'test/agreement.html',
        },
      });
    }
    if (paidAt) {
      await prisma.payment.create({
        data: {
          code: `PAY-VL${stamp}${businessIds.length}`, type: 'first_hire_fee', amount: 49900, status: 'succeeded', confirmedAt: paidAt,
          subjectType: 'business', subjectId: b.id, businessId: b.id,
        },
      });
    }
    return b.id;
  }

  async function vacancy(key: string, businessId: string, extra: { status?: string; km?: number; work?: string; max?: number; headcount?: number; ageDays?: number } = {}) {
    const v = await prisma.vacancy.create({
      data: {
        code: `VC-VL${stamp}${Object.keys(codes).length}`, businessId, tradeSkill: extra.work ?? trade, status: extra.status ?? 'open',
        headcount: extra.headcount ?? 1, salaryMinPaise: 1000000, salaryMaxPaise: extra.max ?? 1800000, salaryPeriod: 'monthly', locality: nearArea,
        latitude: LAT + (extra.km ?? 1) / 111.2, longitude: LON, createdAt: new Date(Date.now() - (extra.ageDays ?? 1) * DAY),
        capturedByStaffId: people.call_agent.id,
      },
    });
    codes[key] = v.code;
    vacancyId[key] = v.id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const role of ['ceo', 'call_agent', 'team_lead', 'manager', 'field_agent', 'finance']) await staff(role);
    areaId = (await prisma.area.create({ data: { name: nearArea, nameKey: nearArea.toLowerCase(), latitude: LAT, longitude: LON } })).id;

    const unsigned = await business('Unsigned', 'starter');
    await vacancy('draft', unsigned, { status: 'draft' });
    await vacancy('waiting', unsigned, { status: 'awaiting_confirmation' });
    await vacancy('unsigned', unsigned, { km: 2 });
    await vacancy('closed', unsigned, { status: 'closed' });
    const unpaid = await business('Unpaid', 'starter', { signed: true, required: true });
    await vacancy('feeDue', unpaid, { km: 3 });
    const paid = await business('Paid', 'guarantee', { signed: true, required: true, paidDaysAgo: 6 });
    await vacancy('covered', paid, { km: 14, headcount: 7, ageDays: 5, max: 2500000 });
    await vacancy('other', paid, { km: 40, ageDays: 2 });
    const later = await business('Later', 'full_at_selection', { signed: true, required: true });
    await vacancy('atSelection', later, { km: 8, work: rareTrade });
    await business('NoVacancy', 'starter', { signed: true, required: true, paidDaysAgo: 10 });

    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-VL${stamp}`, name: 'List Person', phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', minSalary: 2000000, maxSalary: 2600000, salaryPeriod: 'monthly', pincode: '560078',
        locality: nearArea, travelDistanceKm: 20, paymentReceivedAt: new Date(), trades: { create: [{ trade, yearsExperience: 1, isPrimary: true }] },
      },
    });
    seekerIds.push(s.id);
    seekerId = s.id;
    seekerCode = s.code;
  }, 120_000);

  afterAll(async () => {
    await prisma.vacancyMatchMark.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.payment.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.area.deleteMany({ where: { id: areaId } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const list = async (query: Record<string, string> = {}, who = 'call_agent'): Promise<VacancyListResponse> =>
    (await api().get('/lists/vacancies').query({ q: shop, ...query }).set('Authorization', bearer(who)).expect(200)).body;
  const row = (res: VacancyListResponse, key: string): VacancyRow => res.items.find((i) => i.code === codes[key])!;
  const keysOf = (res: VacancyListResponse) => res.items.map((i) => Object.keys(codes).find((k) => codes[k] === i.code));

  it('tiles: every job is in exactly one line and the sums add up', async () => {
    const body: VacancySummary = (await api().get('/lists/vacancies/summary').set('Authorization', bearer('ceo')).expect(200)).body;
    const { now, toDo } = body;
    expect(toDo.sum).toBe(now.jobs);
    expect(toDo.steps.reduce((s, x) => s + x.people, 0)).toBe(now.stillToFill);
    expect(now.filled + now.stillToFill).toBe(now.peopleWanted);
    const all = toDo.steps.flatMap((s) => s.codes);
    expect(new Set(all).size).toBe(now.jobs);
    const stepOfCode = (key: string) => toDo.steps.find((s) => s.codes.includes(codes[key]))?.step;
    expect(['draft', 'waiting', 'unsigned', 'feeDue', 'covered', 'other', 'atSelection', 'closed'].map(stepOfCode)).toEqual([
      'draft', 'owner_not_confirmed', 'not_signed', 'fee_needed', 'call_people', 'call_people', 'nobody_of_ours', undefined,
    ]);
    expect(now.ourSeekersPaid).toBeGreaterThanOrEqual(1);

    const soon = body.refundSoon.items.filter((i) => i.businessName.endsWith(shop));
    expect(soon.map((i) => [i.businessName.split(' ')[0], i.daysLeft, i.vacancies.length])).toEqual([['NoVacancy', 5, 0], ['Paid', 9, 2]]);
    expect(soon[1].amountPaise).toBe(49900);
    expect(soon[1].refundDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('list: can-book per plan, the money words and one covered job per payment', async () => {
    const res = await list();
    expect(res.total).toBeGreaterThanOrEqual(res.count);
    expect(res.count).toBe(7);
    expect(row(res, 'draft').canBook).toBe('draft');
    expect(row(res, 'waiting').canBook).toBe('after_owner_confirms');
    expect(row(res, 'unsigned').canBook).toBe('after_signing');
    expect(row(res, 'feeDue').canBook).toBe('after_499');
    expect(row(res, 'covered').canBook).toBe('can_book_now');
    expect(row(res, 'atSelection').canBook).toBe('can_book_now');
    expect(row(res, 'covered').money).toMatchObject({ kind: 'covered' });
    expect(row(res, 'covered').money.words).toContain('covers 1 of 7');
    expect(row(res, 'other').money.kind).toBe('paid_on_other');
    expect(row(res, 'atSelection').money.kind).toBe('at_selection');
    expect(row(res, 'feeDue').money.kind).toBe('not_paid');
    expect(row(res, 'covered')).toMatchObject({ ourPeople: 1, ourPeoplePaid: 1, headcount: 7, filled: 0, daysOpen: 5, addedBy: 'List call_agent', signed: true, distanceKm: null });
    // No place picked: can-book-now first, then oldest.
    expect(keysOf(res).slice(0, 3)).toEqual(['covered', 'other', 'atSelection']);
    expect(res.facets.trades.find((t) => t.trade === trade)).toMatchObject({ jobs: 6, ourPeople: 1, ourPeopleAskPaise: 2000000 });
  });

  it('list: distance bands when an area is picked, and the filters', async () => {
    const near = await list({ near: nearArea });
    expect(near.applied).toMatchObject({ near: nearArea, nearKnown: true });
    // Within 10 km: can book (8 km), then the fee (3 km), then the rest by distance; then 14 km; then 40 km.
    expect(keysOf(near)).toEqual(['atSelection', 'feeDue', 'draft', 'waiting', 'unsigned', 'covered', 'other']);
    expect(row(near, 'covered').distanceKm).toBeCloseTo(14, 0);

    expect((await list({ canBookOnly: 'true' })).items).toHaveLength(3);
    expect((await list({ payAtLeast: '20000' })).items.map((i) => i.code)).toEqual([codes.covered]);
    expect((await list({ stuck: 'not_signed' })).items.map((i) => i.code)).toEqual([codes.unsigned]);
    expect((await list({ status: 'draft' })).items.map((i) => i.code)).toEqual([codes.draft]);
    expect((await list({ trade: rareTrade })).items.map((i) => i.code)).toEqual([codes.atSelection]);
    expect((await list({ areas: 'Nowhere' })).items).toHaveLength(0);
    await api().get('/lists/vacancies').query({ stuck: 'nonsense' }).set('Authorization', bearer('call_agent')).expect(400);
  });

  it('forJobSeeker fills Near and Pays at least from what is saved; what the agent picks wins', async () => {
    const res = await list({ forJobSeeker: seekerCode });
    expect(res.applied).toMatchObject({ near: nearArea, nearKnown: true, payAtLeast: 20000, forJobSeeker: { id: seekerId, code: seekerCode } });
    expect(res.items.map((i) => i.code)).toEqual([codes.covered]);
    expect(res.items[0].distanceKm).toBeCloseTo(14, 0);
    const picked = await list({ forJobSeeker: seekerId, payAtLeast: '0' });
    expect(picked.items).toHaveLength(7);
    expect(picked.applied.payAtLeast).toBe(0);
  });

  it('"He wants this" is recorded once and is never a hit', async () => {
    const hits = () => prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
    const before = await hits();
    const post = () => api().post(`/lists/vacancies/${vacancyId.covered}/interest`).set('Authorization', bearer('call_agent')).send({ jobSeekerId: seekerId }).expect(201);
    const first = (await post()).body;
    expect(first).toMatchObject({ recorded: true, alreadyRecorded: false, vacancyCode: codes.covered });
    const second = (await post()).body;
    expect(second).toMatchObject({ alreadyRecorded: true, markId: first.markId });
    expect(await prisma.vacancyMatchMark.count({ where: { jobSeekerId: seekerId, kind: 'interested' } })).toBe(1);
    expect(await hits()).toEqual(before);
    // Never a hit, never money.
    expect((await hits()).status).toBe('active');
    await api().post(`/lists/vacancies/${vacancyId.closed}/interest`).set('Authorization', bearer('call_agent')).send({ jobSeekerId: seekerId }).expect(409);
  });

  it('roles: only the CEO and call agents; the tiles are the CEO’s; agents get no amount received', async () => {
    // vacancy interest route: every other role is 403
    for (const role of ['team_lead', 'manager', 'field_agent', 'finance']) {
      await api().get('/lists/vacancies').set('Authorization', bearer(role)).expect(403);
      await api().get('/lists/vacancies/summary').set('Authorization', bearer(role)).expect(403);
      await api().post(`/lists/vacancies/${vacancyId.covered}/interest`).set('Authorization', bearer(role)).send({ jobSeekerId: seekerId }).expect(403);
    }
    await api().get('/lists/vacancies/summary').set('Authorization', bearer('call_agent')).expect(403);
    await api().get('/lists/vacancies').expect(401);
    const agent = await list();
    expect(JSON.stringify(agent)).not.toMatch(/amountPaise/);
    expect(JSON.stringify(agent)).not.toMatch(/\+91|"phone/);
    expect(row(await list({}, 'ceo'), 'covered').money.amountPaise).toBe(49900);
  });
});
