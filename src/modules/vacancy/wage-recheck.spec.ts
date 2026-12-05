import { recheckVacancyWageFlags } from './wage-recheck';

const policy = {
  legalMinimumWageUnskilledPaise: 2337643,
  legalMinimumWageSemiSkilledPaise: 2571407,
  legalMinimumWageSkilledPaise: 2828547,
  legalMinimumWageHighlySkilledPaise: 3111402,
  legalMinimumWageZone2UnskilledPaise: 2125130,
  legalMinimumWageZone2SemiSkilledPaise: 2337643,
  legalMinimumWageZone2SkilledPaise: 2571407,
  legalMinimumWageZone2HighlySkilledPaise: 2828547,
  legalMinimumWageZone3UnskilledPaise: 1931936,
  legalMinimumWageZone3SemiSkilledPaise: 2125130,
  legalMinimumWageZone3SkilledPaise: 2337643,
  legalMinimumWageZone3HighlySkilledPaise: 2571407,
  salaryDaysPerMonth: 26,
};

describe('recheckVacancyWageFlags (B7, 5 Dec)', () => {
  it('gives every still-open vacancy the one check\'s answer and writes only the rows that differ', async () => {
    const vacancies = [
      // Kitchen helper ₹12,000 at two businesses: one was saved without the flag.
      { id: 'reddy', tradeSkill: 'Kitchen helper', salaryMinPaise: 1200000, salaryPeriod: 'monthly', belowLegalMinimum: true, legalMinimumPaise: 2337643, business: { minimumWageZone: 1 } },
      { id: 'annapoorna', tradeSkill: 'Kitchen helper', salaryMinPaise: 1200000, salaryPeriod: 'monthly', belowLegalMinimum: false, legalMinimumPaise: null, business: { minimumWageZone: 1 } },
      // Electrician ₹30,000 flagged by an older rule: not below the skilled figure.
      { id: 'electrician', tradeSkill: 'Electrician', salaryMinPaise: 3000000, salaryPeriod: 'monthly', belowLegalMinimum: true, legalMinimumPaise: 2828547, business: { minimumWageZone: 1 } },
    ];
    const update = jest.fn().mockResolvedValue({});
    const findMany = jest.fn().mockResolvedValue(vacancies);
    const client = {
      vacancy: { findMany, update },
      trade: { findMany: jest.fn().mockResolvedValue([{ nameKey: 'kitchen helper', minimumWageLevel: 'unskilled' }, { nameKey: 'electrician', minimumWageLevel: 'skilled' }]) },
    };
    const changed = await recheckVacancyWageFlags(client as never, policy, { businessId: 'b1' });
    expect(changed).toBe(2);
    expect(update.mock.calls.map((c) => c[0])).toEqual([
      { where: { id: 'annapoorna' }, data: { belowLegalMinimum: true, legalMinimumPaise: 2337643 } },
      { where: { id: 'electrician' }, data: { belowLegalMinimum: false, legalMinimumPaise: 2828547 } },
    ]);
    // Only vacancies not filled, closed or cancelled, with a salary; never the owner's tick or the status.
    expect(findMany.mock.calls[0][0].where).toEqual({ AND: [{ status: { notIn: ['filled', 'closed', 'cancelled'] }, salaryMinPaise: { gt: 0 } }, { businessId: 'b1' }] });
    for (const [arg] of update.mock.calls) expect(Object.keys(arg.data).sort()).toEqual(['belowLegalMinimum', 'legalMinimumPaise']);
  });
});
