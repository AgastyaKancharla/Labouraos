import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { customPeriod, periodFor } from '../../../lib/period';
import { HomeEight } from './HomeEight';
import { waitText } from './LeadsDetail';

const NOW = new Date('2026-12-23T08:30:00Z'); // 23 Dec, 14:00 IST

const detail = (over: Record<string, unknown> = {}) => ({
  total: 12,
  touched: 5,
  notTouched: 7,
  needsUsNow: { count: 7, oldestWaitingSince: '2026-12-14T04:30:00Z' },
  byAge: [
    { group: 'today', total: 1, touched: 0, notTouched: 1 },
    { group: 'yesterday', total: 5, touched: 3, notTouched: 2 },
    { group: 'days_2_7', total: 5, touched: 2, notTouched: 3 },
    { group: 'older', total: 1, touched: 0, notTouched: 1 },
  ],
  bySource: [{ source: 'chat', count: 9 }, { source: 'missed_call', count: 2 }, { source: 'answered_call', count: 1 }],
  byType: { jobSeeker: 3, business: 2, notKnown: 7 },
  byTrade: { trades: [{ trade: 'Cook', count: 2 }, { trade: 'Electrician', count: 1 }], notKnown: 9 },
  ...over,
});
const board = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-01',
  from: '2026-12-01',
  to: '2026-12-23',
  leads: 12,
  newLeads: 9,
  closed: 1,
  closedDefinition: 'job_seeker_paid_499',
  couldNotClose: 11,
  couldNotCloseReasons: [],
  couldNotCloseNoReason: 11,
  businessesOnboarded: 2,
  businessesStaffed: 1,
  revenueTodayPaise: 49900,
  leadsDetail: detail(),
  couldNotCloseDetail: detail({ total: 11, touched: 5, notTouched: 6, needsUsNow: { count: 6, oldestWaitingSince: '2026-12-14T04:30:00Z' } }),
  ...over,
});
const q = <T,>(data: T) => ({ data, isPending: false, isError: false });
const verticals = q({ callCenter: { callsMade: 4, madePickedUp: 2, connectPercent: 50, incomingPickedUp: 1, missedPeople: 3, missedRings: 5, missedWaiting: 1, missedWaitingRings: 2 } } as never);
const today = { hr: q({ attendance: { signedIn: 3, onLeave: 0, notIn: 1 } } as never) };

function renderEight(period = periodFor('month', NOW), over: Record<string, unknown> = {}) {
  const api = mockApi({ 'GET /ceo/scoreboard': board(over) });
  signInAs('ceo');
  renderScreen(<HomeEight verticals={verticals as never} today={today as never} period={period} />, { portal: 'ceo', path: '/ceo', now: NOW });
  return api;
}

