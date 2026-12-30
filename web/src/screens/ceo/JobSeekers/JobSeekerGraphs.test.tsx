import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { formatINRCompact } from '../../../lib/format/money';
import JobSeekersList from './LegacyJobSeekers';
import type { JobSeekerGraphsAnswer } from './JobSeekerGraphs';

/** 14 IST days ending 23 Dec 2026. */
const DAYS = Array.from({ length: 14 }, (_, i) => `2026-12-${String(10 + i).padStart(2, '0')}`);

const seekerRow = {
  id: 'js1', code: 'JS-00011', name: 'Ravi Kumar', phone: '******3210', trade: 'Welder', salaryMinPaise: 1500000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly',
  status: 'lead', hits: 0, maxHits: 3, kyc: 'none', paidAt: null, guaranteeDaysLeft: null, registeredAt: '2026-11-15T05:00:00.000Z', registeredBy: 'Asha',
};
const listAnswer = {
  rows: [seekerRow], total: 1, page: 1, pageSize: 25, trades: ['Welder', 'Cook'],
  summary: { activeInPool: 0, registeredNotPaid: 1, waitingOnKyc: 0, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 0, deactivatedThisMonth: 0 },
};

function answer(over: Partial<JobSeekerGraphsAnswer> = {}, money = true): JobSeekerGraphsAnswer {
  const daily = DAYS.map((day, i) => ({
    day,
    registered: i === 13 ? 12 : 3,
    paidPeople: i === 13 ? 2 : 0,
    paymentsCount: i === 13 ? 4 : 0,
    ...(money ? { receivedPaise: i === 13 ? 39600 : 0 } : {}),
  }));
  return {
    generatedAt: '2026-12-23T14:12:00.000Z',
    days: 14,
    range: { fromDay: DAYS[0], toDay: DAYS[13] },
    showsMoney: money,
    totals: { people: 60, notPaid: 30, paid: 20, placed: 6, ended: 4, noTrade: 3 },
    inRange: { registered: 42, paidPeople: 9, joined: 2, paymentsCount: 9, ...(money ? { receivedPaise: 289100 } : {}) },
    daily,
    byTrade: [
      { trade: 'Welder', listed: true, people: 20, notPaid: 10, paid: 6, placed: 3, ended: 1 },
      { trade: 'Cook', listed: true, people: 12, notPaid: 6, paid: 4, placed: 1, ended: 1 },
      { trade: 'Helper (old name)', listed: false, people: 5, notPaid: 3, paid: 1, placed: 1, ended: 0 },
    ],
    otherTrades: { trades: 4, people: 15, notPaid: 8, paid: 5, placed: 1, ended: 1 },
    noTradeBar: { people: 3, notPaid: 3, paid: 0, placed: 0, ended: 0 },
    paymentKinds: [
      { kind: 'first_part', paymentsCount: 7, ...(money ? { receivedPaise: 69300 } : {}) },
      { kind: 'full', paymentsCount: 1, ...(money ? { receivedPaise: 49900 } : {}) },
      { kind: 'balance', paymentsCount: 1, ...(money ? { receivedPaise: 40000 } : {}) },
      { kind: 'again', paymentsCount: 0, ...(money ? { receivedPaise: 0 } : {}) },
    ],
    ...over,
  };
}

const EMPTY = answer(
  {
    totals: { people: 0, notPaid: 0, paid: 0, placed: 0, ended: 0, noTrade: 0 },
    inRange: { registered: 0, paidPeople: 0, joined: 0, paymentsCount: 0, receivedPaise: 0 },
    daily: DAYS.map((day) => ({ day, registered: 0, paidPeople: 0, paymentsCount: 0, receivedPaise: 0 })),
    byTrade: [],
    otherTrades: null,
    noTradeBar: null,
    paymentKinds: [
      { kind: 'first_part', paymentsCount: 0, receivedPaise: 0 },
      { kind: 'full', paymentsCount: 0, receivedPaise: 0 },
      { kind: 'balance', paymentsCount: 0, receivedPaise: 0 },
      { kind: 'again', paymentsCount: 0, receivedPaise: 0 },
    ],
  },
  true,
);

const strip = () => screen.getByRole('region', { name: 'Graphs' });

beforeEach(() => {
  localStorage.clear();
});

