import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import CallAgentVacancies from '../../call-agent/CA-Vacancies/CallAgentVacancies';
import CeoVacancies from '../../ceo/C-Vacancies/CeoVacancies';
import type { VacancyListResponse, VacancyRow, VacancySummary } from './types';

const NOW = new Date('2026-12-28T01:00:00Z');
const row = (over: Partial<VacancyRow>): VacancyRow => ({
  id: 'v16', code: 'VC-00016', trade: 'Waiter', status: 'open', business: { id: 'b22', code: 'BZ-00022', name: 'Vedanth Veg Restaurant' }, area: 'Udupi',
  salaryMinPaise: 1300000, salaryMaxPaise: 1600000, salaryPeriod: 'monthly', headcount: 7, filled: 0, plan: 'starter', signed: true,
  canBook: 'can_book_now', step: 'call_people', money: { kind: 'covered', words: '₹499 covers 1 of 7', refundDate: '2027-01-06' }, ourPeople: 4,
  ourPeoplePaid: 0, addedAt: '2026-12-22T12:06:00Z', addedBy: 'Sahana', daysOpen: 6, distanceKm: null, distanceApprox: false, ...over,
});
const rows = [
  row({}),
  row({ id: 'v23', code: 'VC-00023', trade: 'Field collection executive', business: { id: 'b28', code: 'BZ-00028', name: 'phone pay private limited' }, area: 'Yelahanka', salaryMinPaise: 2400000, salaryMaxPaise: 2800000, headcount: 20, signed: false, canBook: 'after_signing', step: 'not_signed', money: { kind: 'not_paid', words: 'Not paid', refundDate: null }, addedAt: '2026-12-24T09:39:00Z' }),
  row({ id: 'v6', code: 'VC-00006', trade: 'Kitchen helper', business: { id: 'b12', code: 'BZ-00012', name: 'Royal classic Restaurant' }, area: 'Chikkaballapura', headcount: 1, canBook: 'after_499', step: 'fee_needed', money: { kind: 'not_paid', words: 'Not paid', refundDate: null } }),
  row({ id: 'v2', code: 'VC-00002', trade: 'Salesman', status: 'awaiting_confirmation', business: { id: 'b6', code: 'BZ-00006', name: 'Ladies warehouse' }, area: 'Basavanagudi', headcount: 2, signed: false, canBook: 'after_owner_confirms', step: 'owner_not_confirmed', money: { kind: 'not_paid', words: 'Not paid', refundDate: null } }),
];
const response = (over: Partial<VacancyListResponse> = {}): VacancyListResponse => ({
  items: rows, count: 4, total: 4, peopleWanted: 30,
  facets: { trades: [{ trade: 'Waiter', jobs: 1, people: 7, ourPeople: 4, ourPeopleAskPaise: 1800000 }, { trade: 'Salesman', jobs: 1, people: 2, ourPeople: 2, ourPeopleAskPaise: null }], areas: [] },
  applied: { near: null, nearKnown: true, payAtLeast: null, forJobSeeker: null }, ...over,
});
const summary: VacancySummary = {
  asOf: NOW.toISOString(),
  now: { jobs: 4, businesses: 4, peopleWanted: 30, filled: 0, stillToFill: 30, ourSeekers: 56, ourSeekersPaid: 1 },
  toDo: {
    sum: 4,
    steps: (['draft', 'owner_not_confirmed', 'not_signed', 'business_stopped', 'fee_needed', 'nobody_of_ours', 'call_people'] as const).map((step) => {
      const mine = rows.filter((r) => r.step === step);
      return { step, count: mine.length, people: 0, codes: mine.map((r) => r.code) };
    }),
  },
  refundSoon: { refundDays: 15, items: [{ businessId: 'x', businessCode: 'BZ-00033', businessName: 'Jyothi bags', vacancies: [], paidAt: '2026-12-18T06:00:00Z', daysLeft: 5, refundDate: '2027-01-02', refundRaised: false, amountPaise: 49900 }] },
};