describe('CEO Home: Leads and Could not close (owner, 23 Dec 2026)', () => {
  it('asks for the chosen range, names it in the title, and says answered / not answered on the cards', async () => {
    const api = renderEight();
    const leads = await screen.findByTestId('h8-leads');
    expect(await within(leads).findByText('12')).toBeInTheDocument();
    expect(leads).toHaveTextContent('answered 5 / not answered 7');
    expect(screen.getByTestId('h8-not-closed')).toHaveTextContent('6 of them waiting for us');
    expect(screen.getByText('This month at a glance · 1–23 Dec')).toBeInTheDocument();
    const call = api.calls('GET /ceo/scoreboard')[0];
    expect(call.query.get('from')).toBe('2026-12-01');
    expect(call.query.get('to')).toBe('2026-12-23');
  });

  it('today keeps its old title', async () => {
    renderEight(periodFor('today', NOW));
    expect(await screen.findByText('Today at a glance')).toBeInTheDocument();
  });

  it('week title names the days', async () => {
    renderEight(periodFor('week', NOW));
    expect(await screen.findByText('This week at a glance · 17–23 Dec')).toBeInTheDocument();
  });

  it('a custom range is named by its days', async () => {
    renderEight(customPeriod('2026-12-05', '2026-12-09'));
    expect(await screen.findByText('At a glance · 5–9 Dec')).toBeInTheDocument();
  });

  it('tapping Leads opens the box: bar, needs us now, age, how they came, job seeker or business, trade; each split adds up', async () => {
    renderEight();
    const tile = await screen.findByTestId('h8-leads');
    expect(tile).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(tile);
    expect(tile).toHaveAttribute('aria-expanded', 'true');
    const box = await screen.findByTestId('h8-detail-leads');
    const bar = within(box).getByRole('img', { name: 'Answered and not answered' });
    expect(bar).toHaveAttribute('data-touched', '5');
    expect(bar).toHaveAttribute('data-not-touched', '7');
    // hovering the bar shows how many people each part is and what it means
    const touchedPart = bar.querySelector('.ld-bar__touched') as HTMLElement;
    await userEvent.hover(touchedPart);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Answered');
    expect(screen.getByRole('tooltip')).toHaveTextContent('5');
    expect(screen.getByRole('tooltip')).toHaveTextContent('A team member replied to their chat or closed it, called them back, or picked up their call. A bot or an automatic message never counts.');
    await userEvent.unhover(touchedPart);
    await userEvent.hover(bar.querySelector('.ld-bar__not') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('They wrote and no team member has replied after their last message, or they rang, nobody picked up and nobody has called back.');
    await userEvent.unhover(bar.querySelector('.ld-bar__not') as HTMLElement);
    expect(within(box).getByTestId('ld-needs')).toHaveTextContent('7 not answered. The longest wait is 9 days, so start from the oldest.');
    const rows = within(within(box).getByTestId('ld-age')).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['Today101', 'Yesterday532', '2 to 7 days ago523', 'Older101']);
    const sum = (key: string) => rows.reduce((n, r) => n + Number(r.querySelectorAll('td')[key === 'people' ? 0 : key === 'touched' ? 1 : 2].textContent), 0);
    expect([sum('people'), sum('touched'), sum('not')]).toEqual([12, 5, 7]);
    const count = (testId: string, attr: string) => [...within(box).getByTestId(testId).querySelectorAll(`li[${attr}]`)].map((li) => Number(li.querySelector('strong')?.textContent));
    expect(count('ld-source', 'data-source')).toEqual([9, 2, 1]);
    expect(count('ld-type', 'data-type')).toEqual([3, 2, 7]);
    expect(count('ld-trade', 'data-trade')).toEqual([2, 1, 9]);
    expect(within(box).getByTestId('ld-trade')).toHaveTextContent('Cook');
    expect(within(box).getByTestId('ld-open-list')).toHaveAttribute('href', '/ceo/leads-today');
    // The other cards are still links; Calls and Staff now follow the days chosen, so the old "always show today" note is gone.
    expect(document.querySelectorAll('a.stage')).toHaveLength(8);
    expect(screen.queryByText('Calls and Staff always show today.')).toBeNull();
    // Tapping again, or Close, shuts it.
    await userEvent.click(within(box).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('h8-detail-leads')).toBeNull();
  });

  it('Could not close opens its own numbers, and opening one closes the other', async () => {
    renderEight();
    await userEvent.click(await screen.findByTestId('h8-leads'));
    await userEvent.click(screen.getByTestId('h8-not-closed'));
    expect(screen.queryByTestId('h8-detail-leads')).toBeNull();
    const box = await screen.findByTestId('h8-detail-not-closed');
    expect(box).toHaveTextContent('Not paid yet · 1–23 Dec');
    expect(within(box).getByRole('img', { name: 'Answered and not answered' })).toHaveAttribute('data-not-touched', '6');
  });

  it('nobody waiting: says so plainly', async () => {
    renderEight(periodFor('month', NOW), { leadsDetail: detail({ notTouched: 0, touched: 12, needsUsNow: { count: 0, oldestWaitingSince: null } }) });
    await userEvent.click(await screen.findByTestId('h8-leads'));
    expect(await screen.findByTestId('ld-needs')).toHaveTextContent('Nobody is waiting. Every lead of these days has been answered.');
  });

  it('an older server without the breakdown: the old card text, and a note instead of a box', async () => {
    renderEight(periodFor('month', NOW), { leadsDetail: undefined, couldNotCloseDetail: undefined });
    const tile = await screen.findByTestId('h8-leads');
    expect(await within(tile).findByText(/one number counts once/)).toBeInTheDocument();
    await userEvent.click(tile);
    expect(await screen.findByText(/breakdown is not available/)).toBeInTheDocument();
  });
});

describe('waitText', () => {
  it('minutes, hours, days', () => {
    expect(waitText('2026-12-23T08:00:00Z', NOW)).toBe('30 min');
    expect(waitText('2026-12-23T03:30:00Z', NOW)).toBe('5 hours');
    expect(waitText('2026-12-14T08:30:00Z', NOW)).toBe('9 days');
  });
});
