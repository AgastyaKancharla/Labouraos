import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoJobSeekers from '../../ceo/JobSeekers';
import CeoBusinesses from '../../ceo/C-Businesses';
import MyJobSeekers from '../../call-agent/CA-MyJobSeekers';
import MyBusinesses from '../../call-agent/CA-MyBusinesses';
import type { BizRows, BizSummary, SeekerRows, SeekerSummary } from './types';

const seekerSummary = (money: boolean): SeekerSummary => ({
  jobSeekers: { total: 30, paid: { total: 7, firstPart: 5, fullAtOnce: 2, balancePaid: 1 }, consentNotDone: 12, paymentNotPaid: { total: 8, linkNotSent: 3 }, banned: 3 },
  paidNow: { total: 6, withVacancy: 2, withoutVacancy: 4, interviewBooked: 1, selected: 1, joined: 0, waitingForId: 0 },
  promise: { running: 6, over: 1, ends0to5: 1, ends6to15: 1, ends16to30: 3, refundable: 5, ...(money ? { refundablePaise: 49500 } : {}), moneyBackFrom: null, moneyBackTo: null, refunds: { asked: 0, paid: 0, ...(money ? { paidPaise: 0 } : {}) } },
  trades: [{ trade: 'Cook', jobSeekers: 5, paid: 1, vacancies: 0, peopleWanted: 0, hint: 'no_business' }],
  tradeCount: 1,
});
const seekerRows: SeekerRows = {
  total: 1,
  page: 1,
  pageSize: 60,
  registered: 1,
  tabs: { needs_us: 1, waiting: 0, on_track: 0, ended: 0 },
  rows: [
    {
      id: 'js-id', code: 'JS-00101', name: 'Ravi Kumar', phone: '******4321', status: 'active', statusLabel: 'Active', step: 'pool_no_vacancy', attention: 'needs_us', now: 'Never called',
      steps: { consent: 'done', pay: 'done', match: 'problem', interview: 'todo', joined: 'todo' }, trade: 'Cook', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
      area: 'Hebbal', pincode: '560045', registeredAt: '2026-12-22T05:00:00Z', activeSince: null, daysLeft: 12, hits: 0, maxHits: 3, vacancies: { count: 0 }, lastWe: null, lastThem: null, handledBy: null,
    },
  ],
};
const bizSummary = (money: boolean): BizSummary => ({
  chips: { suspended: 0, refundSoon: 1 },
  steps: {
    total: 10,
    reached: { vacancyAdded: 6, signed: 4, paid499: 2, atSelection: 1, ready: 2, interviewBooked: 0, selected: 0, joined: 0 },
    stuck: { unsigned_no_vacancy: 3, unsigned_has_vacancy: 3, signed_link_not_sent: 1, signed_link_not_paid: 0, signed_pays_at_selection: 1, paid: 2 },
  },
  money: {
    firstHire499: { total: 9, paid: 2, linkSentNotPaid: 1, notAsked: 6 },
    firstHirePercent: { total: 1, paid: 0, linkSentNotPaid: 0, notAsked: 0, nothingUntilSelection: 1 },
    nextHires: { peopleNeeded: 4, selected: 0, due: 0, paid: 0 },
    refunds: { asked: 0, paidBack: 0 },
    ...(money ? { receivedPaise: 99800, duePaise: 0, refundedPaise: 0 } : {}),
  },
  vacancies: { total: 0, people: 0, byState: {} },
  promise: { total: 0, rows: [] },
  whoPays: { totals: { businesses: 0, people: 0, laterPeople: 0 }, rows: [] },
  vacancyRows: [],
  work: [],
});
const bizRows: BizRows = {
  total: 1,
  matched: 1,
  page: 1,
  pageSize: 60,
  tabs: { needs: 1, waiting: 0, on_track: 0 },
  rows: [
    {
      id: 'bz-id', code: 'BZ-00005', name: 'Jyothi Bags', phone: '******0005', area: 'Basavanagudi', type: null, typeOther: 'Bag shop', registeredAt: '2026-12-18T05:00:00Z', tab: 'needs', signed: true,
      suspended: false, paused: false, steps: [{ key: 'agreement', state: 'done' }, { key: 'first_fee', state: 'done' }], now: { code: 'paid_no_vacancy', trade: null, count: null }, button: 'add_vacancy',
      plan: 'starter', first499: { state: 'paid', at: '2026-12-18T05:00:00Z', recordedByHand: false }, refund: { state: 'running', daysLeft: 5, deadline: '2027-01-02' }, vacancies: [], accountAgent: null, addedBy: null,
    },
  ],
};
const facets = { areas: [{ name: 'Hebbal', count: 1 }], step: [{ key: 'banned', count: 3 }], trade: [{ key: 'cook', name: 'Cook', count: 5 }], language: [{ key: 'hindi', count: 4 }, { key: 'kannada', count: 9 }] };
const mock = (money: boolean, work: BizSummary['work'] = []) =>
  mockApi({
    'GET /lists/job-seekers': seekerRows,
    'GET /lists/job-seekers/summary': seekerSummary(money),
    'GET /lists/job-seekers/facets': facets,
    'GET /lists/businesses': bizRows,
    'GET /lists/businesses/summary': { ...bizSummary(money), work },
    'GET /lists/businesses/facets': { total: 1, facets: { areas: [{ value: 'Basavanagudi', label: 'Basavanagudi', count: 1 }] } },
  });

