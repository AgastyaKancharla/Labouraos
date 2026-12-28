import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { BoardVacancy, VacancyBoard } from './api';
import Vacancies from './index';

const path = { portal: 'call-agent' as const, path: '/call-agent/vacancies' };

const vacancy = (over: Partial<BoardVacancy> = {}): BoardVacancy => ({
  id: 'v1', code: 'VC-00011', trade: 'Cook', roleTitle: null, area: 'Jayanagar', pincode: '560041', city: 'Bengaluru',
  salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'Morning 07:00–15:00', workingHours: null,
  weeklyOff: 'tuesday', extras: ['food'], genderRequirement: 'male', experienceRequiredYears: 2, interviewType: 'walk_in', urgency: null,
  startDate: null, headcount: 3, openingsLeft: 2, createdAt: '2026-12-17T06:00:00Z', daysOpen: 1, branchName: null,
  business: { id: 'b1', code: 'BZ-00021', name: 'Sri Sai Hotel', businessType: null },
  profiles: { canSend: true, blockedReason: null, agreementSigned: true, firstHire: 'paid' },
  ...over,
});

const board = (over: Partial<VacancyBoard> = {}): VacancyBoard => ({
  now: '2026-12-18T06:00:00Z',
  lane: null,
  total: 2,
  offset: 0,
  limit: 50,
  rows: [
    vacancy(),
    vacancy({
      id: 'v2', code: 'VC-00012', trade: 'Helper', area: 'BTM Layout', pincode: null, salaryMinPaise: 70000, salaryMaxPaise: 70000, salaryPeriod: 'daily',
      openingsLeft: 1, headcount: 1, genderRequirement: null, experienceRequiredYears: 0, extras: [], daysOpen: 10,
      business: { id: 'b2', code: 'BZ-00022', name: 'Green Leaf Café', businessType: null },
      profiles: { canSend: false, blockedReason: 'first_hire_unpaid', agreementSigned: true, firstHire: 'unpaid' },
    }),
  ],
  filters: { trades: ['Cook', 'Helper'], areas: ['BTM Layout', 'Jayanagar'] },
  applied: { trade: null, area: null, q: null, ready: false },
  ...over,
});

const teamLead = { portal: 'team-lead' as const, path: '/team-lead/vacancies/open' };

/** The call agent's page lists the jobs of the board; its "Open" shows the same panel. */
const row = (id: string, code: string, trade: string) => ({
  id, code, trade, status: 'open', business: { id: `b-${id}`, code: 'BZ-00021', name: 'Sri Sai Hotel' }, area: 'Jayanagar',
  salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', headcount: 3, filled: 0, plan: 'starter', signed: true,
  canBook: 'can_book_now', step: 'call_people', money: { kind: 'covered', words: 'Covered', refundDate: null }, ourPeople: 1,
  ourPeoplePaid: 0, addedAt: '2026-12-17T06:00:00Z', addedBy: null, daysOpen: 1, distanceKm: null, distanceApprox: false,
});
const lists = {
  'GET /areas': { areas: [] },
  'GET /lists/vacancies': {
    items: [row('v1', 'VC-00011', 'Cook'), row('v2', 'VC-00012', 'Helper')], count: 2, total: 2, peopleWanted: 6,
    facets: { trades: [], areas: [] }, applied: { near: null, nearKnown: true, payAtLeast: null, forJobSeeker: null },
  },
};

