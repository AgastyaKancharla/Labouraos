import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import MoneyToday from '../FN-Home';
import MoneyIn from '../FN-MoneyIn';

/**
 * BUG-FIN-09 (real QA pass, 14 Dec 2026): "Money in" counted a bank credit as
 * "Received" the moment it was added, even before it was matched to anything,
 * while "Money today" counted only matched/confirmed revenue as "Received in
 * <month>" — two different numbers under the same word. The fix keeps both
 * numbers exactly as they were (which one is "right" is an accounting-policy
 * question, not this ticket's to settle) and only makes the labels say
 * plainly that they are different things.
 */
const NOW = new Date('2026-11-09T13:30:00Z');
const common = { 'GET /finance/counts': { bankCreditsUnmatched: 1, invoicesUnpaid: 0, payoutsDue: 0, expensesToApprove: 0 }, 'GET /refunds/due': [] };

describe('"Received" reads differently on Money in and Money today (BUG-FIN-09)', () => {
  it('Money in labels its tile as the bank credit, not yet necessarily matched', async () => {
    mockApi({
      ...common,
      'GET /finance/money-in': { rows: [], summary: { receivedPaise: 889300, receivedCount: 5, matchedAutoCount: 3, needYouCount: 1, tdsThisMonthPaise: 0 } },
      'GET /payments/review-flags': [],
    });
    signInAs('finance');
    renderScreen(<MoneyIn />, { portal: 'finance', path: '/finance/money-in', now: NOW });
    expect(await screen.findByText('₹8,893')).toBeInTheDocument();
    expect(screen.getByText('Received into the bank (incl. not yet matched)')).toBeInTheDocument();
    // The old, ambiguous wording is gone.
    expect(screen.queryByText('Received', { selector: '.lb-stat__label' })).not.toBeInTheDocument();
  });

  it('Money today labels its tile as matched/confirmed revenue', async () => {
    const home = {
      stats: { receivedThisMonthPaise: 789500, paidOutThisMonthPaise: 0, booksBalancePaise: 0, refundsToPayPaise: 0, refundsToPayCount: 0, gstLastMonthPaise: 0, gstMonth: '2026-10-31T18:30:00.000Z', gstDue: { gstr1: '2026-12-11', gstr3b: '2026-12-20' } },
      todo: { refundsWithinLimit: { count: 0, paise: 0 }, refundsWithCeo: { count: 0, paise: 0 }, paymentsToSort: { count: 0, paise: 0 }, payoutsReady: { count: 0, paise: 0 }, payoutsFailed: { count: 0, paise: 0 }, feesOverdue: { count: 0, paise: 0 }, billsToPay: { count: 0, paise: 0 }, tdsWarnings: 0 },
      today: [],
      limits: { businessRefundLimitPaise: 1500000, expenseLimitPaise: 1000000, referralTdsYearlyLimitPaise: 2000000 },
    };
    mockApi({ ...common, 'GET /finance/home': home });
    signInAs('finance');
    renderScreen(<MoneyToday />, { portal: 'finance', path: '/finance', now: NOW });
    expect(await screen.findByText('₹7,895')).toBeInTheDocument();
    expect(screen.getByText('Received in November (matched)')).toBeInTheDocument();
  });
});
