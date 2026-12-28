import { hiringText } from '../../../components/RecordCards';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekersList from '../JobSeekers/LegacyJobSeekers';
import BusinessesList from '../C-Businesses/LegacyBusinesses';
import VacanciesList from '../C-Vacancies';

/** Owner, 20 Dec 2026: Businesses, Job seekers and Vacancies open as cards with a details panel; Table is one click away. */
const NOW = new Date('2026-12-20T06:30:00Z');
const common = { 'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [], 'GET /app-signups/labels': {} };

beforeEach(() => localStorage.setItem('laboura_list_view', 'cards'));

const business = {
  id: 'b1', code: 'BZ-00012', name: 'Sri Sai Tea Stall', phone: '9845000001', type: 'tea_shop', area: 'JP Nagar 8th Phase', pincode: '560078', city: 'Bengaluru',
  status: 'pending_visit', stage: { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' }, checkWaitingFor: null, noDocuments: true,
  accountAgent: 'Ravi K', openVacancies: 1, openPositions: 2, vacancies: { count: 2, positions: 3, open: 1, waitingForOwner: 1, waitingForCheck: 0 },
  placements: 2, feesPaidPaise: 99800, lastVisitAt: '2026-12-12T06:00:00Z', flags: [], createdAt: '2026-12-01T06:00:00Z',
  vacancyTrades: [{ trade: 'Cook', positions: 2 }, { trade: 'Helper', positions: 1 }],
};

describe('Record cards (owner, 20 Dec 2026)', () => {
  it('Businesses: a card shows the location, the status in full words, what they are hiring; the panel opens with the full page link; Table still there', async () => {
    mockApi({
      ...common,
      'GET /ceo/businesses': { rows: [business, { ...business, id: 'b2', code: 'BZ-00013', name: 'No Place Mess', area: null, pincode: null, city: null, vacancyTrades: [] }], total: 2, page: 1, pageSize: 25, summary: {}, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] } },
    });
    signInAs('ceo');
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses', now: NOW });
    const cards = await screen.findAllByTestId('record-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('📍 JP Nagar 8th Phase · Bengaluru · 560078');
    expect(cards[0]).toHaveTextContent('Visited · waiting for owner to sign');
    expect(cards[0]).toHaveTextContent('Hiring: Cook × 2 · Helper');
    expect(cards[0]).toHaveTextContent('1 waiting for owner');
    expect(cards[0]).toHaveTextContent('₹998 paid');
    expect(cards[1]).toHaveTextContent('📍 Area not set');
    expect(cards[1]).toHaveTextContent('Hiring: nothing open');
    await userEvent.click(within(cards[0]!).getByRole('button', { name: /Sri Sai Tea Stall/ }));
    const panel = await screen.findByTestId('record-panel');
    expect(within(panel).getByRole('link', { name: 'Open full page →' })).toHaveAttribute('href', '/ceo/business-page/b1');
    // Table: today's table, unchanged.
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: '☰ Table' }));
    expect(await screen.findByRole('table', { name: /Businesses/ })).toBeInTheDocument();
    expect(localStorage.getItem('laboura_list_view')).toBe('table');
  });

  it('Businesses for a Manager: no money on the card', async () => {
    mockApi({
      ...common,
      'GET /manager/businesses': { rows: [{ ...business, feesPaidPaise: undefined }], total: 1, page: 1, pageSize: 25, summary: {}, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] } },
    });
    signInAs('manager');
    renderScreen(<BusinessesList />, { portal: 'manager', path: '/manager/businesses', now: NOW });
    const [card] = await screen.findAllByTestId('record-card');
    expect(card).not.toHaveTextContent('₹');
  });

  it('Job seekers: area line (amber when missing), trade, salary, ID check, guarantee and hits on the card', async () => {
    const seeker = {
      id: 'js1', code: 'JS-00231', name: 'Ramesh Kumar', phone: '+919845012412', trade: 'Cook', salaryMinPaise: 1400000, salaryMaxPaise: 1600000, salaryPeriod: 'monthly',
      status: 'active', hits: 1, maxHits: 3, kyc: 'verified', paidAt: '2026-12-01T06:00:00Z', guaranteeDaysLeft: 4, registeredAt: '2026-12-01T06:00:00Z', registeredBy: 'Sneha',
      locality: 'Bommanahalli', pincode: '560068',
    };
    mockApi({
      ...common,
      'GET /ceo/job-seekers': { rows: [seeker, { ...seeker, id: 'js2', code: 'JS-00232', name: 'Lakshmi', locality: null, pincode: null, kyc: 'none', guaranteeDaysLeft: null }], total: 2, page: 1, pageSize: 25, summary: {}, trades: [] },
    });
    signInAs('ceo');
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers', now: NOW });
    const cards = await screen.findAllByTestId('record-card');
    expect(cards[0]).toHaveTextContent('📍 Bommanahalli · 560068');
    expect(cards[0]).toHaveTextContent('Cook');
    expect(cards[0]).toHaveTextContent('ID: Verified');
    expect(cards[0]).toHaveTextContent('4 days left');
    expect(cards[0]).toHaveTextContent('Registered');
    expect(cards[1]).toHaveTextContent('📍 Area not set');
    await userEvent.click(within(cards[0]!).getByRole('button', { name: /Ramesh Kumar/ }));
    expect(within(await screen.findByTestId('record-panel')).getByRole('link', { name: 'Open full page →' })).toHaveAttribute('href', '/ceo/person/js1');
  });

  it('Vacancies (Manager register; the CEO has a new page): the card shows the funnel (in trade → shown → meetings → filled)', async () => {
    const row = {
      id: 'v1', code: 'VC-00087', trade: 'Cook', role: 'Cook', headcount: 2, filled: 1, business: { id: 'b1', name: 'Sri Sai Tea Stall', locality: 'JP Nagar' }, area: 'JP Nagar',
      salaryMinPaise: 1400000, salaryMaxPaise: 1600000, belowLegalMinimum: false, replacement: false, openDays: 17, matches: 14, shown: 4, interviews: 2, status: 'open',
    };
    mockApi({
      ...common,
      'GET /manager/vacancies': { rows: [row], total: 1, page: 1, pageSize: 25, summary: {}, whyOpen: { shortTrades: [], slowOwners: [], slowOwnerCount: 0 }, timeToFillByTrade: [], facets: { trades: [], areas: [] } },
    });
    signInAs('manager');
    renderScreen(<VacanciesList />, { portal: 'manager', path: '/manager/vacancies', now: NOW });
    const [card] = await screen.findAllByTestId('record-card');
    expect(card).toHaveTextContent('Cook × 2');
    expect(card).toHaveTextContent('In trade 14 → Shown 4 → Meetings 2 → Filled 1 of 2');
    expect(card).toHaveTextContent('Open · 17 days (over 15)');
  });
});

