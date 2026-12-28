import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../../test/utils';
import { Section4Vacancies } from './Section4Vacancies';
import { Section5Interviews } from './Section5Interviews';
import type { BusinessRow, HomeInterviews, HomeVacancies, VacancyRow } from './matchingTypes';

const NOW = new Date('2026-12-28T06:30:00.000Z');
const PERIOD = { preset: 'today' as const, from: '2026-12-28', to: '2026-12-28' };
const FEES = { firstPaymentPaise: 9900, fullPaise: 49900, balancePaise: 40000, firstHirePaise: 49900, placementPercent: 15 };

const vacancy = (n: number, over: Partial<VacancyRow> = {}, keys: Partial<VacancyRow['keys']> = {}): VacancyRow => ({
  id: `v${n}`, code: `VC-${n}`, title: 'Waiter', state: 'ready', stuckReason: null, paid: 0, notPaid: 1, people: 1,
  salaryMinPaise: 1_300_000, salaryMaxPaise: 1_600_000, salaryPeriod: 'monthly', openDays: 5, pool: { sameWork: 0, paid: 0 },
  counts: { interviews: 0, selected: 0, joined: 0 }, next: { kind: 'find_people', count: 0 },
  keys: {
    status: 'ready', payment: 'none', paidNoInterview: false, openFor: 'd5_6', seekers: 'nobody', area: 'bengaluru', city: null,
    trade: 'Waiter', need: '1', stage: 'none', agent: null, addedBy: null, ...keys,
  },
  ...over,
});
const business = (n: number, vacancies: VacancyRow[], over: Partial<BusinessRow> = {}): BusinessRow => ({
  id: `b${n}`, code: `BZ-${n}`, name: `Shop ${n}`, area: 'Jayanagar', group: 'signed', signed: true, canSend: vacancies.length ? 'ready' : 'no_vacancy',
  stuckReason: null, plan: null,
  firstHire: { state: 'not_paid', paidAt: null, enteredByHand: false, refunded: false, linkSentAt: null, amountPaise: 49900, clock: null, covers: [] },
  people: vacancies.length, works: [], counts: { interviews: 0, selected: 0, joined: 0 },
  next: { kind: 'send_link', date: null, title: null, paid: 0, of: 0 }, vacancies, ...over,
});

function vacancies(rows: BusinessRow[], fees: HomeVacancies['fees'] = FEES): HomeVacancies {
  const all = rows.flatMap((b) => b.vacancies);
  const size = { count: all.length, people: all.length };
  return {
    at: NOW.toISOString(), fees, turnDownLimit: 2,
    tiles: {
      vacancies: { ...size, byNeed: [{ need: 1, count: all.length }] }, ready: size,
      stuck: { count: 0, people: 0, notSigned: { count: 0, people: 0, paidNotSigned: 0 }, notConfirmed: { count: 0, people: 0 } },
      fit: { people: 0, paid: 0, notPaid: 0, canBookNow: 0, paidOnStuck: 0 },
    },
    chips: { paid: 0, linkSentNotPaid: 0, signedNotPaid: rows.length, notSignedHasVacancy: 0, notSignedNoVacancy: 0, businesses: rows.length, signed: rows.length, paidNotSignedNames: [] },
    facets: { status: {}, payment: {}, openFor: {}, seekers: {}, area: {}, city: {}, trade: {}, need: {}, stage: {}, agent: {}, addedBy: {} },
    businesses: rows,
    footer: {
      businesses: rows.length, vacancies: all.length, signed: rows.length, paidBusinesses: 0, paidPaise: 0, paidPeople: 0, notPaidPeople: all.length, people: all.length,
      refundFrom: null, refundTo: null, ready: rows.length, stuck: 0, noVacancy: 0, interviews: 0, selected: 0, joined: 0,
    },
  };
}

const render4 = (data: HomeVacancies) => {
  signInAs('ceo');
  mockApi({ 'GET /ceo/home/vacancies': () => data });
  return renderScreen(<Section4Vacancies period={PERIOD} />, { portal: 'ceo', path: '/ceo', now: NOW });
};

