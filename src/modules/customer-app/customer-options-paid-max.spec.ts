import { CustomerOptionsService } from './customer-options.service';
import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';

/** "Shops pay up to" per trade in form-options (owner, 28 Dec 2026). */
describe('form-options: paidMaxPaise per trade', () => {
  const now = new Date('2026-12-28T06:00:00.000Z');
  const trade = (name: string) => ({ name, category: 'Food', alsoCalled: [], salaryMinPaise: null, salaryMaxPaise: null, minimumWageLevel: 'unskilled' });
  const row = (tradeSkill: string, salaryMaxPaise: number | null, extra: Record<string, unknown> = {}) => ({
    tradeSkill, salaryMinPaise: 1_200_000, salaryMaxPaise, salaryPeriod: 'monthly', ...extra,
  });

  function setup(vacancies: unknown[]) {
    const names = ['Cook', 'Kitchen helper', 'Cleaner'];
    const prisma = {
      area: { findMany: jest.fn().mockResolvedValue([]) },
      trade: { findMany: jest.fn().mockResolvedValue(names.map(trade)) },
      vacancy: { findMany: jest.fn().mockResolvedValue(vacancies) },
    };
    const service = new CustomerOptionsService(
      prisma as never, { current: jest.fn().mockResolvedValue(SEEDED_PRICING_POLICY) } as never,
      {} as never, {} as never, {} as never, {} as never, { now: () => now } as never,
    );
    const paid = async () => Object.fromEntries((await service.formOptions()).trades.map((t) => [t.name, t.paidMaxPaise]));
    return { prisma, paid };
  }

  it('is the highest monthly maximum of at least two vacancies of the trade, else null', async () => {
    const { paid } = setup([row('Cook', 1_800_000), row('cook', 2_000_000), row('Kitchen helper', 1_400_000)]);
    expect(await paid()).toEqual({ Cook: 2_000_000, 'Kitchen helper': null, Cleaner: null });
  });

  it('reads a daily wage per month, and the lowest figure when no highest was saved', async () => {
    const { paid } = setup([
      row('Cook', 70_000, { salaryMinPaise: 60_000, salaryPeriod: 'daily' }), row('Cook', 1_500_000),
      row('Cleaner', null), row('Cleaner', null, { salaryMinPaise: 1_300_000 }),
    ]);
    expect(await paid()).toMatchObject({ Cook: 70_000 * SEEDED_PRICING_POLICY.salaryDaysPerMonth, Cleaner: 1_300_000 });
  });

  it('reads the last 180 days, without drafts, cancelled ones or store review shops', async () => {
    const { prisma, paid } = setup([]);
    await paid();
    expect(prisma.vacancy.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        createdAt: { gte: new Date('2026-07-01T06:00:00.000Z') },
        status: { notIn: ['draft', 'cancelled'] },
        business: { storeReview: false },
      }),
    }));
  });
});
