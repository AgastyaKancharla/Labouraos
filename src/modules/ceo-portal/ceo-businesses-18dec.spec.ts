import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CeoBusinessesService } from './ceo-businesses.service';
import { stripManagerMoney } from '../../common/rbac/money-visibility';
import { SearchService } from '../screens-call-agent/search.service';

/**
 * Owner, live on app.laboura.in, 18 Dec 2026 (CEO → Businesses):
 *  - "Open vacancies 0" for businesses whose vacancies still wait for the owner's yes (Tumbledry
 *    BZ-00003, Art of brass …): the list and the business page count every live vacancy and say
 *    how many wait.
 *  - "Lead · visit needed" for BZ-00011 Vital dresses, visited that day (GPS, photos), still a lead
 *    because the owner has not signed: the stage says "Visited · waiting for owner to sign".
 */
describe('CEO businesses (18 Dec): live vacancies and the stage', () => {
  const prisma = new PrismaService();
  const pricing = { current: jest.fn().mockResolvedValue({ noBypassMonths: 12 }) };
  const service = new CeoBusinessesService(prisma, pricing as never);
  const tag = `${Date.now()}`.slice(-6);
  const ids: string[] = [];
  let n = 0;

  async function business(name: string, verificationStatus = 'lead') {
    n += 1;
    const b = await prisma.business.create({
      data: {
        code: `BZ-D18${tag}${n}`,
        name,
        phone: `+9196${tag}${String(n).padStart(2, '0')}`,
        latitude: 12.95,
        longitude: 77.57,
        locality: 'Basavanagudi',
        businessType: 'clothing_store',
        verificationStatus,
      },
    });
    ids.push(b.id);
    return b;
  }
  const vacancy = (businessId: string, status: string, headcount = 1) =>
    prisma.vacancy.create({ data: { code: `VC-D18${tag}${randomUUID().slice(0, 6)}`, businessId, tradeSkill: 'Salesman', status, headcount } });
  const visit = (businessId: string) =>
    prisma.businessVisit.create({ data: { businessId, latitude: 12.95, longitude: 77.57, purpose: 'shop_visit', visitedAt: new Date('2026-12-18T05:00:00.000Z') } });
  const sign = (businessId: string) =>
    prisma.businessAgreement.create({
      data: {
        businessId, version: 'v1', termsHash: 'x', noBypassMonths: 12, noBypassPenaltyPercent: 15, feePercent: 15, gstPercent: 18,
        signedName: 'Owner', signedPhone: '+919600000000', signedAt: new Date('2026-12-18T06:00:00.000Z'), documentStoragePath: 'x',
      },
    });

  let tumbledry: { id: string; code: string };
  let vital: { id: string; code: string };
  let fresh: { id: string; code: string };
  let signed: { id: string; code: string };

  beforeAll(async () => {
    await prisma.$connect();
    tumbledry = await business('Tumbledry test');
    await vacancy(tumbledry.id, 'draft', 2);
    await vacancy(tumbledry.id, 'awaiting_confirmation');
    await vacancy(tumbledry.id, 'open', 3);
    await vacancy(tumbledry.id, 'pending_tl_check');
    // Never counted: filled and closed.
    await vacancy(tumbledry.id, 'filled');
    await vacancy(tumbledry.id, 'cancelled');
    vital = await business('Vital dresses test');
    await visit(vital.id);
    fresh = await business('Fresh lead test');
    signed = await business('Signed shop test');
    await sign(signed.id);
    await visit(signed.id);
  });

  afterAll(async () => {
    await prisma.vacancy.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.businessVisit.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: ids } } });
    await prisma.business.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  const list = (status?: string) => service.listBusinesses({ range: {}, page: { page: 1, pageSize: 50, skip: 0 }, search: `BZ-D18${tag}`, status });

  it('the list counts every live vacancy (open and waiting) and says how many wait; open stays open-only', async () => {
    const rows = (await list()).rows;
    const row = rows.find((r) => r.id === tumbledry.id)!;
    expect(row.vacancies).toEqual({ count: 4, positions: 7, open: 1, waitingForOwner: 2, waitingForCheck: 1 });
    expect(row).toMatchObject({ openVacancies: 1, openPositions: 3 });
    expect(rows.find((r) => r.id === fresh.id)!.vacancies).toEqual({ count: 0, positions: 0, open: 0, waitingForOwner: 0, waitingForCheck: 0 });
  });

  it('the stage says what is happening; the status and the "lead" filter stay as they were', async () => {
    const rows = (await list()).rows;
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by(vital.id)).toMatchObject({ status: 'lead', stage: { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' } });
    expect(by(fresh.id)).toMatchObject({ status: 'lead', stage: { code: 'lead_visit_needed', label: 'Saved by phone · agreement not signed' } });
    expect(by(signed.id)).toMatchObject({ status: 'lead', stage: { code: 'signed_not_verified' } });
    const leads = (await list('lead')).rows.map((r) => r.id);
    expect(leads).toEqual(expect.arrayContaining([vital.id, fresh.id, signed.id, tumbledry.id]));
  });

  it('the business page has the same count and stage', async () => {
    const page = await service.businessDetail(tumbledry.code, new Date('2026-12-18T10:00:00.000Z'));
    expect(page.tiles).toMatchObject({ openVacancies: 1, openPositions: 3, vacancies: { count: 4, positions: 7, waitingForOwner: 2, waitingForCheck: 1 } });
    const vitalPage = await service.businessDetail(vital.id, new Date('2026-12-18T10:00:00.000Z'));
    expect(vitalPage.stage).toEqual({ code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' });
  });

  it('search (call agent console, Laboura Field) says the waiting vacancies apart from the open ones', async () => {
    const search = new SearchService(prisma, { log: jest.fn() } as never);
    const out = await search.search({ sub: randomUUID(), role: 'ceo' } as never, 'Tumbledry test', 'business');
    expect(out.results.find((r) => r.id === tumbledry.id)!.extra).toEqual({ openVacancies: 1, vacanciesWaitingForOwner: 2, vacanciesWaitingForCheck: 1 });
  });

  it('21 Dec: each Hiring trade carries its offered salary, and a Manager keeps it', async () => {
    const shop = await business('Salary shop test');
    const vac = (data: Record<string, unknown>) =>
      prisma.vacancy.create({ data: { code: `VC-D21${tag}${randomUUID().slice(0, 6)}`, businessId: shop.id, status: 'open', ...data } as never });
    await vac({ tradeSkill: 'Cook', roleTitle: 'Head chef', headcount: 1, salaryMinPaise: 1800000, salaryMaxPaise: 2200000, salaryPeriod: 'monthly' });
    await vac({ tradeSkill: 'Cook', roleTitle: 'head chef', headcount: 1, salaryMinPaise: 2000000, salaryMaxPaise: 2500000, salaryPeriod: 'monthly' });
    await vac({ tradeSkill: 'Helper', headcount: 2, salaryMinPaise: 1200000, salaryPeriod: 'monthly' });
    await vac({ tradeSkill: 'Helper', headcount: 1, salaryMinPaise: 50000, salaryPeriod: 'daily' });
    await vac({ tradeSkill: 'Packer', headcount: 1 });
    const row = (await list()).rows.find((r) => r.id === shop.id)!;
    expect(row.vacancyTrades).toEqual([
      { trade: 'Helper', positions: 2, salaryMinPaise: 1200000, salaryMaxPaise: 1200000, salaryPeriod: 'monthly' },
      { trade: 'Head chef', positions: 2, salaryMinPaise: 1800000, salaryMaxPaise: 2500000, salaryPeriod: 'monthly' },
      { trade: 'Helper', positions: 1, salaryMinPaise: 50000, salaryMaxPaise: 50000, salaryPeriod: 'daily' },
      { trade: 'Packer', positions: 1, salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: null },
    ].sort((a, b) => b.positions - a.positions || a.trade.localeCompare(b.trade)));
    for (const t of row.vacancyTrades) for (const v of [t.salaryMinPaise, t.salaryMaxPaise]) expect(v === null || Number.isInteger(v)).toBe(true);
    // A Manager sees no company money, but the offered salary is a job detail and stays.
    const forManager = stripManagerMoney({ vacancyTrades: row.vacancyTrades }) as { vacancyTrades: typeof row.vacancyTrades };
    expect(forManager.vacancyTrades).toEqual(row.vacancyTrades);
  });
});
