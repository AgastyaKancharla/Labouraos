import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { formatTimeIST } from '../../../lib/format/date';
import BusinessesList from './LegacyBusinesses';
import type { BusinessGraphsAnswer } from './BusinessGraphs';

/**
 * The Businesses graph strip (owner, 23 Dec 2026). The answer is mocked in the shape of plan section 4.4.
 */
const dayKeys = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 23 - (n - 1 - i))).toISOString().slice(0, 10));

const GENERATED_AT = '2026-12-23T14:12:00+05:30';

function answer(days: 14 | 30, money: boolean, over: Partial<BusinessGraphsAnswer> = {}): BusinessGraphsAnswer {
  const keys = dayKeys(days);
  const daily = keys.map((day, i) => ({
    day,
    added: i === days - 1 ? 3 : i % 3 === 0 ? 1 : 0,
    signed: i === days - 1 ? 2 : i % 4 === 0 ? 1 : 0,
    vacancies: i === days - 1 ? 3 : i % 2,
    openings: i === days - 1 ? 5 : i % 2,
    paymentsCount: i === days - 1 ? 2 : i === 0 ? 1 : 0,
    ...(money ? { receivedPaise: i === days - 1 ? 99800 : i === 0 ? 49900 : 0 } : {}),
  }));
  return {
    generatedAt: GENERATED_AT,
    days,
    range: { fromDay: keys[0], toDay: keys[days - 1] },
    showsMoney: money,
    inRange: { added: 19, signed: 11, vacancies: 7, openings: 28, paymentsCount: 6, businessesPaid: 5, ...(money ? { receivedPaise: 299400 } : {}) },
    daily,
    vacanciesByTrade: [
      { trade: 'Plumber', vacancies: 7, openings: 12, openOpenings: 9, waitingOpenings: 3 },
      { trade: 'Electrician', vacancies: 1, openings: 1, openOpenings: 0, waitingOpenings: 1 },
    ],
    otherTrades: { trades: 3, vacancies: 2, openings: 4, openOpenings: 4, waitingOpenings: 0 },
    paymentKinds: [
      { kind: 'first_hire', paymentsCount: 5, ...(money ? { receivedPaise: 249500 } : {}) },
      { kind: 'placement', paymentsCount: 1, ...(money ? { receivedPaise: 49900 } : {}) },
      { kind: 'guarantee', paymentsCount: 0, ...(money ? { receivedPaise: 0 } : {}) },
      { kind: 'other', paymentsCount: 0, ...(money ? { receivedPaise: 0 } : {}) },
    ],
    ...over,
  };
}

function emptyAnswer(money = false): BusinessGraphsAnswer {
  const keys = dayKeys(14);
  return {
    generatedAt: GENERATED_AT,
    days: 14,
    range: { fromDay: keys[0], toDay: keys[13] },
    showsMoney: money,
    inRange: { added: 0, signed: 0, vacancies: 0, openings: 0, paymentsCount: 0, businessesPaid: 0 },
    daily: keys.map((day) => ({ day, added: 0, signed: 0, vacancies: 0, openings: 0, paymentsCount: 0 })),
    vacanciesByTrade: [],
    otherTrades: null,
    paymentKinds: (['first_hire', 'placement', 'guarantee', 'other'] as const).map((kind) => ({ kind, paymentsCount: 0 })),
  };
}

const row = {
  id: 'b1', code: 'BZ-00003', name: 'Tumbledry', type: 'laundry', area: 'Chamrajpet', status: 'verified', noDocuments: false, accountAgent: 'Harshith Gururaj',
  openVacancies: 1, openPositions: 1, placements: 0, feesPaidPaise: 0, lastVisitAt: null, createdAt: '2026-12-18T05:00:00.000Z',
};
const summary = { active: 1, signedThisMonth: 0, noDocuments: 0, hiredMoreThanOnce: 0, flags: 0, revisitsDueThisWeek: 0, repeatPercent: 0, withPlacements: 0 };
const listAnswer = { rows: [row], total: 1, page: 1, pageSize: 25, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] }, summary };

const strip = () => document.querySelector('[data-graph-strip="businesses"]') as HTMLElement;
const summaryText = () => (strip().querySelector('.gs-summary') as HTMLElement).textContent;

beforeEach(() => {
  localStorage.clear();
});

