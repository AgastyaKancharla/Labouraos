import type { Trade } from '../api/endpoints/registration';
import { choiceShownLabel, matchChoices } from '../components/form';
import { hasPayTip, payTipLines, payTipWarning, tradeChoicesOf } from './payTip';

/** Owner, 20 Dec 2026: the pay tip in Laboura Field (FA10 job seeker, FA17 vacancy, FA07 staff needed). */
const housekeeping: Trade = {
  id: 't', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2337643,
  fresherMinPaise: 1200000, fresherMaxPaise: 1600000, experiencedMinPaise: 1600000, experiencedMaxPaise: 2200000, experiencedFromYears: 2,
  alsoCalled: ['cleaner', 'sweeper'], payTip: 'Hotels pay more than offices.',
};

describe('pay tip (field)', () => {
  it('lists fresher and experienced pay, marks his row, then the legal minimum and the tip', () => {
    expect(hasPayTip(housekeeping)).toBe(true);
    if (!hasPayTip(housekeeping)) return;
    expect(payTipLines(housekeeping, 0, 'job_seeker')).toEqual([
      '▶ Fresher (under 2 years): ₹12,000–₹16,000 a month',
      'Experienced (2+ years): ₹16,000–₹22,000 a month',
      'Legal minimum (unskilled, Bengaluru): ₹23,377 a month',
      'Hotels pay more than offices.',
    ]);
  });

  it('the cleaner asking ₹30,000–40,000 gets a plain warning; a vacancy too low gets its own', () => {
    expect(payTipWarning(housekeeping, { years: 0, amountPaise: 3000000, period: 'monthly', mode: 'job_seeker' })).toMatch(/at most ₹22,000/);
    expect(payTipWarning(housekeeping, { years: 0, amountPaise: 1000000, period: 'monthly', mode: 'vacancy' })).toMatch(/Few people will come/);
    expect(payTipWarning(housekeeping, { years: 3, amountPaise: 2000000, period: 'monthly', mode: 'job_seeker' })).toBeNull();
  });

  it('typing "cleaner" finds Housekeeping and shows which name matched', () => {
    const choices = tradeChoicesOf([housekeeping, { ...housekeeping, id: 'c', name: 'Cook', alsoCalled: ['chef'] }]);
    expect(matchChoices(choices, 'cleaner').map((c) => c.value)).toEqual(['Housekeeping']);
    expect(choiceShownLabel(choices[0]!, 'clean')).toBe('Housekeeping (cleaner)');
    expect(choiceShownLabel(choices[0]!, 'house')).toBe('Housekeeping');
  });
});
