import { describe, expect, it } from 'vitest';
import { amountIn, SALARY_BANDS, salaryBandsOf, suggest, toggled, type FilterGroup } from './suggest';

const group = (over: Partial<FilterGroup>): FilterGroup => ({ key: 'trade', label: 'Trade', options: [{ value: 'cook', label: 'Cook' }, { value: 'asst', label: 'Assistant cook' }], value: [], onChange: () => undefined, ...over });
const salary = group({ key: 'salary', label: 'Salary', options: SALARY_BANDS });
const names = (text: string) => suggest([group({}), salary], text).map((s) => s.option.label);

describe('filter suggestions', () => {
  it('reads an amount, and never a phone number', () => {
    expect(['20000', '₹20,000', '20k', '9876543210', 'cook'].map(amountIn)).toEqual([20000, 20000, 20000, null, null]);
  });

  it('best match first; a filter name lists its choices; one letter lists nothing', () => {
    expect(names('cook')).toEqual(['Cook', 'Assistant cook']);
    expect(names('salary')).toHaveLength(4);
    expect(names('c')).toEqual([]);
  });

  it('an amount finds one band, the edges as the server counts them', () => {
    expect([names('15000'), names('15001'), names('25000'), names('50k')]).toEqual([['Up to 15,000'], ['15,000 – 25,000'], ['15,000 – 25,000'], ['Above 40,000']]);
  });

  it('a pay range is in every band it touches; daily and missing pay are their own', () => {
    expect(salaryBandsOf(1_200_000, 1_800_000, 'monthly')).toEqual(['upto_15000', '15000_25000']);
    expect([salaryBandsOf(80_000, 90_000, 'daily'), salaryBandsOf(null, null, null)]).toEqual([['daily'], ['none']]);
  });

  it('several, one, or always one', () => {
    expect(toggled(group({ value: ['cook'] }), 'asst')).toEqual(['cook', 'asst']);
    expect(toggled(group({ value: ['cook'], single: true }), 'cook')).toEqual([]);
    expect(toggled(group({ value: ['cook'], single: true, required: true }), 'cook')).toEqual(['cook']);
  });
});
