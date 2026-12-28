import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import LabouraApp from './index';
import type { AppNumbers, AppPerson } from './numbers';

const NOW = new Date('2026-12-26T12:00:00Z');
const person = (over: Partial<AppPerson>): AppPerson => ({
  key: 'p-1', kind: 'job_seeker', code: 'JS-01001', name: 'Asha Rao', phone: '98765 43210', area: 'BTM Layout', work: 'Cook', place: 'selfie',
  lastSeenAt: '2026-12-26T09:00:00Z', joinedAt: '2026-12-25T09:00:00Z', fromTeam: false, alertsOn: true, ...over,
});
const numbers: AppNumbers = {
  now: NOW.toISOString(), days: 7,
  totals: { phones: 40, accounts: 22, usedToday: 9, usedWeek: 31, alertsOn: 12, notInApp: { jobSeekers: 242, businesses: 29 } },
  byDay: ['20', '21', '22', '23', '24', '25', '26'].map((d, i) => ({ day: `2026-12-${d}`, opened: i, joined: i > 3 ? 1 : 0, jobSeekers: 0, businesses: 0, partners: 0, interested: 0 })),
  people: [
    person({}),
    person({ key: 'i-2', kind: null, code: null, name: null, phone: '91234 56789', area: null, work: null, place: 'number' }),
    person({ key: 'p-3', kind: 'business', code: 'BZ-00031', name: 'Sri Sai Tiffin Room', phone: '90000 11111', work: 'restaurant_hotel', place: 'check_ours', fromTeam: true }),
  ],
  funnel: { opened: 6, number: 1, code: 0, details: 0, permission: 0, selfie: 1, id: 0, id_ours: 0, agreement: 0, check_ours: 1, terms: 0, done: 0 },
  activity: { seekersInterested: 5, businessesInterested: 2, bothInterested: 1, interviewsBooked: 1, selected: 0, businessPayments: 1, businessPaidPaise: 58_882 },
};

describe('CEO · Laboura app: every number about the app on one page', () => {
  it('shows openings, who joined, where people stopped with their whole number, and what they do', async () => {
    signInAs('ceo');
    mockApi({ 'GET /signup-tracker/app-numbers': numbers });
    renderScreen(<LabouraApp />, { now: NOW, portal: 'ceo', path: '/ceo/app-signups' });
    const table = await screen.findByRole('table', { name: 'People in the app' });
    expect(await within(table).findByText('Asha Rao')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: '98765 43210' })).toHaveAttribute('href', 'tel:+919876543210');
    expect(within(table).getByText('No name yet')).toBeInTheDocument();
    expect(within(table).getByText(/Restaurant hotel/)).toBeInTheDocument();
    expect(screen.getByText('21')).toBeInTheDocument(); // 0+1+…+6 phones opened the app first time
    expect(screen.getByText('₹589')).toBeInTheDocument();
  });

  it('a tap on a place shows only the people there', async () => {
    signInAs('ceo');
    mockApi({ 'GET /signup-tracker/app-numbers': numbers });
    renderScreen(<LabouraApp />, { now: NOW, portal: 'ceo', path: '/ceo/app-signups' });
    await screen.findByText('Asha Rao');
    await userEvent.click(screen.getByRole('button', { name: /Selfie left/ }));
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.queryByText('Sri Sai Tiffin Room')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByText('Sri Sai Tiffin Room')).toBeInTheDocument();
  });

  it('lists the people the team has who are not in the app yet', async () => {
    signInAs('ceo');
    mockApi({
      'GET /signup-tracker/app-numbers': numbers,
      'GET /signup-tracker/not-in-app': { rows: [{ key: 'x', kind: 'job_seeker', code: 'JS-00007', name: 'Vijay N', phone: '99999 88888', area: 'JP Nagar', work: 'Driver', since: '2026-12-20T09:00:00Z' }] },
    });
    renderScreen(<LabouraApp />, { now: NOW, portal: 'ceo', path: '/ceo/app-signups' });
    await userEvent.click(await screen.findByRole('tab', { name: /Not in the app yet/ }));
    expect(await screen.findByText('Vijay N')).toBeInTheDocument();
    expect(screen.getByText('99999 88888')).toBeInTheDocument();
  });
});
