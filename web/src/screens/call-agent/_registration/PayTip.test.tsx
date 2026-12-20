import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScreen } from '../../../test/utils';
import type { Trade } from './api';
import { PayTip, payTipWarning } from './PayTip';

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
  it('shows fresher and experienced pay, the legal minimum and the tip; the row for his years stands out', () => {
    renderScreen(<PayTip trade={electrician} years={0} amountPaise={null} mode="job_seeker" />);
    const tip = screen.getByTestId('pay-tip');
    expect(tip).toHaveTextContent('Pay tip: Electrician in Bengaluru');
    expect(screen.getByTestId('paytip-fresher')).toHaveTextContent('Fresher (under 2 years)₹15,000–₹20,000 a month← this person');
    expect(screen.getByTestId('paytip-experienced')).toHaveTextContent('Experienced (2+ years)₹22,000–₹32,000 a month');
    expect(screen.getByTestId('paytip-fresher')).toHaveClass('is-his');
    expect(tip).toHaveTextContent('Legal minimum (skilled, Bengaluru): ₹28,286 a month');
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