describe('Job Seekers graph strip', () => {
  it('shows the summary and the three charts for the CEO, with rupees "before refunds"', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': answer(), 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await screen.findByText('Ravi Kumar');
    await waitFor(() => expect(strip().textContent).toContain('42 registered'));
    const text = strip().textContent ?? '';
    expect(text).toContain(`Last 14 days: 42 registered · 9 paid · 2 joined a job · ${formatINRCompact(289100)} received (before refunds)`);
    // JS-1
    expect(within(strip()).getByRole('heading', { name: 'New job seekers per day' })).toBeInTheDocument();
    expect(within(strip()).getByRole('img', { name: /New job seekers per day, last 14 days\..*23 Dec \(today so far\): 12 registered, 2 paid that day/ })).toBeInTheDocument();
    // JS-2
    expect(within(strip()).getByRole('button', { name: /Welder: 20 in all/ })).toBeInTheDocument();
    expect(text).toContain('A person with two trades is counted in each trade. Total people: 60.');
    // JS-3 kinds, with rupees for the CEO
    expect(text).toContain('First payment · 7');
    expect(text).toContain('Full fee · 1');
    expect(text).toContain('Balance · 1');
    expect(text).toContain('Paid again · 0');
    expect(text).toContain(`First payment · 7 · ${formatINRCompact(69300)}`);
    // the Number | ₹ switch
    expect(within(strip()).getByRole('button', { name: 'Number' })).toBeInTheDocument();
    await userEvent.click(within(strip()).getByRole('button', { name: '₹' }));
    expect(within(strip()).getByRole('img', { name: /Payments from job seekers per day.*received \(before refunds\)/ })).toBeInTheDocument();
  });

  it('lists every trade by name in one scrolling box, with no "Other trades" row, and shows details on hover', async () => {
    signInAs('ceo');
    // 40 trades, 12 of them typed by hand ("Other"), two of them the same name typed with different capitals.
    const many = Array.from({ length: 40 }, (_, i) => ({
      trade: i < 12 ? `Typed trade ${i + 1}` : `Listed trade ${i + 1}`,
      listed: i >= 12,
      people: 40 - i,
      notPaid: 40 - i,
      paid: 0,
      placed: 0,
      ended: 0,
    }));
    mockApi({
      'GET /ceo/job-seekers': listAnswer,
      'GET /ceo/graphs/job-seekers': answer({ allTrades: many, byTrade: many.slice(0, 8), otherTrades: { trades: 32, people: 400, notPaid: 400, paid: 0, placed: 0, ended: 0 } }),
      'POST /app-signups/labels': {},
    });
    const user = userEvent.setup();
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await waitFor(() => expect(strip().textContent).toContain('42 registered'));
    const panel = within(strip()).getByRole('region', { name: 'Job seekers by trade' });
    const rows = Array.from(panel.querySelectorAll('.sbars-row .sbars-name')).map((n) => n.textContent);
    expect(rows.slice(0, 3)).toEqual(['Typed trade 1', 'Typed trade 2', 'Typed trade 3']);
    expect(rows).toContain('Typed trade 12'); // a trade someone typed shows the name that was typed
    expect(rows).toContain('Listed trade 40');
    expect(rows.filter((r) => r && /^(Typed|Listed) trade/.test(r))).toHaveLength(40);
    expect(rows).toContain('No trade set');
    expect(rows).not.toContain('Other trades');
    expect(panel.textContent).not.toContain('Other trades');
    // everything sits in one box of fixed height that scrolls inside the panel
    const box = panel.querySelector('.sbars-scroll') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.querySelectorAll('.sbars-row')).toHaveLength(41);
    expect(within(panel).getByText('41 trades, biggest first. Scroll to see the rest.')).toBeInTheDocument();
    // hovering a typed trade far down shows its exact name, the number and what it counts
    await user.hover(Array.from(panel.querySelectorAll('.sbars-row')).find((r) => r.textContent?.includes('Typed trade 12')) as HTMLElement);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Typed trade 12');
    expect(tip).toHaveTextContent('People');
    expect(tip).toHaveTextContent('29');
    expect(tip).toHaveTextContent('Job seekers who have this trade. A person with two trades is counted in each.');
    expect(tip).toHaveTextContent('Registered, not paid');
    expect(tip).toHaveTextContent('Registered, and the first payment has not been received.');
    // the day charts give details too
    await user.unhover(panel);
    const daily = within(strip()).getByRole('img', { name: /New job seekers per day, last 14 days/ });
    await user.hover(daily.querySelectorAll('g.cbar')[13]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('23 Dec (today so far)');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Job seekers whose record was saved that day.');
    expect(screen.getByRole('tooltip')).toHaveTextContent('People whose first payment was received that day.');
  });

  it('an older server that sends only the top trades still shows them, with its "Other trades" row', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': answer(), 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await waitFor(() => expect(strip().textContent).toContain('42 registered'));
    expect(within(strip()).getByRole('region', { name: 'Job seekers by trade' }).textContent).toContain('Other trades');
  });

  it('asks for 30 days after the toggle', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/job-seekers': listAnswer,
      'GET /ceo/graphs/job-seekers': ({ url }: { url: URL }) => answer({ days: url.searchParams.get('days') === '30' ? 30 : 14 }),
      'POST /app-signups/labels': {},
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await waitFor(() => expect(api.calls('GET /ceo/graphs/job-seekers')).toHaveLength(1));
    expect(api.calls('GET /ceo/graphs/job-seekers')[0].query.get('days')).toBe('14');
    expect(api.calls('GET /ceo/graphs/job-seekers')[0].query.get('section')).toBeNull();
    await userEvent.click(within(strip()).getByRole('button', { name: '30 days' }));
    await waitFor(() => expect(api.calls('GET /ceo/graphs/job-seekers').some((c) => c.query.get('days') === '30')).toBe(true));
  });

  it('a Manager asks the Manager route for his section and never sees a rupee in the strip', async () => {
    signInAs('manager');
    // Even a (wrong) answer that carried rupees must not be printed for a Manager.
    const api = mockApi({
      'GET /manager/job-seekers': listAnswer,
      'GET /manager/graphs/job-seekers': answer(),
      'POST /app-signups/labels': {},
    });
    renderScreen(<JobSeekersList />, { portal: 'manager', path: '/manager/job-seekers' });
    await waitFor(() => expect(strip().textContent).toContain('42 registered'));
    const calls = api.calls('GET /manager/graphs/job-seekers');
    expect(calls[0].query.get('section')).toBe('team');
    expect(calls[0].query.get('days')).toBe('14');
    expect(api.calls('GET /ceo/graphs/job-seekers')).toHaveLength(0);
    const text = strip().textContent ?? '';
    expect(text).not.toContain('₹');
    expect(text).not.toContain('before refunds');
    expect(text).toContain('First payment · 7');
    expect(within(strip()).queryByRole('button', { name: 'Number' })).toBeNull();
    expect(within(strip()).queryByRole('link', { name: /Full registrations report/ })).toBeNull();
  });

  it('tapping a listed trade sets the Trade filter; other bars are not buttons', async () => {
    signInAs('ceo');
    const api = mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': answer(), 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await waitFor(() => expect(strip().textContent).toContain('42 registered'));
    expect(api.calls('GET /ceo/job-seekers')[0].query.get('trade')).toBeNull();
    expect(within(strip()).queryByRole('button', { name: /Other trades/ })).toBeNull();
    expect(within(strip()).queryByRole('button', { name: /No trade set/ })).toBeNull();
    expect(within(strip()).queryByRole('button', { name: /Helper \(old name\)/ })).toBeNull();
    // they are still drawn
    expect(within(strip()).getAllByText('Other trades').length).toBeGreaterThan(0);
    expect(within(strip()).getAllByText('No trade set').length).toBeGreaterThan(0);
    await userEvent.click(within(strip()).getByRole('button', { name: /Welder: 20 in all/ }));
    await waitFor(() => expect(api.calls('GET /ceo/job-seekers').some((c) => c.query.get('trade') === 'Welder')).toBe(true));
  });

  it('shows the three empty texts when nothing happened', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': EMPTY, 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    expect(await within(strip()).findByText('Nobody registered in the last 14 days.')).toBeInTheDocument();
    expect(within(strip()).getByText('No job seekers yet.')).toBeInTheDocument();
    expect(within(strip()).getByText('No payments in the last 14 days.')).toBeInTheDocument();
  });

  it('a 500 shows the error line and the list still renders', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': apiError(500, 'boom'), 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    expect(await within(strip()).findByText('The graphs could not load.')).toBeInTheDocument();
    expect(within(strip()).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
  });

  it('a hidden strip sends no request', async () => {
    localStorage.setItem('lb.graphs.job-seekers.open', 'false');
    signInAs('ceo');
    const api = mockApi({ 'GET /ceo/job-seekers': listAnswer, 'GET /ceo/graphs/job-seekers': answer(), 'POST /app-signups/labels': {} });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(within(strip()).getByRole('button', { name: 'Show graphs' })).toBeInTheDocument();
    expect(api.calls('GET /ceo/graphs/job-seekers')).toHaveLength(0);
    await userEvent.click(within(strip()).getByRole('button', { name: 'Show graphs' }));
    await waitFor(() => expect(api.calls('GET /ceo/graphs/job-seekers')).toHaveLength(1));
  });
});
