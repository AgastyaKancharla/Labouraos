import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Matches from './LegacyMatches';

/** Today's matches uses the shared vacancy work card (owner, 26 Dec 2026). */
const job = {
  id: 'v1', code: 'VC-00007', trade: 'Cook', roleTitle: null, business: { id: 'b1', code: 'BZ-00001', name: 'Sri Sai Hotel' }, area: 'Jayanagar', pincode: '560041',
  salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'morning', openings: 4, wanted: 4, filled: 0, left: 4, ownerConfirmed: true, fieldChecked: true,
  readiness: { key: 'ready', label: 'Ready', next: 'Book' }, createdAt: '2026-12-19T08:00:00Z', status: 'open',
  businessPayment: { paid: false, paidCount: 0, vacancyCount: 1, paidVacancies: 0, notPaidVacancies: 1, vacancies: [{ id: 'v1', code: 'VC-00007', trade: 'Cook', needs: 4, paid: false, words: 'Not paid yet' }] },
  people: [{
    id: 's1', code: 'JS-00010', firstName: 'Ravi', age: 28, trade: 'Cook', yearsExperience: 3, area: 'JP Nagar', pincode: '560078', minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly',
    readiness: { key: 'ready', label: 'Ready', next: 'Book' }, fit: { why: ['Same work'], missing: [], salaryNearMiss: false, distanceKm: 6.2, tier: 'same', ask: [] },
    distance: { kind: 'exact', km: 6.2, text: '6.2 km straight line' }, paid: true, idVerified: true, bookable: true, group: 'ready',
    tries: { count: 1, days: 1, lastAt: '2026-12-20T06:10:00Z', hardToReach: false }, languages: ['Kannada'], liveInterviews: 2,
  }],
  total: 1, bookableCount: 1, notPaidCount: 0, moreCount: 0,
};
const routes = {
  'GET /matches/today': { updatedAt: '2026-12-26T05:00:00Z', perJob: 3, summary: { jobs: 1, people: 1, paid: 1, notPaid: 0, bookable: 1, jobsWithNobody: 0 }, page: 1, pageSize: 50, total: 1, rows: [job], noneFit: [] },
  'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
};

describe("Today's matches shows the vacancy work card", () => {
  it('a call agent: header, big distance, tries, other meetings, Call, WhatsApp and Result for the person; Call owner and WhatsApp owner for the shop', async () => {
    mockApi(routes);
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    const row = await screen.findByTestId('today-person');
    expect(within(row).getByTestId('distance')).toHaveTextContent('6.2 km straight line');
    expect(within(row).getByTestId('tries')).toHaveTextContent('Tried 1 time, last 20 Dec 11:40 AM');
    expect(within(row).getByTestId('other-interview')).toHaveTextContent('Has 2 other meetings fixed');
    expect(within(row).getByRole('button', { name: '☎ Call' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '💬 WhatsApp' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Result for Ravi' })).toBeInTheDocument();
    expect(screen.getByTestId('openings')).toHaveTextContent('4 wanted, 0 filled, 4 left');
    expect(screen.getByTestId('payment-words')).toHaveTextContent('Payment: Not paid yet');
    expect(screen.getByRole('button', { name: '☎ Call owner' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '💬 WhatsApp owner' })).toBeInTheDocument();
  });

  it('the CEO can record a result and close the vacancy but has no Call or WhatsApp', async () => {
    mockApi(routes);
    signInAs('ceo');
    renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
    const row = await screen.findByTestId('today-person');
    expect(within(row).getByRole('button', { name: 'Result for Ravi' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: '💬 WhatsApp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '☎ Call owner' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close vacancy' })).toBeInTheDocument();
  });
});
