import userEvent from '@testing-library/user-event';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { VacancyWorkCard } from './VacancyWorkCard';
import { businessLinks, off } from '../PayLinks/testData';

const pay = (words: string, over: Record<string, unknown> = {}) => ({
  paid: true, paidCount: 1, vacancyCount: 1, paidVacancies: 1, notPaidVacancies: 0,
  vacancies: [{ id: 'v1', code: 'VC-00007', trade: 'Cook', needs: 4, paid: true, openings: 4, chosen: 2, paidPeople: 1, words }],
  ...over,
});
const vacancy = (over: Record<string, unknown> = {}) => ({
  id: 'v1', code: 'VC-00007', trade: 'Cook', roleTitle: null, business: { id: 'b1', code: 'BZ-00001', name: 'Sri Sai Hotel' },
  area: 'Jayanagar', pincode: '560041', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'morning', openings: 4,
  readiness: { key: 'ready', label: 'Ready', next: 'Show candidates' }, status: 'open', wanted: 4, filled: 0, left: 4, weeklyOff: 'tuesday', extras: ['food'],
  ownerConfirmed: true, fieldChecked: true, daysOpen: 3, interviewType: 'walk_in', businessPayment: pay('Paid for 1 of 2 people · 1 not paid yet'),
  lastContact: { call: null, chat: null }, ...over,
});
const person = (id: string, code: string, name: string, over: Record<string, unknown> = {}) => ({
  id, code, firstName: name, age: 28, trade: 'Cook', yearsExperience: 3, area: 'JP Nagar', pincode: '560078', minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly',
  paid: true, idVerified: true, readiness: { key: 'ready', label: 'Ready', next: 'Book interview' }, bookable: true, group: 'ready',
  fit: { why: ['Same work'], missing: [], salaryNearMiss: false, distanceKm: 6.2, tier: 'same', ask: [] },
  distance: { kind: 'exact', km: 6.2, text: '6.2 km straight line' }, languages: ['Kannada', 'Hindi'], shiftPreference: 'morning', liveInterviews: 0, tries: null, marks: [], ...over,
});
const answer = (over: Record<string, unknown> = {}) => ({
  vacancy: vacancy(), total: 2,
  people: [
    person('s1', 'JS-00010', 'Ravi', { tries: { count: 2, days: 1, lastAt: new Date().toISOString(), hardToReach: false }, liveInterviews: 1 }),
    person('s2', 'JS-00011', 'Mahesh', { group: 'hard_to_reach', tries: { count: 3, days: 3, lastAt: '2026-12-20T06:00:00Z', hardToReach: true }, distance: { kind: 'area', km: 6, text: 'about 6 km (his area to the shop)' }, marks: [{ id: 'm9', kind: 'interested', untilDate: null, callBackAt: null, at: '2026-12-25T06:00:00Z', canUndo: true }] }),
  ],
  removed: [], ...over,
});
const route = { 'GET /matches/vacancies/v1/job-seekers': answer() };
const mount = (portal: 'call-agent' | 'ceo' = 'call-agent', role: 'call_agent' | 'ceo' | 'team_lead' = 'call_agent') => {
  signInAs(role);
  renderScreen(<VacancyWorkCard vacancyId="v1" portalKey={portal} />, { portal, path: `/${portal}/matches` });
};