describe('CEO Home section 4', () => {
  it('has the approved column order inside a box of fixed height, however many rows there are', async () => {
    render4(vacancies(Array.from({ length: 200 }, (_, n) => business(n, [vacancy(n)]))));
    const box = await screen.findByTestId('s4-table');
    expect(box).toHaveStyle({ maxHeight: '620px' });
    expect(within(box).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Business · vacancy', 'Status', 'Payment', 'People', 'Salary', 'Open for', 'Same work in our pool', 'Interviews · selected · joined', 'Next step',
    ]);
  });

  it('filters by a dropdown, shows a chip that takes the filter off, and greys a choice with nothing in it', async () => {
    render4(vacancies([
      business(1, [vacancy(1)]),
      business(2, [vacancy(2, { state: 'stuck', stuckReason: 'owner_not_confirmed' }, { status: 'not_confirmed' })]),
    ]));
    expect(await screen.findByTestId('filter-count')).toHaveTextContent('Showing all 2 businesses · 2 vacancies · 2 people needed');
    await userEvent.click(screen.getByRole('button', { name: /^Status/ }));
    expect(screen.getByTestId('filter-check-status')).toHaveTextContent('1 + 1 = 2');
    expect(screen.getByRole('checkbox', { name: /agreement not signed/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /owner has not confirmed/ }));
    expect(screen.getByTestId('filter-count')).toHaveTextContent('Showing 1 of 2 vacancies · 1 people needed');
    expect(screen.queryByTestId('biz-BZ-1')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Status: 1/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Stuck: owner has not confirmed' }));
    expect(screen.getByTestId('biz-BZ-1')).toBeInTheDocument();
  });

  it('writes no fee amount when the answer carries none', async () => {
    render4(vacancies([business(1, [vacancy(1)])], null));
    await screen.findByTestId('s4-table');
    expect(screen.getByTestId('home-section-4').textContent).not.toMatch(/₹(99|499)\b/);
  });
});

const interviews: HomeInterviews = {
  from: '2026-12-28', to: '2026-12-28', at: NOW.toISOString(), fees: FEES,
  interviews: { count: 0, went: 0, noShow: 0, noResult: 0, movedOrCancelled: 0, next7Days: 0, offeredWaiting: 0 },
  selected: { count: 0, feePaid: 0, feeNotPaid: 0, balanceDue: 0, notSelected: 0 },
  joined: { count: 0, notJoined: 0, leftEarly: 0, replacing: 0, workingInside60: 0 },
  replacementWindowDays: 60,
  waiting: { count: 2, seekers: { count: 1, days: 30, firstEndsOn: '2027-01-20' }, businesses: { count: 1, days: 15, firstEndsOn: '2027-01-02', firstName: 'Jyothi bags' }, refundsDueToday: 0 },
  steps: { paid: 1, offered: 0, saidYes: 0, went: 0, selected: 0, joined: 0 },
  stop: { kind: 'offered', noVacancyWork: 1, refundPaise: 9900, refundFrom: '2027-01-20', refundTo: '2027-01-20' },
  openVacancies: 27,
  seekers: [{
    id: 's1', code: 'JS-1', name: 'Ravi', trade: 'Accountant', area: 'Hebbal', paidAt: '2026-12-21T04:30:00.000Z', clockStartedAt: '2026-12-21T04:30:00.000Z',
    day: 7, days: 30, daysLeft: 23, endsOn: '2027-01-20', vacancies: { count: 0, first: null }, interviews: 0, next: 'find_business',
  }],
  footer: { count: 1, paidPaise: 9900, endsFrom: '2027-01-20', endsTo: '2027-01-20', withVacancy: 0, withNone: 1, interviews: 0 },
};

describe('CEO Home section 5', () => {
  it('asks for the chosen days and shows the boxes, the steps and the waiting seekers', async () => {
    signInAs('ceo');
    const api = mockApi({ 'GET /ceo/home/interviews': () => interviews });
    renderScreen(<Section5Interviews period={PERIOD} />, { portal: 'ceo', path: '/ceo', now: NOW });
    const table = await screen.findByTestId('s5-table');
    expect(api.calls('GET /ceo/home/interviews')[0].query.get('from')).toBe('2026-12-28');
    expect(table).toHaveStyle({ maxHeight: '420px' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Job seeker', 'Work', 'Area', 'Paid on', 'Clock started', '30-day clock', '₹99 goes back on', 'Our vacancies of this work', 'Interviews', 'Next step',
    ]);
    expect(screen.getByTestId('seeker-JS-1')).toHaveTextContent('23 days left · day 7 of 30');
    expect(screen.getByTestId('s5-stop')).toHaveTextContent('1 of the 1 paid job seekers do work that none of our 27 vacancies needs. If nothing changes, ₹99 goes back on 20 Jan.');
    expect(screen.getByTestId('s5-check-waiting')).toHaveTextContent('1 + 1 = 2 · refunds due today: 0');
  });
});
