import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScreen } from '../../../test/utils';
import type { Trade } from './api';
import { PayTip, SalaryTip, payTipWarning, salaryTipExample } from './PayTip';

/** Owner, 20 Dec 2026: "when they select electrician, that tip should come there … experience, fresher, that price". */
const electrician: Trade = {
  id: 't1', name: 'Electrician', salaryMinPaise: 2100000, salaryMaxPaise: 3200000, minimumWageLevel: 'skilled', legalMinimumPaise: 2828547, zone: 1,
  fresherMinPaise: 1500000, fresherMaxPaise: 2000000, experiencedMinPaise: 2200000, experiencedMaxPaise: 3200000, experiencedFromYears: 2,
  payTip: 'An ITI certificate and own tools add ₹2,000–5,000.', alsoCalled: ['wireman'],
};
const housekeeping: Trade = {
  ...electrician, id: 't2', name: 'Housekeeping', minimumWageLevel: 'unskilled', legalMinimumPaise: 2337643,
  fresherMinPaise: 1200000, fresherMaxPaise: 1600000, experiencedMinPaise: 1600000, experiencedMaxPaise: 2200000, payTip: null,
};

describe('Pay tip beside the expected salary', () => {
  it('shows fresher and experienced pay and the tip, no legal minimum (owner, 21 Dec 2026); the row for his years stands out', () => {
    renderScreen(<PayTip trade={electrician} years={0} amountPaise={null} mode="job_seeker" />);
    const tip = screen.getByTestId('pay-tip');
    expect(tip).toHaveTextContent('Pay tip: Electrician in Bengaluru');
    expect(screen.getByTestId('paytip-fresher')).toHaveTextContent('Fresher (under 2 years)₹15,000–₹20,000 a month← this person');
    expect(screen.getByTestId('paytip-experienced')).toHaveTextContent('Experienced (2+ years)₹22,000–₹32,000 a month');
    expect(screen.getByTestId('paytip-fresher')).toHaveClass('is-his');
    expect(tip).not.toHaveTextContent('Legal minimum');
    expect(tip).toHaveTextContent('An ITI certificate and own tools add ₹2,000–5,000.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('the cleaner case: ₹30,000 for housekeeping is above even experienced pay, said plainly', () => {
    renderScreen(<PayTip trade={housekeeping} years={0} amountPaise={3000000} mode="job_seeker" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Asking ₹30,000 a month: even an experienced housekeeping in Bengaluru usually gets at most ₹22,000.');
  });

  it('a fresher asking experienced pay is told the difference; an experienced person asking it is not', () => {
    expect(payTipWarning(electrician, { years: 0, amountPaise: 2500000, period: 'monthly', mode: 'job_seeker' })).toMatch(/a fresher usually gets ₹15,000–₹20,000\. ₹22,000 and above is pay for 2\+ years/);
    expect(payTipWarning(electrician, { years: 3, amountPaise: 2500000, period: 'monthly', mode: 'job_seeker' })).toBeNull();
    // Daily pay is not compared.
    expect(payTipWarning(housekeeping, { years: 0, amountPaise: 3000000, period: 'daily', mode: 'job_seeker' })).toBeNull();
  });

  it('a vacancy below what a fresher gets warns that few people will come', () => {
    expect(payTipWarning(electrician, { years: 0, amountPaise: 1200000, period: 'monthly', mode: 'vacancy' })).toMatch(/below what Bengaluru pays even a fresher electrician/);
    expect(payTipWarning(electrician, { years: 0, amountPaise: 1800000, period: 'monthly', mode: 'vacancy' })).toBeNull();
  });

  it('a trade with no figures shows nothing (the old hint stays)', () => {
    renderScreen(<PayTip trade={{ ...electrician, fresherMinPaise: null, fresherMaxPaise: null }} />);
    expect(screen.queryByTestId('pay-tip')).not.toBeInTheDocument();
  });
});

/** Owner, 26 Dec 2026: the minimum / maximum tip under the two salary fields (text only). */
describe('Salary tip under the minimum and maximum fields', () => {
  it('says the owner\'s words, with Minimum and Maximum in bold and the example in a lighter line (driver example without a trade)', () => {
    renderScreen(<SalaryTip />);
    const tip = screen.getByTestId('salary-tip');
    expect(tip).toHaveTextContent('Minimum = the lowest pay you will say yes to. Maximum = the pay you hope for. Keep them apart.');
    expect(Array.from(tip.querySelectorAll('strong')).map((n) => n.textContent)).toEqual(['Minimum', 'Maximum']);
    expect(screen.getByTestId('salary-tip-example')).toHaveTextContent(
      'Example: a driver who says ₹18,000 and ₹18,000 only sees jobs paying ₹18,000 or more. If he says ₹15,000 to ₹20,000 he also sees the ₹15,000, ₹16,000 and ₹17,000 jobs, so he gets calls faster.',
    );
  });

  it('uses the trade\'s own figures when its pay tip data is known (his usual experienced pay, 3,000 lower to 2,000 higher)', () => {
    expect(salaryTipExample(electrician, 'monthly')).toEqual({ trade: 'Electrician', same: 2200000, lo: 1900000, hi: 2400000 });
    renderScreen(<SalaryTip trade={electrician} />);
    expect(screen.getByTestId('salary-tip-example')).toHaveTextContent(
      'Example for Electrician: someone who says ₹22,000 and ₹22,000 only sees jobs paying ₹22,000 or more. If he says ₹19,000 to ₹24,000 he also sees the ₹19,000, ₹20,000 and ₹21,000 jobs, so he gets calls faster.',
    );
  });

  it('falls back to the driver example for a trade with no figures, or for daily pay', () => {
    expect(salaryTipExample({ ...electrician, fresherMinPaise: null }, 'monthly').trade).toBeNull();
    expect(salaryTipExample(electrician, 'daily').trade).toBeNull();
    expect(salaryTipExample(undefined, 'monthly')).toEqual({ trade: null, same: 1800000, lo: 1500000, hi: 2000000 });
  });
});
