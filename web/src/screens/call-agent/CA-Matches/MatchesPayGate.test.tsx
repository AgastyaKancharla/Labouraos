import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Matches from './LegacyMatches';
import { BookInterviewBox } from '../../shared/BookInterviewBox';

/** Pay before interview (owner, 22 Dec 2026, switch pay_before_interview): unpaid people are shown, marked Unpaid, with a disabled Book button and the reason. */
const REASON = 'This job seeker has not paid yet. Send the Rs 99 payment link first: only people who paid can be booked or sent to a business.';
const vacancy = {
  id: 'v1', code: 'VC-00007', trade: 'Salesman', roleTitle: null, business: { id: 'b1', code: 'BZ-00008', name: 'Art of brass' },
  area: 'JP Nagar', pincode: '560078', salaryMinPaise: 1000000, salaryMaxPaise: 1200000, salaryPeriod: 'monthly', shift: 'day', openings: 1,
  readiness: { key: 'ready', label: 'Ready', next: 'Show candidates' }, createdAt: '2026-12-19T08:00:00Z',
};
const fit = { why: ['Same trade', 'Salary fits'], missing: [], salaryNearMiss: false, distanceKm: 2 };
const person = (id: string, code: string, name: string, payGate: unknown, bookable: boolean) => ({
  id, code, firstName: name, age: 28, trade: 'Salesman', yearsExperience: 2, area: 'JP Nagar', pincode: '560078',
  minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly', paid: true, idVerified: true,
  readiness: { key: 'ready', label: 'Ready', next: 'Book interview' }, createdAt: '2026-12-19T08:00:00Z', fit, group: 'ready', payGate, bookable,
});
const emptyToday = { updatedAt: '2026-12-20T05:00:00Z', perJob: 3, summary: { jobs: 0, people: 0, paid: 0, notPaid: 0, bookable: 0, jobsWithNobody: 0 }, page: 1, pageSize: 50, total: 0, rows: [], noneFit: [] };
const unpaid = { on: true, state: 'unpaid', reason: REASON };
const paidFirst = { on: true, state: 'first', reason: null };

describe('Matches with the pay gates', () => {
  it('an unpaid person is listed with an Unpaid chip and a disabled Book button that says why; the Rs 99 person can be booked', async () => {
    mockApi({
      'GET /matches/today': emptyToday,
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 1, rows: [{ ...vacancy, fitCount: 2, readyCount: 2, bookableCount: 1 }] },
      'GET /matches/vacancies/v1/job-seekers': {
        vacancy, total: 2,
        people: [person('s1', 'JS-00010', 'Ravi', paidFirst, true), person('s2', 'JS-00011', 'Mahesh', unpaid, false)],
      },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    fireEvent.click(await screen.findByRole('button', { name: 'See people (2)' }));
    const [ravi, mahesh] = await screen.findAllByTestId('match-person');
    expect(ravi).toHaveTextContent('Paid');
    expect(ravi).not.toHaveTextContent('Unpaid');
    expect(mahesh).toHaveTextContent('Unpaid');
    expect(mahesh).not.toHaveTextContent('Not paid yet');
    const disabled = mahesh!.querySelector('[data-testid="book-disabled"] button') as HTMLButtonElement;
    expect(disabled).toBeDisabled();
    expect(disabled).toHaveAttribute('title', REASON);
    expect(mahesh).toHaveTextContent(REASON);
    expect(ravi!.querySelector('[data-testid="book-disabled"]')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Book interview' })).toHaveLength(1);
  });

  it("Today's matches: the unpaid person gets the Unpaid chip, the disabled Book button with the reason, and still the payment link", async () => {
    mockApi({
      'GET /matches/today': {
        ...emptyToday, summary: { jobs: 1, people: 2, paid: 2, notPaid: 0, bookable: 1, jobsWithNobody: 0 }, total: 1,
        rows: [{ ...vacancy, people: [person('s1', 'JS-00010', 'Ravi', paidFirst, true), person('s2', 'JS-00011', 'Mahesh', unpaid, false)], total: 2, bookableCount: 1, notPaidCount: 0, moreCount: 0 }],
      },
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    const people = await screen.findAllByTestId('today-person');
    expect(people[1]).toHaveTextContent('Unpaid');
    expect(people[1]!.querySelector('[data-testid="book-disabled"] button')).toBeDisabled();
    expect(people[1]).toHaveTextContent(REASON);
    expect(people[1]).toHaveTextContent('Send ₹99 payment link');
    expect(people[0]!.querySelector('[data-testid="book-disabled"]')).toBeNull();
  });

  it('with the switch off nothing changes: no Unpaid chip, no disabled button', async () => {
    mockApi({
      'GET /matches/today': {
        ...emptyToday, summary: { jobs: 1, people: 1, paid: 0, notPaid: 1, bookable: 0, jobsWithNobody: 0 }, total: 1,
        rows: [{ ...vacancy, people: [{ ...person('s2', 'JS-00011', 'Mahesh', null, false), paid: false, readiness: { key: 'pay_and_id_left', label: 'Pay left', next: 'Send payment link' } }], total: 1, bookableCount: 0, notPaidCount: 1, moreCount: 0 }],
      },
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    const [mahesh] = await screen.findAllByTestId('today-person');
    expect(mahesh).toHaveTextContent('Not paid yet');
    expect(screen.queryByTestId('unpaid-chip')).toBeNull();
    expect(screen.queryByTestId('book-disabled')).toBeNull();
  });

  it('the Book box shows the reason and cannot send the offer for an unpaid job seeker', async () => {
    mockApi({
      'GET /matches/book-options/v1/JS-00011': {
        vacancy: { id: 'v1', code: 'VC-00007', trade: 'Cook', roleTitle: null, area: 'JP Nagar', business: { name: 'Art of brass', code: 'BZ-00008' } },
        jobSeeker: { id: 's2', code: 'JS-00011', firstName: 'Mahesh' }, interviewType: 'scheduled',
        slots: [{ id: 'slot1', startsAt: '2099-01-05T05:00:00Z', endsAt: '2099-01-05T06:00:00Z', placesLeft: 2 }],
        walkIn: { start: '10:30', end: '18:00' }, firstInterviewAtOffice: false, warning: null, canPickAgent: false, payGate: unpaid,
      },
    });
    signInAs('call_agent');
    renderScreen(<BookInterviewBox vacancyId="v1" jobSeekerId="JS-00011" onClose={() => undefined} />, { portal: 'call-agent', path: '/call-agent/matches' });
    expect(await screen.findByTestId('book-unpaid')).toHaveTextContent(REASON);
    expect(screen.getByRole('button', { name: 'Send the offer' })).toBeDisabled();
  });
});
