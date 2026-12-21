import { MoneyUnderGuaranteeService } from './money-under-guarantee.service';

/**
 * CEO Command Center check, 5 Dec 2026 ("Money still under guarantee"). A business ₹499 first hire
 * that took the guarantee is part of the guaranteed fee (Placement.placementFee, the refund basis,
 * includes the ₹499), so it could go back with the placement chain. A plain ₹499 first hire is at
 * risk only inside its 15 days with no one selected. The ₹0 request "covered by the ₹499" is no
 * money and is not counted.
 */
describe('Money under guarantee: the business ₹499 first hire', () => {
  const now = new Date('2026-12-05T06:00:00Z');
  const policy = { jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2, replacementWindowDays: 60, replacementSearchDays: 15 };

  function setup(opts: { upgraded: boolean }) {
    const firstHire = { code: 'PAY-1', amount: 49_900, confirmedAt: new Date('2026-12-02T10:00:00Z'), paidAt: null, createdAt: new Date('2026-12-02T10:00:00Z'), businessId: 'b1', confirmedBy: 'bank_feed', business: { code: 'BZ-00001' } };
    const placementPayments = [
      { code: 'PAY-2', amount: 0, confirmedAt: new Date('2026-12-03T10:00:00Z'), paidAt: null, createdAt: new Date('2026-12-03T10:00:00Z'), placementId: 'pl2', placement: { id: 'pl2', code: 'PL-00002', rootPlacementId: null } },
      ...(opts.upgraded
        ? [{ code: 'PAY-3', amount: 220_100, confirmedAt: new Date('2026-12-04T10:00:00Z'), paidAt: null, createdAt: new Date('2026-12-04T10:00:00Z'), placementId: 'pl2', placement: { id: 'pl2', code: 'PL-00002', rootPlacementId: null } }]
        : []),
    ];
    const prisma = {
      payment: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          if (where.type === 'activation') return Promise.resolve([]);
          if (where.type === 'first_hire_fee') return Promise.resolve([firstHire]);
          if (where.type === 'refund') return Promise.resolve([]);
          if (where.type?.in) return Promise.resolve(placementPayments);
          return Promise.resolve([]);
        }),
      },
      placement: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          if ((where.firstHirePlan as { in?: string[] } | undefined)?.in?.includes('guarantee')) return Promise.resolve(opts.upgraded ? [{ id: 'pl2', businessId: 'b1', rootPlacementId: null }] : []);
          return Promise.resolve([
            { id: 'pl2', code: 'PL-00002', status: 'confirmed', placementFee: 270_000, joinedDate: null, rootPlacementId: null, salaryUpgradeDifferencePaise: null, paidAt: new Date('2026-12-03T10:00:00Z'), dropoutReportedAt: null, guaranteeEndedReason: null, business: { suspendedAt: null, suspendedUntil: null }, replacementClaims: [], replacementCandidates: [] },
          ]);
        }),
        groupBy: jest.fn().mockResolvedValue([{ businessId: 'b1', _count: { _all: 1 } }]),
      },
      interview: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const pricing = { current: jest.fn().mockResolvedValue(policy) };
    return new MoneyUnderGuaranteeService(prisma as never, pricing as never);
  }

  it('a ₹499 first hire that took the guarantee could go back with its placement (selected, not joined)', async () => {
    const res = await setup({ upgraded: true }).report({ from: '2026-12-01', to: '2026-12-05' }, now);
    expect(res.range!.firstHire.couldGoBackPaise).toBe(49_900);
    expect(res.range!.placementFee.couldGoBackPaise).toBe(220_100);
    expect(res.range!.total.couldGoBackPaise).toBe(270_000);
    expect(res.range!.total.safelyEarnedPaise).toBe(0);
  });

  it('a plain ₹499 first hire with someone selected is safely earned', async () => {
    const res = await setup({ upgraded: false }).report({ from: '2026-12-01', to: '2026-12-05' }, now);
    expect(res.range!.firstHire.safelyEarnedPaise).toBe(49_900);
    expect(res.range!.firstHire.couldGoBackPaise).toBe(0);
  });

  it('the ₹0 request covered by the ₹499 is not counted as a payment', async () => {
    const res = await setup({ upgraded: false }).report({ from: '2026-12-01', to: '2026-12-05' }, now);
    const placementCount = Object.values(res.range!.placementFee.counts).reduce((a, b) => a + b, 0);
    expect(placementCount).toBe(0);
    expect(res.range!.total.receivedPaise).toBe(49_900);
  });
});

describe('Money under guarantee: job seeker ₹499s (CEO check 5 Dec 2026)', () => {
  const now = new Date('2026-12-05T06:00:00Z');
  const policy = { jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2, replacementWindowDays: 60, replacementSearchDays: 15 };
  const pay = (code: string, seekerId: string, day: string) => ({
    code, amount: 49_900, confirmedAt: new Date(`${day}T06:00:00Z`), paidAt: null, createdAt: new Date(`${day}T06:00:00Z`), jobSeekerId: seekerId,
    jobSeeker: { code: seekerId.toUpperCase(), status: 'active', paymentReceivedAt: new Date(`${day}T06:00:00Z`), guaranteeStartsAt: new Date(`${day}T06:00:00Z`) },
  });

  it('inside 30 days with no job: could go back; selected through Laboura (status not moved to placed): earned', async () => {
    const prisma = {
      payment: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.type === 'activation' ? [pay('PAY-13', 'js-00013', '2026-12-04'), pay('PAY-14', 'js-00014', '2026-12-03')] : []),
        ),
      },
      jobSeekerHit: { findMany: jest.fn().mockResolvedValue([]) },
      consent: { findMany: jest.fn().mockResolvedValue([]) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
      followUpTask: { findMany: jest.fn().mockResolvedValue([]) },
      placement: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.jobSeekerId ? [{ jobSeekerId: 'js-00014', createdAt: new Date('2026-12-04T10:00:00Z') }] : []),
        ),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      interview: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new MoneyUnderGuaranteeService(prisma as never, { current: jest.fn().mockResolvedValue(policy) } as never);
    const res = await service.report({ from: '2026-12-01', to: '2026-12-05', includeRows: true }, now);
    expect(res.rows!.find((r) => r.paymentCode === 'PAY-13')!.state).toBe('under_guarantee');
    expect(res.rows!.find((r) => r.paymentCode === 'PAY-14')!.state).toBe('safely_earned');
    expect(res.range!.activation).toMatchObject({ couldGoBackPaise: 49_900, safelyEarnedPaise: 49_900 });
  });
});