describe('CEO Vacancies page (locked 28 Dec 2026)', () => {
  const open = () => {
    mockApi({ 'GET /lists/vacancies/summary': summary, 'GET /lists/vacancies': response() });
    signInAs('ceo');
    renderScreen(<CeoVacancies />, { portal: 'ceo', path: '/ceo/vacancies', now: NOW });
  };

  it('shows the three tiles, the step lines adding up, and the refund close by', async () => {
    open();
    const todo = await screen.findByRole('region', { name: 'What to do to fill them' });
    expect(within(todo).getByTestId('vx-sum')).toHaveTextContent('1+1+1+1 = 4 · tap a line to see those jobs');
    expect(screen.getByRole('region', { name: 'Jobs right now' })).toHaveTextContent('wanted 30 = filled 0 + still to fill 30');
    expect(screen.getByRole('region', { name: '₹499 going back soon' })).toHaveTextContent('Jyothi bags · no vacancy saved5 days · 2 Jan');
    await userEvent.click(within(todo).getByRole('button', { name: 'Owner must sign the agreement' }));
    expect(screen.getByTestId('vx-count')).toHaveTextContent('Showing 1 of 4 jobs · 20 people wanted');
  });

  it('switches between by kind of work, cards and table, with the Can-we-book pills', async () => {
    open();
    const group = await screen.findByTestId('view-group');
    const waiter = within(group).getByRole('region', { name: 'Waiter' });
    expect(waiter).toHaveTextContent('1 job · 7 people · pay ₹13k–16k');
    expect(waiter).toHaveTextContent('4 of ours do this work · our people ask about ₹18k, jobs pay up to ₹16k');
    for (const pill of ['Can book now', 'After ₹499', 'After he signs', 'After owner confirms']) expect(within(group).getByText(pill)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(within(screen.getByTestId('view-cards')).getAllByRole('article')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(within(screen.getByTestId('view-table')).getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByTestId('view-group')).toBeNull();
  });

  it('sends the confirm link from the job line', async () => {
    open();
    await userEvent.click(within(await screen.findByTestId('view-group')).getByRole('button', { name: 'Send confirm link' }));
    const box = await screen.findByRole('dialog');
    expect(box).toHaveTextContent('Salesman · Ladies warehouse · VC-00002');
    expect(within(box).getByTestId('vx-send')).toBeInTheDocument();
  });
});

describe('CEO Vacancies filter (29 Dec 2026)', () => {
  it('finds jobs by the pay typed in the one box', async () => {
    mockApi({ 'GET /lists/vacancies/summary': summary, 'GET /lists/vacancies': response() });
    signInAs('ceo');
    renderScreen(<CeoVacancies />, { portal: 'ceo', path: '/ceo/vacancies', now: NOW });
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), '26000');
    await userEvent.click(screen.getByRole('button', { name: /25,000 – 40,000/ }));
    expect(screen.getByTestId('vx-count')).toHaveTextContent(/^Showing 1 of/);
    await userEvent.click(screen.getByRole('button', { name: /^Remove Salary/ }));
    expect(screen.getByTestId('vx-count')).not.toHaveTextContent(/^Showing 1 of/);
  });
});