describe('Businesses graph strip', () => {
  it('CEO: the summary line and the three charts show the numbers, with rupees "before refunds"', async () => {
    signInAs('ceo');
    const m = mockApi({
      'GET /ceo/businesses': listAnswer,
      'GET /ceo/businesses/areas': { areas: [] },
      'GET /ceo/graphs/businesses': answer(14, true),
    });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });

    await within(strip()).findByRole('heading', { name: 'New businesses per day' });
    expect(summaryText()).toBe('Last 14 days: 19 businesses added · 11 signed · 28 people needed on new vacancies · 6 payments · ₹2,994 received (before refunds)');
    expect(m.calls('GET /ceo/graphs/businesses')[0].query.get('days')).toBe('14');
    expect(m.calls('GET /ceo/graphs/businesses')[0].query.get('section')).toBeNull();

    // BZ-1: Added and Signed the agreement, both in the accessible text and the legend
    const bz1 = within(strip()).getByRole('region', { name: 'New businesses per day' });
    expect(within(bz1).getByRole('img').getAttribute('aria-label')).toContain('23 Dec (today so far): 3 added, 2 signed the agreement');
    const legend1 = bz1.querySelector('.chart-legend') as HTMLElement;
    expect(within(legend1).getByText('Added')).toBeInTheDocument();
    expect(within(legend1).getByText('Signed the agreement')).toBeInTheDocument();

    // BZ-3: kind lines, rupees for the CEO, and the number of businesses that paid
    const bz3 = within(strip()).getByRole('region', { name: 'Payments from businesses' });
    expect(within(bz3).getByText('last 14 days')).toBeInTheDocument();
    expect(within(bz3).getByText(/^First-hire fee · 5 · ₹2,495$/)).toBeInTheDocument();
    expect(within(bz3).getByText(/^Placement fee · 1 · ₹499$/)).toBeInTheDocument();
    expect(within(bz3).getByText(/^Guarantee added · 0 · ₹0$/)).toBeInTheDocument();
    expect(within(bz3).getByText(/^Other · 0 · ₹0$/)).toBeInTheDocument();
    expect(within(bz3).getByText('Businesses that paid: 5')).toBeInTheDocument();

    // the small note and the time, as 12-hour IST text from the shared formatter
    expect(strip().querySelector('.gs-note')?.textContent).toContain('before refunds');
    expect(strip().querySelector('.gs-note')?.textContent).toContain('The filters below do not change these graphs.');
    expect(strip().querySelector('.gs-asof')?.textContent).toBe(`As of ${formatTimeIST(GENERATED_AT)}.`);
    // the list under it still renders
    expect(await screen.findByText('Tumbledry')).toBeInTheDocument();
  });

  it('CEO: the Number | ₹ switch changes the payments bars to rupees', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/businesses': listAnswer, 'GET /ceo/graphs/businesses': answer(14, true) });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const bz3 = await within(await waitForStrip()).findByRole('region', { name: 'Payments from businesses' });
    const group = within(bz3).getByRole('group', { name: 'Show payments as' });
    expect(within(group).getByRole('button', { name: 'Number' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(bz3).getByRole('img').getAttribute('aria-label')).toContain('Payments per day');
    expect(within(bz3).getByRole('img').getAttribute('aria-label')).toContain('2 payments');

    await userEvent.click(within(group).getByRole('button', { name: '₹' }));
    const img = within(bz3).getByRole('img');
    expect(img.getAttribute('aria-label')).toContain('Rupees received per day, before refunds');
    expect(img.getAttribute('aria-label')).toContain('23 Dec (today so far): ₹998 received before refunds');
    await userEvent.click(within(group).getByRole('button', { name: 'Number' }));
    expect(within(bz3).getByRole('img').getAttribute('aria-label')).toContain('Payments per day');
  });

  it('Team Lead portal: counts only, the section is sent, and there is no ₹ and no switch', async () => {
    signInAs('team_lead');
    const m = mockApi({
      'GET /team-lead/businesses': listAnswer,
      'GET /team-lead/businesses/areas': { areas: [] },
      'GET /team-lead/graphs/businesses': answer(14, false),
    });
    renderScreen(<BusinessesList />, { portal: 'team-lead', path: '/team-lead/businesses' });
    const s = await waitForStrip();
    await within(s).findByText('Businesses that paid: 5');
    expect(m.calls('GET /team-lead/graphs/businesses')[0].query.get('section')).toBe('team');
    expect(m.calls('GET /team-lead/graphs/businesses')[0].query.get('days')).toBe('14');
    expect(summaryText()).toBe('Last 14 days: 19 businesses added · 11 signed · 28 people needed on new vacancies · 6 payments');
    expect(s.textContent).not.toContain('₹');
    expect(s.textContent).not.toContain('before refunds');
    expect(within(s).queryByRole('group', { name: 'Show payments as' })).toBeNull();
    expect(within(s).getByText('First-hire fee · 5')).toBeInTheDocument();
    expect(within(s).queryByRole('link', { name: /Payments/ })).toBeNull();
  });

  it('Team Lead portal: a rupee field that arrives anyway is never printed', async () => {
    signInAs('team_lead');
    mockApi({
      'GET /team-lead/businesses': listAnswer,
      'GET /team-lead/graphs/businesses': answer(14, true),
    });
    renderScreen(<BusinessesList />, { portal: 'team-lead', path: '/team-lead/businesses' });
    const s = await waitForStrip();
    await within(s).findByText('Businesses that paid: 5');
    expect(s.textContent).not.toContain('₹');
    expect(within(s).queryByRole('group', { name: 'Show payments as' })).toBeNull();
  });

  it('BZ-2 shows both the people needed on new vacancies per day and the by-trade bars', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/businesses': listAnswer, 'GET /ceo/graphs/businesses': answer(14, true) });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const s = await waitForStrip();
    const bz2 = await within(s).findByRole('region', { name: 'Vacancies' });
    // daily openings
    const labels = within(bz2).getAllByRole('img').map((e) => e.getAttribute('aria-label') ?? '');
    expect(labels.some((l) => l.startsWith('People needed on new vacancies per day') && l.includes('23 Dec (today so far): 5 people needed (new vacancies)'))).toBe(true);
    expect(within(bz2).getByText('Last 14 days: 7 vacancies · 28 people needed.')).toBeInTheDocument();
    // by trade, right now
    expect(within(bz2).getByText('By trade, right now')).toBeInTheDocument();
    expect(labels.some((l) => l.startsWith('Vacancies by trade') && l.includes('Plumber: 12 in all (9 open, 3 waiting for the owner or a check)'))).toBe(true);
    expect(within(bz2).getByText('7 vacancies · 12 people needed')).toBeInTheDocument();
    expect(within(bz2).getByText('1 vacancy · 1 person needed')).toBeInTheDocument();
    expect(Array.from(bz2.querySelectorAll('.sbars-name')).some((n) => n.textContent === 'Other trades')).toBe(true); // an older server still sends only the top trades and the lump
    expect(within(bz2).getByText('2 vacancies · 4 people needed')).toBeInTheDocument();
    // legend names both parts
    const legend2 = bz2.querySelector('.chart-legend') as HTMLElement;
    expect(within(legend2).getByText('Open')).toBeInTheDocument();
    expect(within(legend2).getByText('Waiting for the owner or a check')).toBeInTheDocument();
    // not a filter: no row is a button
    expect(within(bz2).queryByRole('button', { name: /Plumber/ })).toBeNull();
  });

  it('BZ-2 lists every trade by name in a scrolling box with no "Other trades" row, and hovering shows the details', async () => {
    signInAs('ceo');
    const all = Array.from({ length: 25 }, (_, i) => ({ trade: i === 0 ? 'Tile fitter (typed)' : `Trade ${i + 1}`, vacancies: 25 - i, openings: 50 - i, openOpenings: 40 - i, waitingOpenings: 10 }));
    mockApi({
      'GET /ceo/businesses': listAnswer,
      'GET /ceo/graphs/businesses': answer(14, true, { allVacanciesByTrade: all, vacanciesByTrade: all.slice(0, 8), otherTrades: { trades: 17, vacancies: 100, openings: 200, openOpenings: 150, waitingOpenings: 50 } }),
    });
    const user = userEvent.setup();
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const s = await waitForStrip();
    const bz2 = await within(s).findByRole('region', { name: 'Vacancies' });
    const names = Array.from(bz2.querySelectorAll('.sbars-row .sbars-name')).map((n) => n.textContent);
    expect(names).toHaveLength(25);
    expect(names[0]).toBe('Tile fitter (typed)');
    expect(names).toContain('Trade 25');
    expect(names).not.toContain('Other trades');
    expect(bz2.querySelector('.sbars-scroll')).not.toBeNull();
    expect(within(bz2).getByText('25 trades, biggest first. Scroll to see the rest.')).toBeInTheDocument();
    await user.hover(bz2.querySelectorAll('.sbars-row')[24]);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Trade 25');
    expect(tip).toHaveTextContent('People needed');
    expect(tip).toHaveTextContent('People needed on the vacancies in this trade right now.');
    expect(tip).toHaveTextContent('Vacancies');
    expect(tip).toHaveTextContent('One vacancy is one job at one business.');
    expect(tip).toHaveTextContent('Waiting for the owner or a check');
    // the day charts too
    await user.unhover(bz2.querySelectorAll('.sbars-row')[24]);
    const first = within(s).getAllByRole('img', { name: /New businesses per day/ })[0];
    await user.hover(first.querySelectorAll('g.cbar')[13]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Businesses that signed the agreement for the first time that day.');
  });

  it('an empty answer shows the empty texts and no kind lines', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/businesses': listAnswer, 'GET /ceo/graphs/businesses': emptyAnswer() });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const s = await waitForStrip();
    expect(await within(s).findByText('No business was added in the last 14 days.')).toBeInTheDocument();
    expect(within(s).getByText('No vacancies were added in the last 14 days.')).toBeInTheDocument();
    expect(within(s).getByText('No vacancies yet.')).toBeInTheDocument();
    expect(within(s).getByText('No payments in the last 14 days.')).toBeInTheDocument();
    expect(within(s).queryByText(/Businesses that paid/)).toBeNull();
    expect(summaryText()).toBe('Last 14 days: 0 businesses added · 0 signed · 0 people needed on new vacancies · 0 payments');
  });

  it('a 500 shows the error line with Retry and the list under it still renders', async () => {
    signInAs('ceo');
    const m = mockApi({ 'GET /ceo/businesses': listAnswer, 'GET /ceo/graphs/businesses': apiError(500, 'boom') });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const s = await waitForStrip();
    expect(await within(s).findByText('The graphs could not load.')).toBeInTheDocument();
    expect(await screen.findByText('Tumbledry')).toBeInTheDocument();
    const before = m.calls('GET /ceo/graphs/businesses').length;
    await userEvent.click(within(s).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(m.calls('GET /ceo/graphs/businesses').length).toBeGreaterThan(before));
  });

  it('a hidden strip sends no request until it is shown', async () => {
    localStorage.setItem('lb.graphs.businesses.open', 'false');
    signInAs('ceo');
    const m = mockApi({ 'GET /ceo/businesses': listAnswer, 'GET /ceo/graphs/businesses': answer(14, true) });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    expect(await screen.findByText('Tumbledry')).toBeInTheDocument();
    const s = strip();
    expect(within(s).getByRole('button', { name: 'Show graphs' })).toBeInTheDocument();
    expect(within(s).queryByRole('region', { name: 'Vacancies' })).toBeNull();
    expect(m.calls('GET /ceo/graphs/businesses')).toHaveLength(0);

    await userEvent.click(within(s).getByRole('button', { name: 'Show graphs' }));
    await within(s).findByRole('region', { name: 'Vacancies' });
    expect(m.calls('GET /ceo/graphs/businesses')).toHaveLength(1);
    expect(localStorage.getItem('lb.graphs.businesses.open')).toBe('true');
  });

  it('30 days is requested after the toggle and draws 30 days', async () => {
    signInAs('ceo');
    const m = mockApi({
      'GET /ceo/businesses': listAnswer,
      'GET /ceo/graphs/businesses': ({ url }: { url: URL }) => answer(url.searchParams.get('days') === '30' ? 30 : 14, true),
    });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    const s = await waitForStrip();
    await within(s).findByRole('region', { name: 'Vacancies' });
    await userEvent.click(within(s).getByRole('button', { name: '30 days' }));
    await waitFor(() => expect(m.calls('GET /ceo/graphs/businesses').map((c) => c.query.get('days'))).toContain('30'));
    await waitFor(() => expect(summaryText()).toContain('Last 30 days:'));
    const bz1 = within(strip()).getByRole('region', { name: 'New businesses per day' });
    expect(within(bz1).getByRole('img').getAttribute('aria-label')).toContain('last 30 days');
    expect(localStorage.getItem('lb.graphs.days')).toBe('30');
  });
});

async function waitForStrip(): Promise<HTMLElement> {
  await waitFor(() => expect(strip()).not.toBeNull());
  return strip();
}
