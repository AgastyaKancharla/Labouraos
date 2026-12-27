import type { Trade } from '@/api/types';
import { topPays } from './designForms';

const trade = (extra: Partial<Trade>): Trade => ({ id: 't', name: 'Store keeper', salaryMinPaise: 1_500_000, salaryMaxPaise: 2_800_000, legalMinimumPaise: 0, ...extra }) as Trade;
const levels = { fresherMaxPaise: 2_000_000, experiencedMaxPaise: 2_500_000, experiencedFromYears: 2 };

describe('the top pay shown for a chosen work (owner, 28 Dec 2026)', () => {
  const top = (t: Trade, years: number | null) => topPays([t], [{ trade: 'Store keeper', years }])[0]?.maxPaise;

  it('someone new sees the figure for new people, never the experienced one', () => {
    expect(top(trade(levels), 0)).toBe(2_000_000);
    expect(top(trade(levels), null)).toBe(2_000_000);
    expect(top(trade(levels), 1)).toBe(2_000_000);
    expect(top(trade(levels), 2)).toBe(2_500_000);
  });
  it('never above what our own businesses offer', () => {
    expect(top(trade({ ...levels, paidMaxPaise: 1_600_000 }), 0)).toBe(1_600_000);
    expect(top(trade({ ...levels, paidMaxPaise: 9_000_000 }), 0)).toBe(2_000_000);
  });
  it('an older server without the two figures: the one it sends', () => expect(top(trade({}), 0)).toBe(2_800_000));
});