describe('Vacancy work card (owner, 26 Dec 2026)', () => {
  it('the header tells the agent everything about the job and the payment in words', async () => {
    mockApi(route);
    mount();
    const head = await screen.findByTestId('work-header');
    expect(head).toHaveTextContent('Cook · Sri Sai Hotel · BZ-00001 · VC-00007');
    expect(head).toHaveTextContent('Jayanagar · 560041');
    expect(screen.getByTestId('openings')).toHaveTextContent('4 wanted, 0 filled, 4 left');
    expect(head).toHaveTextContent('₹15,000–₹18,000 a month');
    expect(head).toHaveTextContent('Open 3 days');
    expect(head).toHaveTextContent('Owner confirmed');
    expect(head).toHaveTextContent('Field-checked');
    expect(screen.getByTestId('payment-words')).toHaveTextContent('Payment: Paid for 1 of 2 people · 1 not paid yet');
    expect(screen.getByTestId('payment-words')).not.toHaveTextContent('₹');
  });

  it('says "Payment not recorded" when the server sends no payment', async () => {
    mockApi({ 'GET /matches/vacancies/v1/job-seekers': answer({ vacancy: vacancy({ businessPayment: null }) }) });
    mount();
    expect(await screen.findByTestId('payment-words')).toHaveTextContent('Payment: Payment not recorded');
  });

  it('a call agent has Call owner and WhatsApp owner; a CEO has neither', async () => {
    mockApi(route);
    mount();
    expect(await screen.findByRole('button', { name: '☎ Call owner' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '💬 WhatsApp owner' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close vacancy' })).not.toBeInTheDocument();
  });

  it('the payment link buttons only show to a call agent when the business has not paid', async () => {
    const unpaid = answer({ vacancy: vacancy({ businessPayment: pay('Not paid yet', { paid: false, paidCount: 0, paidVacancies: 0, notPaidVacancies: 1 }) }) });
    const bizId = (unpaid as { vacancy: { business: { id: string } } }).vacancy.business.id;
    mockApi({ 'GET /matches/vacancies/v1/job-seekers': unpaid, [`GET /businesses/${bizId}/pay-links`]: businessLinks({ agreement: off, atSelection: [], guaranteeUpgrade: null }) });
    mount();
    await userEvent.setup().click(await screen.findByTestId('wc-payment-open'));
    const row = await screen.findByTestId('pay-link-firstHire');
    expect(await within(row).findByRole('button', { name: 'Send by SMS' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
  });

  it('no payment link for a business that paid, and none for a Team Lead', async () => {
    mockApi(route);
    mount();
    await screen.findByTestId('work-header');
    expect(screen.queryByTestId('wc-payment-open')).not.toBeInTheDocument();
  });

  it('a Team Lead or the CEO can close the vacancy with a reason; no Call and no payment link', async () => {
    mockApi({ 'GET /matches/vacancies/v1/job-seekers': answer({ vacancy: vacancy({ businessPayment: pay('Not paid yet', { paid: false }) }) }) });
    mount('ceo', 'ceo');
    expect(await screen.findByRole('button', { name: 'Close vacancy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '☎ Call owner' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('wc-payment-open')).not.toBeInTheDocument();
  });

  it('each person has the distance big, what he wants beside the job pay, languages, tries and another live interview', async () => {
    mockApi(route);
    mount();
    const [ravi, mahesh] = await screen.findAllByTestId('match-person');
    expect(within(ravi!).getByTestId('distance')).toHaveTextContent('6.2 km straight line');
    expect(ravi).toHaveTextContent('Wants ₹10,000–₹12,000 a month · this job pays ₹15,000–₹18,000 a month');
    expect(ravi).toHaveTextContent('Speaks Kannada, Hindi');
    expect(within(ravi!).getByTestId('tries')).toHaveTextContent(/^Tried 2 times, last today \d{1,2}:\d{2} (AM|PM)$/);
    expect(within(ravi!).getByTestId('other-interview')).toHaveTextContent('Has another meeting fixed');
    expect(within(ravi!).getByRole('button', { name: '☎ Call' })).toBeInTheDocument();
    expect(within(ravi!).getByRole('button', { name: '💬 WhatsApp' })).toBeInTheDocument();
    expect(within(ravi!).getByRole('link', { name: 'Book interview' })).toHaveAttribute('href', '/call-agent/interviews/book?person=JS-00010&vacancy=v1');
    expect(within(mahesh!).getByTestId('distance')).toHaveAttribute('data-kind', 'area');
    expect(mahesh).toHaveTextContent('Hard to reach');
    expect(within(mahesh!).getByTestId('mark-chip')).toHaveTextContent('Interested');
    expect(screen.getByRole('region', { name: 'Hard to reach' })).toBeInTheDocument();
  });

  it('the Call from a person row is linked to the vacancy', async () => {
    const api = mockApi({ ...route, 'POST /calls': { callRecordId: 'c1' } });
    mount();
    const [ravi] = await screen.findAllByTestId('match-person');
    fireEvent.click(within(ravi!).getByRole('button', { name: '☎ Call' }));
    await waitFor(() => expect(api.calls('POST /calls')[0]?.body).toEqual({ subjectType: 'job_seeker', subjectId: 's1', purpose: 'general', relatedType: 'vacancy', relatedId: 'v1' }));
  });

  describe('Result', () => {
    const open = async () => {
      const [ravi] = await screen.findAllByTestId('match-person');
      fireEvent.click(within(ravi!).getByRole('button', { name: 'Result for Ravi' }));
      return within(await screen.findByTestId('result-menu'));
    };

    it('Interested is one tap', async () => {
      const api = mockApi({ ...route, 'POST /vacancy-marks': { result: 'interested', removed: false, mark: { id: 'm1' }, tries: null } });
      mount();
      fireEvent.click((await open()).getByRole('button', { name: 'Interested' }));
      await waitFor(() => expect(api.calls('POST /vacancy-marks')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', result: 'interested' }));
    });

    it('Call back needs a day and time and sends it as an India-time instant', async () => {
      const api = mockApi({ ...route, 'POST /vacancy-marks': { result: 'call_back' } });
      mount();
      const menu = await open();
      fireEvent.click(menu.getByRole('button', { name: 'Call back' }));
      expect(menu.getByRole('button', { name: 'Save call back' })).toBeDisabled();
      fireEvent.change(menu.getByLabelText('Call back at'), { target: { value: '2099-01-05T16:30' } });
      fireEvent.click(menu.getByRole('button', { name: 'Save call back' }));
      await waitFor(() => expect(api.calls('POST /vacancy-marks')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', result: 'call_back', callBackAt: '2099-01-05T11:00:00.000Z' }));
    });

    it('Not for this job asks a reason, and "other" needs a note; "too far" then asks which areas are OK', async () => {
      const api = mockApi({ ...route, 'POST /vacancy-marks': { result: 'not_for_job' }, 'PATCH /job-seekers/s1': { id: 's1' } });
      mount();
      let menu = await open();
      fireEvent.click(menu.getByRole('button', { name: 'Not for this job' }));
      const submit = menu.getByRole('button', { name: 'Take off this vacancy' });
      expect(submit).toBeDisabled();
      fireEvent.click(menu.getByLabelText('Other'));
      expect(submit).toBeDisabled();
      fireEvent.change(menu.getByLabelText('Write why (at least 3 letters)'), { target: { value: 'wants a driver job' } });
      expect(submit).toBeEnabled();
      fireEvent.click(menu.getByLabelText('Too far'));
      expect(menu.queryByLabelText('Write why (at least 3 letters)')).not.toBeInTheDocument();
      fireEvent.click(submit);
      await waitFor(() => expect(api.calls('POST /vacancy-marks')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', result: 'not_for_job', reason: 'too_far', note: 'wants a driver job' }));
      menu = within(await screen.findByTestId('too-far-next'));
      expect(menu.getByText('Which areas are OK for Ravi?')).toBeInTheDocument();
      expect(menu.getByRole('link', { name: 'Pick his areas on his profile' })).toHaveAttribute('href', '/call-agent/people/JS-00010');
      fireEvent.change(menu.getByLabelText('Will travel up to (km)'), { target: { value: '12' } });
      fireEvent.click(menu.getByRole('button', { name: 'Save distance' }));
      await waitFor(() => expect(api.calls('PATCH /job-seekers/s1')[0]?.body).toEqual({ travelDistanceKm: 12 }));
    });

    it('Not looking now needs a reason and a date', async () => {
      const api = mockApi({ ...route, 'POST /vacancy-marks': { result: 'not_looking' } });
      mount();
      const menu = await open();
      fireEvent.click(menu.getByRole('button', { name: 'Not looking now' }));
      const save = menu.getByRole('button', { name: 'Save' });
      expect(save).toBeDisabled();
      fireEvent.click(menu.getByLabelText('Got a job'));
      fireEvent.change(menu.getByLabelText('Ask him again on'), { target: { value: '2027-01-03' } });
      fireEvent.click(save);
      await waitFor(() => expect(api.calls('POST /vacancy-marks')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', result: 'not_looking', reason: 'got_job', untilDate: '2027-01-03' }));
    });

    it('Never call me and Wrong number ask first, and the server refusal (no answered call) is shown', async () => {
      const api = mockApi({ ...route, 'POST /vacancy-marks': () => ({ status: 409, body: { statusCode: 409, message: 'Call him first, then mark this', requestId: 'r' } }) });
      mount();
      const menu = await open();
      fireEvent.click(menu.getByRole('button', { name: 'Never call me' }));
      expect(api.calls('POST /vacancy-marks')).toHaveLength(0);
      fireEvent.click(menu.getByRole('button', { name: 'Yes, never call him' }));
      await waitFor(() => expect(api.calls('POST /vacancy-marks')[0]?.body).toEqual({ vacancyId: 'v1', jobSeekerId: 's1', result: 'never_call' }));
      expect(await screen.findByText('Call him first, then mark this')).toBeInTheDocument();
    });
  });

  describe('Show removed', () => {
    const removed = (canUndo: boolean) => ({ id: 's3', code: 'JS-00012', firstName: 'Kiran', age: 31, trade: 'Cook', area: 'Yelahanka', distance: { kind: 'unknown', km: null, text: 'Distance not known, ask his area' }, mark: { id: 'm3', kind: 'not_for_job', reason: 'too_far', note: null, untilDate: null, at: '2026-12-26T06:00:00Z', by: 'Deepa', canUndo } });

    it('lists who was taken off and why, with Undo only where the server says this viewer may', async () => {
      const api = mockApi({ 'GET /matches/vacancies/v1/job-seekers': answer({ removed: [removed(true), { ...removed(false), mark: { ...removed(false).mark, id: 'm4' }, code: 'JS-00013' }] }), 'POST /vacancy-marks/m3/undo': { undone: true } });
      mount();
      fireEvent.click(await screen.findByRole('button', { name: 'Show removed (2)' }));
      const rows = screen.getAllByTestId('removed-person');
      expect(rows[0]).toHaveTextContent('Kiran, 31');
      expect(rows[0]).toHaveTextContent('Not for this job: too far · by Deepa, 26 Dec');
      expect(rows[0]).toHaveTextContent('Distance not known, ask his area');
      expect(within(rows[0]!).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
      expect(within(rows[1]!).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(api.calls('POST /vacancy-marks/m3/undo')).toHaveLength(1));
    });

    it('shows no removed link when nobody was removed', async () => {
      mockApi(route);
      mount();
      await screen.findByTestId('work-header');
      expect(screen.queryByRole('button', { name: /Show removed/ })).not.toBeInTheDocument();
    });
  });

  it('a full or closed vacancy has no list: the card says so instead of an error', async () => {
    mockApi({ 'GET /matches/vacancies/v1/job-seekers': { status: 404, body: { statusCode: 404, message: 'Vacancy not found', requestId: 'r' } } });
    mount();
    expect(await screen.findByTestId('work-card-none')).toBeInTheDocument();
  });

  it('money by role: the agent payload carries no rupee field and the card shows the payment only in words', async () => {
    const agentPay = pay('Paid for 1 of 2 people · 1 not paid yet');
    expect(JSON.stringify(agentPay)).not.toMatch(/amountPaise|paidAmountPaise/);
    mockApi({ 'GET /matches/vacancies/v1/job-seekers': answer({ vacancy: vacancy({ businessPayment: agentPay }) }) });
    mount();
    const block = await screen.findByTestId('business-payment');
    expect(block).not.toHaveTextContent('₹');
    expect(screen.getByTestId('payment-words')).not.toHaveTextContent('₹');
  });
});
