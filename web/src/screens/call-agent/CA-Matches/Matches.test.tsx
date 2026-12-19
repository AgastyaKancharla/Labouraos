import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Matches from './index';

const vacancy = {
  id: 'v1', code: 'VC-00007', trade: 'Salesman', roleTitle: null, business: { id: 'b1', code: 'BZ-00008', name: 'Art of brass' },
  area: 'JP Nagar', pincode: '560078', salaryMinPaise: 1000000, salaryMaxPaise: 1200000, salaryPeriod: 'monthly', shift: 'day', openings: 1,
  readiness: { key: 'ready', label: 'Ready', next: 'Show candidates' }, createdAt: '2026-12-19T08:00:00Z',
};
const seeker = (id: string, code: string, name: string, key: string, label: string, next: string) => ({
  id, code, firstName: name, age: 28, trade: 'Salesman', yearsExperience: 2, area: 'JP Nagar', pincode: '560078',
  minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly', readiness: { key, label, next }, createdAt: '2026-12-19T08:00:00Z',
});

describe('Matches tab (owner, 19 Dec 2026)', () => {
  it('lists vacancies with how many fit; opening one shows who fits, why, what is missing, and books only ready + ready', async () => {
    mockApi({
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 1, rows: [{ ...vacancy, fitCount: 2, readyCount: 1, bookableCount: 1 }] },
      'GET /matches/vacancies/v1/job-seekers': {
        vacancy,
        total: 2,
        people: [
          { ...seeker('s1', 'JS-00010', 'Ravi', 'ready', 'Ready', 'Book interview'), fit: { why: ['Same trade', 'Salary fits', '2 km'], missing: [], salaryNearMiss: false, distanceKm: 2 }, bookable: true },
          { ...seeker('s2', 'JS-00011', 'Mahesh', 'pay_and_id_left', 'Pay ₹499 + ID check left', 'Send payment link'), fit: { why: ['Same trade', 'Salary fits'], missing: ['location'], salaryNearMiss: false, distanceKm: null }, bookable: false },
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    expect(await screen.findByText('1 ready to book')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Art of brass/ }));
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Book interview' })).toHaveAttribute('href', '/call-agent/interviews/book?person=JS-00010&vacancy=v1');
    expect(screen.getByRole('link', { name: 'Send payment link' })).toHaveAttribute('href', '/call-agent/people/JS-00011');
    expect(screen.getByText(/Missing: location/)).toBeInTheDocument();
    expect(screen.getByText('Pay ₹499 + ID check left')).toBeInTheDocument();
  });

  it('switches to the job seeker view', async () => {
    mockApi({
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
      'GET /matches/job-seekers': { page: 1, pageSize: 50, total: 1, rows: [{ ...seeker('s1', 'JS-00010', 'Ravi', 'ready', 'Ready', 'Book interview'), fitCount: 3, readyCount: 1, bookableCount: 1 }] },
    });
    signInAs('ceo');
    renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
    fireEvent.click(await screen.findByRole('tab', { name: 'By job seeker' }));
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
  });
});