function show(el: React.ReactElement, portal: 'ceo' | 'call-agent', path: string) {
  signInAs(portal === 'ceo' ? 'ceo' : 'call_agent');
  renderScreen(el, { portal, path });
}
const parts = (id: string) => [...screen.getByTestId(id).querySelectorAll('[data-part="total"] b')].reduce((sum, b) => sum + Number(b.textContent), 0);

describe('Job Seekers and Businesses lists (28 Dec)', () => {
  it('the number cards do not use the global "tile" class (design.css makes it a 34px icon box)', async () => {
    mock(false);
    show(<MyBusinesses />, 'call-agent', '/call-agent/my/businesses');
    expect(await screen.findByTestId('tile-steps')).not.toHaveClass('tile');
    expect(screen.getByTestId('tile-money')).not.toHaveClass('tile');
  });

  it('job seeker tiles: the parts of every tile add up to its total', async () => {
    mock(true);
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('tile-seekers');
    expect(parts('tile-seekers')).toBe(30);
    expect(screen.getByTestId('tile-seekers-check')).toHaveTextContent('7 + 12 + 8 + 3 = 30');
    expect(parts('tile-paid')).toBe(6);
    expect(parts('tile-promise')).toBe(6);
    expect(screen.getByTestId('tile-promise-big')).toHaveTextContent('₹495');
  });

  it('business tiles: each business is stuck in exactly one place', async () => {
    mock(true);
    show(<CeoBusinesses />, 'ceo', '/ceo/businesses');
    await screen.findByTestId('tile-steps');
    expect(parts('tile-steps')).toBe(10);
    expect(screen.getByTestId('tile-money-big')).toHaveTextContent('₹998');
    expect(screen.getByTestId('tile-money-check')).toHaveTextContent('2 + 1 + 6 = 9 · 9 + 1 = 10 businesses');
  });

  it('job seeker filters, date, search and sort go to the server as query values', async () => {
    const api = mock(true);
    const user = userEvent.setup();
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('row-JS-00101');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(screen.getByRole('button', { name: 'Contact' }));
    await user.click(screen.getByRole('checkbox', { name: /Never called/ }));
    await user.click(screen.getByRole('checkbox', { name: /Waiting for our reply/ }));
    await user.click(screen.getByRole('button', { name: 'Area' }));
    await user.click(screen.getByRole('checkbox', { name: /Hebbal/ }));
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await user.type(screen.getByRole('searchbox', { name: /Search name/ }), 'ravi');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'newest');
    await waitFor(() => {
      const last = api.calls('GET /lists/job-seekers').at(-1)!.query;
      expect(last.get('contact')).toBe('never_called,waiting_reply');
      expect(last.get('areas')).toBe('Hebbal');
      expect(last.get('q')).toBe('ravi');
      expect(last.get('sort')).toBe('newest');
      expect(last.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(last.get('to')).toBe(last.get('from'));
    });
    expect(api.calls('GET /lists/job-seekers/summary').at(-1)!.query.get('from')).not.toBeNull();
  });

  it('business filters and the tab go to the server as query values', async () => {
    const api = mock(true);
    const user = userEvent.setup();
    show(<CeoBusinesses />, 'ceo', '/ceo/businesses');
    await screen.findByTestId('row-BZ-00005');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(screen.getByRole('button', { name: 'Agreement' }));
    await user.click(screen.getByRole('checkbox', { name: 'Signed' }));
    await user.click(screen.getByRole('button', { name: /Needs us now · 1/ }));
    await waitFor(() => {
      const last = api.calls('GET /lists/businesses').at(-1)!.query;
      expect(last.get('agreement')).toBe('signed');
      expect(last.get('tab')).toBe('needs');
    });
  });

  it('the one box finds filter choices: trade, salary by amount, language; each becomes a chip that × takes off (owner, 29 Dec)', async () => {
    const api = mock(true);
    const user = userEvent.setup();
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('row-JS-00101');
    const box = screen.getByRole('searchbox', { name: /Search name/ });
    const last = () => api.calls('GET /lists/job-seekers').at(-1)!.query;
    for (const [typed, choice] of [['coo', /Trade\s*Cook/], ['20000', /15,000 – 25,000/], ['language hin', /Hindi/]] as const) {
      await user.type(box, typed);
      await user.click(within(screen.getByRole('list', { name: 'Matching filters' })).getByRole('button', { name: choice }));
      expect(box).toHaveValue('');
    }
    await waitFor(() => expect([last().get('trade'), last().get('salary'), last().get('language'), last().get('q')]).toEqual(['cook', '15000_25000', 'hindi', null]));
    await user.click(screen.getByRole('button', { name: 'Remove Trade: Cook' }));
    await waitFor(() => expect(last().get('trade')).toBeNull());
    expect(last().get('language')).toBe('hindi');
  });

  it('a tap on a trade shows only those people, without the other filters; a second tap shows everyone', async () => {
    const api = mock(true);
    const user = userEvent.setup();
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('row-JS-00101');
    const last = () => api.calls('GET /lists/job-seekers').at(-1)!.query;
    await user.click(screen.getByRole('button', { name: /Needs us now · 1/ }));
    await user.click(await screen.findByRole('button', { name: 'Cook' }));
    await waitFor(() => expect([last().get('trade'), last().get('attention')]).toEqual(['cook', null]));
    expect(screen.getByRole('button', { name: 'Cook' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Cook' }));
    expect(screen.queryByRole('button', { name: 'Remove Trade: Cook' })).toBeNull();
  });

  it('a tap on a kind of work shows only those businesses, every spelling of it', async () => {
    const api = mock(true, [{ trade: 'Account', names: ['Account', 'Accountant'], vacancies: 2, people: 2, jobSeekers: 15, paid: 1, hint: 'book_interviews' }]);
    const user = userEvent.setup();
    show(<CeoBusinesses />, 'ceo', '/ceo/businesses');
    await user.click(await screen.findByRole('button', { name: 'Account' }));
    await waitFor(() => expect(api.calls('GET /lists/businesses').at(-1)!.query.get('work')).toBe('Account,Accountant'));
  });

  it('the CEO has a download', async () => {
    mock(true);
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('row-JS-00101');
    expect(screen.getByRole('button', { name: 'Excel · everything' })).toBeInTheDocument();
  });

  it.each([
    ['job seekers', <MyJobSeekers key="j" />, '/call-agent/my/job-seekers', 'row-JS-00101'],
    ['businesses', <MyBusinesses key="b" />, '/call-agent/my/businesses', 'row-BZ-00005'],
  ])('a call agent sees their %s with no download and no rupee sign, in cards and table', async (_n, el, path, row) => {
    mock(false);
    const user = userEvent.setup();
    show(el, 'call-agent', path);
    await screen.findByTestId(row);
    await waitFor(() => expect(screen.getAllByTestId(/^tile-.*-check$/).length).toBeGreaterThan(0));
    for (const view of ['Cards', 'Table']) {
      await user.click(screen.getByRole('button', { name: view }));
      expect(document.body.textContent).not.toContain('₹');
      expect(screen.queryByText(/Download|Excel/)).toBeNull();
    }
  });

  it.each([
    ['CEO job seeker', <CeoJobSeekers key="1" />, 'ceo', '/ceo/job-seekers', 'row-JS-00101', '/ceo/job-seekers/js-id'],
    ['CEO business', <CeoBusinesses key="2" />, 'ceo', '/ceo/businesses', 'row-BZ-00005', '/ceo/businesses/bz-id'],
    ['agent job seeker', <MyJobSeekers key="3" />, 'call-agent', '/call-agent/my/job-seekers', 'row-JS-00101', '/call-agent/people/JS-00101'],
    ['agent business', <MyBusinesses key="4" />, 'call-agent', '/call-agent/my/businesses', 'row-BZ-00005', '/call-agent/people/BZ-00005'],
  ] as const)('%s: a click on the row opens the profile', async (_n, el, portal, path, row, target) => {
    mock(portal === 'ceo');
    const user = userEvent.setup();
    show(el, portal, path);
    const card = await screen.findByTestId(row);
    expect(within(card).getByRole('link', { name: 'Open →' })).toHaveAttribute('href', target);
    await user.click(within(card).getByText(/Registered/));
    expect(screen.getByTestId('navigated-away')).toBeInTheDocument();
  });
});

describe('Job Seekers filters shut like a drop-down (owner, 29 Dec)', () => {
  const open = async () => {
    mock(true);
    show(<CeoJobSeekers />, 'ceo', '/ceo/job-seekers');
    await screen.findByTestId('row-JS-00101');
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trade' }));
    return () => screen.queryByRole('group', { name: 'Trade' });
  };

  it('a press outside shuts it, a tick inside does not, and the tick stays', async () => {
    const panel = await open();
    await userEvent.click(screen.getByRole('checkbox', { name: /Cook/ }));
    expect(panel()).toBeInTheDocument();
    await userEvent.click(document.body);
    expect(panel()).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Trade: Cook' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('checkbox', { name: /Cook/ })).toBeChecked();
  });

  it('Escape shuts it', async () => {
    const panel = await open();
    await userEvent.keyboard('{Escape}');
    expect(panel()).toBeNull();
  });

  it('opening another drop-down shuts it', async () => {
    const panel = await open();
    await userEvent.click(screen.getByText(/Download/));
    expect(panel()).toBeNull();
  });
});