describe('Hiring line with salaries (21 Dec 2026)', () => {
  it('shows each trade with what it offers: range, single figure, per day, none; three trades then +N more', () => {
    expect(hiringText([
      { trade: 'Head chef', positions: 1, salaryMinPaise: 1800000, salaryMaxPaise: 2200000, salaryPeriod: 'monthly' },
      { trade: 'Kitchen helper', positions: 2, salaryMinPaise: 1200000, salaryMaxPaise: 1200000, salaryPeriod: 'monthly' },
    ])).toBe('Head chef ₹18,000–22,000 · Kitchen helper × 2 ₹12,000');
    expect(hiringText([{ trade: 'Dishwasher', positions: 1, salaryMinPaise: 50000, salaryPeriod: 'daily' }])).toBe('Dishwasher ₹500/day');
    expect(hiringText([{ trade: 'Cook', positions: 2 }, { trade: 'Helper', positions: 1 }])).toBe('Cook × 2 · Helper');
    const five = ['A', 'B', 'C', 'D', 'E'].map((trade) => ({ trade, positions: 1 }));
    expect(hiringText(five)).toBe('A · B · C · +2 more');
    expect(hiringText(five, { all: true })).toBe('A · B · C · D · E');
    expect(hiringText([])).toBeNull();
    expect(hiringText(undefined)).toBeNull();
  });
});
