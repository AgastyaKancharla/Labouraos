import { CeoMoneyService } from './ceo-money.service';

/**
 * C-Payments "Unmatched bank credits" tile (screen test 4 Dec 2026): it counts every unmatched
 * credit, not only the latest 50 listed under it.
 */
describe('C-Payments money in: the unmatched credits tile', () => {
  it('counts all unmatched credits while the list shows the latest 50', async () => {
    const credits = Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, bankUtr: `U${i}`, amountPaise: 49_900, receivedAt: new Date('2026-12-01T05:00:00Z'), payerName: null }));
    const prisma = {
      payment: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.status === 'unmatched' ? credits : [])), count: jest.fn().mockResolvedValue(73), aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaise: 1_234_500 } }) },
      reviewFlag: { count: jest.fn().mockResolvedValue(0) },
      placement: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CeoMoneyService(prisma as never, {} as never);
    const range = { from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-31T18:29:59Z') };
    const res = await service.moneyIn(range as never, { page: 1, pageSize: 25, skip: 0 } as never);
    expect(res.summary.unmatchedCredits).toBe(73);
    expect(res.summary.unmatchedPaise).toBe(1_234_500);
    expect(res.unmatched).toHaveLength(50);
    expect(prisma.bankCredit.count).toHaveBeenCalledWith({ where: { status: 'unmatched' } });
  });
});