describe('Vacancy board (Team Lead, unchanged on 28 Dec 2026) and the job panel the call agent opens', () => {
  it('shows each open vacancy as a card: trade, area, salary, places left, shift, business and whether profiles can be sent', async () => {
    mockApi({ 'GET /call-work/vacancies': board() });
    signInAs('team_lead');
    renderScreen(<Vacancies />, teamLead);
    const cards = await screen.findAllByTestId('vb-card');
    expect(cards).toHaveLength(2);
    const first = within(cards[0]!);
    expect(first.getByText('Cook')).toBeInTheDocument();
    expect(first.getByText('Jayanagar · PIN 560041')).toBeInTheDocument();
    expect(first.getByText('₹15,000–18,000 / month')).toBeInTheDocument();
    expect(first.getByText('2 places left')).toBeInTheDocument();
    expect(first.getByText(/Shift: Morning 07:00–15:00 · Weekly off: Tuesday/)).toBeInTheDocument();
    expect(first.getByText(/Men only · 2\+ years experience/)).toBeInTheDocument();
    expect(first.getByText('Sri Sai Hotel')).toBeInTheDocument();
    expect(first.getByText('Can send profiles')).toBeInTheDocument();
    const second = within(cards[1]!);
    expect(second.getByText('₹700 / day')).toBeInTheDocument();
    expect(second.getByText('1 place left')).toBeInTheDocument();
    expect(second.getByText('First-hire payment not done')).toBeInTheDocument();
    expect(second.getByText('Open 10 days')).toBeInTheDocument();
    expect(screen.getByTestId('vb-count')).toHaveTextContent('2 open vacancies');
  });

  it('owner, 19 Dec 2026: a vacancy saved on a call (before quick onboarding) shows as "Saved on a call"', async () => {
    mockApi({ 'GET /call-work/vacancies': board({ total: 1, rows: [vacancy({ savedOnCall: true, profiles: { canSend: false, blockedReason: 'not_verified', agreementSigned: false, firstHire: 'not_needed' } })] }) });
    signInAs('team_lead');
    renderScreen(<Vacancies />, teamLead);
    expect(await screen.findByTestId('vb-saved-on-call')).toHaveTextContent('Saved on a call — not open for matching yet');
  });

  it('sends the trade, area, search text and "ready" filters to the server', async () => {
    const api = mockApi({ 'GET /call-work/vacancies': board() });
    signInAs('team_lead');
    renderScreen(<Vacancies />, teamLead);
    await screen.findAllByTestId('vb-card');
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Trade'), 'Cook');
    await waitFor(() => expect(api.calls('GET /call-work/vacancies').some((c) => c.query.get('trade') === 'Cook')).toBe(true));
    await user.selectOptions(screen.getByLabelText('Area'), 'Jayanagar');
    await waitFor(() => expect(api.calls('GET /call-work/vacancies').some((c) => c.query.get('area') === 'Jayanagar' && c.query.get('trade') === 'Cook')).toBe(true));
    await user.type(screen.getByRole('searchbox', { name: 'Search vacancies' }), 'Sai');
    await waitFor(() => expect(api.calls('GET /call-work/vacancies').some((c) => c.query.get('q') === 'Sai')).toBe(true));
    await user.click(screen.getByLabelText('Only where profiles can be sent'));
    await waitFor(() => expect(api.calls('GET /call-work/vacancies').some((c) => c.query.get('ready') === '1')).toBe(true));
  });

  it('says so when nothing matches the filters', async () => {
    mockApi({ 'GET /call-work/vacancies': board({ total: 0, rows: [] }) });
    signInAs('team_lead');
    renderScreen(<Vacancies />, teamLead);
    expect(await screen.findByText('No open vacancy right now.')).toBeInTheDocument();
  });

  it('opens a vacancy in a panel and books it for the job seeker named in the link', async () => {
    mockApi({ ...lists, 'GET /call-work/vacancies': board() });
    signInAs('call_agent');
    renderScreen(<Vacancies />, { ...path, path: '/call-agent/vacancies?person=JS-00007' });
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Open' }))[0]!);
    const panel = await screen.findByTestId('vb-panel');
    expect(within(panel).getByText('Sri Sai Hotel')).toBeInTheDocument();
    expect(within(panel).getByText('2 of 3 left')).toBeInTheDocument();
    expect(within(panel).getByText('Signed')).toBeInTheDocument();
    expect(within(panel).getByText('Paid')).toBeInTheDocument();
    expect(within(panel).getByText(/business name only after they say yes/)).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Open business' })).toHaveAttribute('href', '/call-agent/business-page/BZ-00021');
    expect(within(panel).getByLabelText(/Job seeker ID/)).toHaveValue('JS-00007');
    await user.click(within(panel).getByRole('button', { name: 'Book interview' }));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('does not offer booking where profiles cannot be sent yet, nor to a matchmaker', async () => {
    mockApi({ ...lists, 'GET /call-work/vacancies': board() });
    signInAs('call_agent');
    const { unmount } = renderScreen(<Vacancies />, path);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Open' }))[1]!);
    const panel = await screen.findByTestId('vb-panel');
    expect(within(panel).getByText(/no interview can be booked/)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Book interview' })).toBeDisabled();
    unmount();

    mockApi({ ...lists, 'GET /call-work/vacancies': board({ lane: 'matchmaker' }) });
    renderScreen(<Vacancies />, path);
    await user.click((await screen.findAllByRole('button', { name: 'Open' }))[0]!);
    const mmPanel = await screen.findByTestId('vb-panel');
    expect(within(mmPanel).queryByRole('button', { name: 'Book interview' })).toBeNull();
    expect(within(mmPanel).getByText('Booking is done by the job seeker team.')).toBeInTheDocument();
  });

  it('is the "To fill now" tab of Vacancies in the Team Lead and Manager portals (20 Dec 2026): links to their vacancy and business pages, no booking', async () => {
    for (const [role, portal, root] of [['team_lead', 'team-lead', '/team-lead'], ['manager', 'manager', '/manager']] as const) {
      mockApi({ 'GET /call-work/vacancies': board() });
      signInAs(role);
      const { unmount } = renderScreen(<Vacancies />, { portal, path: `${root}/vacancies/open` });
      expect(await screen.findByRole('heading', { name: 'Vacancies', level: 1 })).toBeInTheDocument();
      expect(within(screen.getByRole('navigation', { name: 'Vacancies' })).getByRole('link', { name: 'Every vacancy (register)' })).toHaveAttribute('href', `${root}/vacancies`);
      const user = userEvent.setup();
      await user.click((await screen.findAllByTestId('vb-card'))[0]!);
      const panel = await screen.findByTestId('vb-panel');
      expect(within(panel).getByRole('link', { name: 'Open vacancy' })).toHaveAttribute('href', `${root}/vacancies/v1`);
      expect(within(panel).getByRole('link', { name: 'Open business' })).toHaveAttribute('href', `${root}/business-page/b1`);
      expect(within(panel).queryByRole('button', { name: 'Book interview' })).toBeNull();
      unmount();
    }
  });

  it('owner, 20 Dec 2026: each card shows what has happened on it (fit · shown · interviews · filled)', async () => {
    signInAs('team_lead');
    mockApi({ 'GET /call-work/vacancies': board({ rows: [vacancy({ progress: { fit: 5, shown: 2, interviews: 1, filled: 0 } }), vacancy({ id: 'v2', code: 'VC-00012' })] }) });
    renderScreen(<Vacancies />, teamLead);
    const lines = await screen.findAllByTestId('vb-progress');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent('5 fit · 2 shown · 1 interview · 0 of 3 filled');
  });

  it('owner, 20 Dec 2026: a call agent changes a vacancy on the call; the owner must confirm again', async () => {
    signInAs('call_agent');
    const api = mockApi({
      ...lists, 'GET /call-work/vacancies': board(),
      'PATCH /vacancies/v1': { id: 'v1', headcount: 4, ownerMustConfirmAgain: true },
    });
    renderScreen(<Vacancies />, path);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Change this vacancy' }));
    const form = screen.getByTestId('vb-edit');
    const openings = within(form).getByLabelText('Openings');
    await userEvent.clear(openings);
    await userEvent.type(openings, '4');
    const from = within(form).getByLabelText('Salary from (₹)');
    await userEvent.clear(from);
    await userEvent.type(from, '16000');
    await userEvent.type(within(form).getByLabelText('Why it changed'), 'Owner needs one more cook');
    await userEvent.click(within(form).getByRole('button', { name: 'Save change' }));
    await waitFor(() => expect(api.calls('PATCH /vacancies/v1')[0]?.body).toEqual({ headcount: 4, salaryMinPaise: 1600000, reason: 'Owner needs one more cook' }));
    expect(await screen.findByTestId('vb-edit-saved')).toHaveTextContent('The owner must confirm the new details again by OTP');
  });

  it('the Team Lead does not get the change form (call agents only)', async () => {
    signInAs('team_lead');
    mockApi({ 'GET /call-work/vacancies': board() });
    renderScreen(<Vacancies />, { portal: 'team-lead' as const, path: '/team-lead/vacancies/open' });
    await userEvent.click((await screen.findAllByTestId('vb-card'))[0]!);
    expect(await screen.findByTestId('vb-panel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change this vacancy' })).not.toBeInTheDocument();
  });
});
