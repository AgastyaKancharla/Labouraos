import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { TradeService } from './trade.service';
import { PricingService } from '../pricing/pricing.service';

const pricing = { current: jest.fn().mockResolvedValue({ salaryDaysPerMonth: 26 }) } as unknown as PricingService;

describe('TradeService', () => {
  it('queues one normalized suggestion and associates later subjects when the form has no salary to take a range from', async () => {
    const upsertSuggestion = jest.fn().mockResolvedValue({ id: 'suggestion-1' });
    const upsert = jest.fn().mockResolvedValue({});
    const tx = {
      trade: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null) },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue(null) },
      vacancy: { findUnique: jest.fn().mockResolvedValue(null) },
      tradeSuggestion: { upsert: upsertSuggestion },
      tradeSuggestionSubject: { upsert },
    };
    const service = new TradeService({} as PrismaService, {} as AuditService, pricing);

    await service.recordSuggestion(tx as never, '  Special   Cook ', 'staff-1', 'job_seeker', 'seeker-1');
    await service.recordSuggestion(tx as never, 'special cook', 'staff-2', 'vacancy', 'vacancy-1');

    expect(upsertSuggestion).toHaveBeenCalledTimes(2);
    expect(upsertSuggestion).toHaveBeenCalledWith(expect.objectContaining({
      where: { typedNameKey: 'special cook' },
      create: expect.objectContaining({ typedName: 'Special Cook', typedByStaffId: 'staff-1' }),
      update: {},
    }));
    expect(upsert).toHaveBeenCalledTimes(2);
  });

  it('owner, 17 Dec 2026: a trade a staff member types is added at once with the form\'s range (daily pay counted monthly)', async () => {
    const created = { id: 'trade-9', name: 'Special Cook', salaryMinPaise: 26 * 80000, salaryMaxPaise: 26 * 100000 };
    const createTrade = jest.fn().mockResolvedValue(created);
    const upsertSuggestion = jest.fn().mockResolvedValue({ id: 'suggestion-9' });
    const tx = {
      trade: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null), create: createTrade },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue({ minSalary: 80000, maxSalary: 100000, salaryPeriod: 'daily' }), findMany: jest.fn().mockResolvedValue([]) },
      tradeSuggestion: { upsert: upsertSuggestion },
      tradeSuggestionSubject: { upsert: jest.fn().mockResolvedValue({}) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const service = new TradeService({} as PrismaService, audit, { current: jest.fn().mockResolvedValue({ salaryDaysPerMonth: 26 }) } as unknown as PricingService);
    await service.recordSuggestion(tx as never, 'special  cook', 'staff-1', 'job_seeker', 'seeker-1');
    expect(createTrade).toHaveBeenCalledWith({ data: { name: 'Special Cook', nameKey: 'special cook', salaryMinPaise: 26 * 80000, salaryMaxPaise: 26 * 100000, minimumWageLevel: 'unskilled', addedByStaffId: 'staff-1', payFloorSet: false } });
    expect(upsertSuggestion).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ status: 'added', mappedToTradeId: 'trade-9' }) }));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'trade.added_from_form' }));
  });

  it('maps a suggestion by rewriting both entity types in one transaction and audit logs the change', async () => {
    const suggestion = { id: 'suggestion-1', typedName: 'Special Cook', status: 'waiting' };
    const trade = { id: 'trade-1', name: 'Cook', salaryMaxPaise: 2300000, active: true };
    const updateManySeekers = jest.fn().mockResolvedValue({ count: 2 });
    const updateManyVacancies = jest.fn().mockResolvedValue({ count: 1 });
    const updateSuggestion = jest.fn().mockResolvedValue({ ...suggestion, status: 'mapped' });
    const updateSeeker = jest.fn().mockResolvedValue({});
    const tx = {
      jobSeekerTrade: { updateMany: updateManySeekers },
      jobSeeker: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'seeker-1', code: 'JS-00001', city: 'Bengaluru', minSalary: 2500000,
          salaryPeriod: 'monthly', guaranteeFloorPaise: 2500000,
        }]),
        update: updateSeeker,
      },
      vacancy: { updateMany: updateManyVacancies },
      tradeSuggestion: { update: updateSuggestion },
    };
    const prisma = {
      tradeSuggestion: { findUnique: jest.fn().mockResolvedValue(suggestion) },
      trade: { findUnique: jest.fn().mockResolvedValue(trade) },
      $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const service = new TradeService(prisma, audit, pricing);

    const result = await service.mapSuggestion('suggestion-1', 'trade-1', 'manager-1');

    expect(updateManySeekers).toHaveBeenCalledWith({
      where: { trade: { equals: 'Special Cook', mode: 'insensitive' } }, data: { trade: 'Cook', typedAs: 'Special Cook' },
    });
    expect(updateManyVacancies).toHaveBeenCalledWith({
      where: { tradeSkill: { equals: 'Special Cook', mode: 'insensitive' } }, data: { tradeSkill: 'Cook' },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(updateSeeker).toHaveBeenCalledWith({ where: { id: 'seeker-1' }, data: { guaranteeFloorPaise: 2300000 } });
    expect(result).toMatchObject({ seekerTradesRewritten: 2, vacanciesRewritten: 1 });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 'manager-1', action: 'trade.suggestion_mapped', entityCode: 'suggestion-1',
    }));
  });

  it('recalculates a daily-salary candidate floor when their Other trade is added', async () => {
    const createdTrade = {
      id: 'trade-special', name: 'Special Cook', nameKey: 'special cook',
      salaryMinPaise: 1800000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled',
      active: true, sortOrder: 17,
    };
    const updateSeeker = jest.fn().mockResolvedValue({});
    const tx = {
      trade: { create: jest.fn().mockResolvedValue(createdTrade) },
      jobSeeker: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'seeker-1', code: 'JS-00002', city: 'Bengaluru', minSalary: 100000,
          salaryPeriod: 'daily', guaranteeFloorPaise: 2600000,
        }]),
        update: updateSeeker,
      },
    };
    const prisma = {
      $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const service = new TradeService(prisma, audit, pricing);

    await service.createTrade({
      name: 'Special Cook', salaryMinPaise: 1800000, salaryMaxPaise: 2300000,
    }, 'manager-1');

    expect(updateSeeker).toHaveBeenCalledWith({ where: { id: 'seeker-1' }, data: { guaranteeFloorPaise: 2300000 } });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      action: 'job_seeker.guarantee_floor_recalculated', entityCode: 'JS-00002',
    }));
  });

  it('21 Dec: the "usually earns" range is the real Bengaluru pay, even below the legal minimum', async () => {
    const prisma = {
      trade: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't1', name: 'Electrician', salaryMinPaise: 2100000, salaryMaxPaise: 3200000, minimumWageLevel: 'skilled' },
          { id: 't2', name: 'Helper', salaryMinPaise: 1200000, salaryMaxPaise: 1400000, minimumWageLevel: 'unskilled' },
        ]),
      },
    } as unknown as PrismaService;
    const policy = {
      legalMinimumWageEffectiveFrom: new Date('2026-04-01'),
      legalMinimumWageUnskilledPaise: 2300000, legalMinimumWageSemiSkilledPaise: 2500000,
      legalMinimumWageSkilledPaise: 2828500, legalMinimumWageHighlySkilledPaise: 3100000,
    } as never;
    const service = new TradeService(prisma, {} as AuditService, pricing);
    const [electrician, helper] = await service.listActive(policy, 1);
    expect(electrician).toMatchObject({ hintMinPaise: 2100000, hintMaxPaise: 3200000, salaryMinPaise: 2100000, salaryMaxPaise: 3200000, legalMinimumPaise: 2828500 });
    // A whole market range under the legal minimum still shows the market range (owner, 21 Dec 2026).
    expect(helper).toMatchObject({ hintMinPaise: 1200000, hintMaxPaise: 1400000, salaryMinPaise: 1200000, salaryMaxPaise: 1400000 });
  });

  it('owner, 23 Dec 2026: merging keeps one name, keeps the old names as search names and keeps the typed words', async () => {
    const from = { id: 'a', name: 'Security', alsoCalled: ['watchman'], active: true };
    const into = { id: 'b', name: 'Security guard', alsoCalled: ['guard'], active: true, salaryMaxPaise: 2400000 };
    const rows = [
      { id: 'r1', jobSeekerId: 's1', trade: 'Security', yearsExperience: 1, isPrimary: true, typedAs: null },
      { id: 'r2', jobSeekerId: 's2', trade: 'Security', yearsExperience: 4, isPrimary: false, typedAs: null },
    ];
    const rowUpdate = jest.fn().mockResolvedValue({});
    const rowDelete = jest.fn().mockResolvedValue({});
    const tradeUpdate = jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ ...(where.id === 'b' ? into : from), ...data }));
    const tx = {
      jobSeekerTrade: {
        findMany: jest.fn().mockResolvedValue(rows),
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'twin', yearsExperience: 2, isPrimary: true, typedAs: null }),
        update: rowUpdate,
        delete: rowDelete,
      },
      vacancy: { updateMany: jest.fn().mockResolvedValue({ count: 3 }) },
      trade: { update: tradeUpdate },
      jobSeeker: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const prisma = {
      trade: { findUnique: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.id === 'a' ? from : into)) },
      $transaction: jest.fn().mockImplementation((fn) => fn(tx)),
    } as unknown as PrismaService;
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const out = await new TradeService(prisma, audit, pricing).mergeTrades('a', 'b', 'ceo-1');
    expect(rowUpdate).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { trade: 'Security guard', typedAs: 'Security' } });
    expect(rowUpdate).toHaveBeenCalledWith({ where: { id: 'twin' }, data: { yearsExperience: 4, isPrimary: true, typedAs: 'Security' } });
    expect(rowDelete).toHaveBeenCalledWith({ where: { id: 'r2' } });
    expect(tradeUpdate).toHaveBeenCalledWith({ where: { id: 'b' }, data: { alsoCalled: ['guard', 'security', 'watchman'] } });
    expect(tradeUpdate).toHaveBeenCalledWith({ where: { id: 'a' }, data: { active: false } });
    expect(out.vacanciesMoved).toBe(3);
    await expect(new TradeService(prisma, audit, pricing).mergeTrades('a', 'a', 'x')).rejects.toThrow('different');
  });
});