describe('Call agent Vacancies page (locked 28 Dec 2026)', () => {
  const show = (path = '/call-agent/vacancies', routes: Record<string, unknown> = {}) => {
    const api = mockApi({
      'GET /areas': { areas: [{ name: 'JP Nagar' }, { name: 'Udupi' }] },
      'GET /lists/vacancies': (req: unknown) => {
        const q = (req as { url: URL }).url.searchParams;
        if (q.get('forJobSeeker')) return response({ applied: { near: 'JP Nagar', nearKnown: true, payAtLeast: 15000, forJobSeeker: { id: 'j10', code: 'JS-00010', name: 'Monyu' } } });
        if (q.get('near')) return response({ items: [row({ distanceKm: 3.3 }), row({ id: 'v9', code: 'VC-00009', distanceKm: 19.7 })], count: 2, applied: { near: 'JP Nagar', nearKnown: true, payAtLeast: null, forJobSeeker: null } });
        return response();
      },
      ...routes,
    });
    signInAs('call_agent');
    renderScreen(<CallAgentVacancies />, { portal: 'call-agent', path, now: NOW });
    return api;
  };
  const last = (api: ReturnType<typeof show>) => api.calls('GET /lists/vacancies').at(-1)!.query;

  it('has filters and the jobs, no tiles, and no distance until Near is picked', async () => {
    show();
    expect(await screen.findAllByTestId('vl-row')).toHaveLength(4);
    expect(screen.queryByText('What to do to fill them')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Jobs right now' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Distance' })).toBeNull();
  });

  it('kind-of-work, pay and can-book chips ask the server; several kinds together', async () => {
    const api = show();
    await userEvent.click(await screen.findByRole('button', { name: 'Waiter · 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salesman · 1' }));
    await waitFor(() => expect(last(api).get('trade')).toBe('Waiter,Salesman'));
    await userEvent.click(screen.getByRole('button', { name: '₹15k' }));
    await userEvent.click(screen.getByRole('button', { name: 'Can book now only' }));
    await waitFor(() => expect(last(api).get('payAtLeast')).toBe('15000'));
    expect(last(api).get('canBookOnly')).toBe('true');
  });

  it('with Near picked, shows the distances in the order the server sorted them', async () => {
    const api = show();
    await screen.findAllByTestId('vl-row');
    await userEvent.selectOptions(screen.getByLabelText('Near'), 'JP Nagar');
    await waitFor(() => expect(last(api).get('near')).toBe('JP Nagar'));
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Distance' })).toBeInTheDocument());
    const lines = screen.getAllByTestId('vl-row');
    expect(lines[0]).toHaveTextContent('3.3 km');
    expect(lines[1]).toHaveTextContent('19.7 km');
  });

  it('?person= fills Near and Pays at least, and He wants this records his yes', async () => {
    const api = show('/call-agent/vacancies?person=JS-00010', { 'POST /lists/vacancies/v16/interest': { recorded: true, alreadyRecorded: false, vacancyId: 'v16', vacancyCode: 'VC-00016', jobSeekerId: 'j10', markId: 'm' } });
    expect(await screen.findByTestId('vx-seeker')).toHaveTextContent('Monyu');
    expect(last(api).get('forJobSeeker')).toBe('JS-00010');
    expect(screen.getByLabelText('Near')).toHaveValue('JP Nagar');
    expect(screen.getByRole('button', { name: '₹15k' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getAllByRole('button', { name: 'He wants this' })[0]!);
    await waitFor(() => expect(api.calls('POST /lists/vacancies/v16/interest')[0]?.body).toEqual({ jobSeekerId: 'JS-00010' }));
    expect(await screen.findByRole('button', { name: 'Saved ✓' })).toBeDisabled();
  });

  it('with nobody selected, He wants this asks who he is first', async () => {
    const api = show('/call-agent/vacancies', { 'POST /lists/vacancies/v16/interest': { recorded: true, alreadyRecorded: false, vacancyId: 'v16', vacancyCode: 'VC-00016', jobSeekerId: 'j10', markId: 'm' } });
    await userEvent.click((await screen.findAllByRole('button', { name: 'He wants this' }))[0]!);
    const box = await screen.findByRole('dialog');
    expect(within(box).getByRole('link', { name: 'Not registered yet? Register him' })).toBeInTheDocument();
    await userEvent.type(within(box).getByLabelText('His job seeker ID'), 'js-00010');
    await userEvent.click(within(box).getByRole('button', { name: 'Save his yes' }));
    await waitFor(() => expect(api.calls('POST /lists/vacancies/v16/interest')[0]?.body).toEqual({ jobSeekerId: 'JS-00010' }));
  });

  it('the call agent closes a job from the ⋯ menu; a reason is needed', async () => {
    const api = show('/call-agent/vacancies', { 'POST /vacancies/v16/close': { id: 'v16', status: 'cancelled' } });
    await userEvent.click(await screen.findByRole('button', { name: '⋯ · Waiter, VC-00016' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Close this job' }));
    const box = await screen.findByRole('dialog');
    const confirm = within(box).getByRole('button', { name: 'Close this job' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(box).getByLabelText(/Reason/), 'Owner filled it himself');
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /vacancies/v16/close')[0]?.body).toEqual({ reason: 'Owner filled it himself' }));
  });

  it('takes "Close this job" away when the server says the job cannot be closed', async () => {
    show('/call-agent/vacancies', { 'POST /vacancies/v16/close': apiError(409, 'Someone selected for this vacancy has not joined yet') });
    await userEvent.click(await screen.findByRole('button', { name: '⋯ · Waiter, VC-00016' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Close this job' }));
    const box = await screen.findByRole('dialog');
    await userEvent.type(within(box).getByLabelText(/Reason/), 'Not needed now');
    await userEvent.click(within(box).getByRole('button', { name: 'Close this job' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '⋯ · Waiter, VC-00016' })).toBeNull());
    expect(screen.getByRole('button', { name: '⋯ · Salesman, VC-00002' })).toBeInTheDocument();
  });
});
