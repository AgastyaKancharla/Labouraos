import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Matches from './LegacyMatches';
import { jobSeekerLinks, off } from '../../shared/PayLinks/testData';

const vacancy = {
  id: 'v1', code: 'VC-00007', trade: 'Salesman', roleTitle: null, business: { id: 'b1', code: 'BZ-00008', name: 'Art of brass' },
  area: 'JP Nagar', pincode: '560078', salaryMinPaise: 1000000, salaryMaxPaise: 1200000, salaryPeriod: 'monthly', shift: 'day', openings: 1,
  readiness: { key: 'ready', label: 'Ready', next: 'Show candidates' }, createdAt: '2026-12-19T08:00:00Z',
};
const emptyToday = { updatedAt: '2026-12-20T05:00:00Z', perJob: 3, summary: { jobs: 0, people: 0, paid: 0, notPaid: 0, bookable: 0, jobsWithNobody: 0 }, page: 1, pageSize: 50, total: 0, rows: [], noneFit: [] };
const seeker = (id: string, code: string, name: string, key: string, label: string, next: string) => ({
  id, code, firstName: name, age: 28, trade: 'Salesman', yearsExperience: 2, area: 'JP Nagar', pincode: '560078',
  minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly', paid: key === 'ready', idVerified: key === 'ready', readiness: { key, label, next }, createdAt: '2026-12-19T08:00:00Z',
});

const bookOptions = (over: Record<string, unknown> = {}) => ({
  vacancy: { id: 'v1', code: 'VC-00007', trade: 'Salesman', roleTitle: null, area: 'JP Nagar', business: { name: 'Art of brass', code: 'BZ-00008' } },
  jobSeeker: { id: 's1', code: 'JS-00010', firstName: 'Ravi' },
  interviewType: 'scheduled',
  slots: [{ id: 'slot1', startsAt: '2099-01-05T05:00:00Z', endsAt: '2099-01-05T06:00:00Z', placesLeft: 2 }],
  walkIn: { start: '10:30', end: '18:00' },
  firstInterviewAtOffice: false,
  warning: null,
  canPickAgent: true,
  ...over,
});

describe('Matches tab (owner, 19 Dec 2026)', () => {
  it('lists vacancies with how many fit; opening one shows who fits, why, what is missing, and books only ready + ready', async () => {
    mockApi({
      'GET /matches/today': emptyToday,
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 1, rows: [{ ...vacancy, fitCount: 2, readyCount: 1, bookableCount: 1 }] },
      'GET /matches/vacancies/v1/job-seekers': {
        vacancy,
        total: 2,
        people: [
          { ...seeker('s1', 'JS-00010', 'Ravi', 'ready', 'Ready', 'Book interview'), fit: { why: ['Same trade', 'Salary fits', '2 km'], missing: [], salaryNearMiss: false, distanceKm: 2 }, bookable: true },
          { ...seeker('s2', 'JS-00011', 'Mahesh', 'pay_and_id_left', 'Pay ₹499 + ID check left', 'Send payment link'), fit: { why: ['Same trade', 'Salary fits'], missing: ['location'], salaryNearMiss: false, distanceKm: null }, bookable: false },
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    expect(await screen.findByText('1 ready to book')).toBeInTheDocument();
    // The vacancy is a card: title, business, area + PIN, salary, shift, readiness, fit counts.
    const card = screen.getByTestId('match-card');
    expect(card).toHaveTextContent('Salesman');
    expect(card).toHaveTextContent('Art of brass');
    expect(card).toHaveTextContent('JP Nagar 560078');
    expect(card).toHaveTextContent('₹10,000');
    expect(card).toHaveTextContent('day shift');
    expect(card).toHaveTextContent('2 fit');
    fireEvent.click(screen.getByRole('button', { name: 'See people (2)' }));
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
    const [ravi, mahesh] = screen.getAllByTestId('match-person');
    expect(ravi).toHaveTextContent('Paid');
    expect(ravi).toHaveTextContent('ID ✓');
    expect(mahesh).toHaveTextContent('Not paid');
    expect(mahesh).toHaveTextContent('ID left');
    expect(screen.getByRole('link', { name: 'Book interview' })).toHaveAttribute('href', '/call-agent/interviews/book?person=JS-00010&vacancy=v1');
    expect(screen.getByRole('link', { name: 'Send payment link' })).toHaveAttribute('href', '/call-agent/people/JS-00011');
    expect(screen.getByText(/Missing: location/)).toBeInTheDocument();
    expect(screen.getByText('Pay ₹499 + ID check left')).toBeInTheDocument();
  });

  it('switches to the job seeker view', async () => {
    mockApi({
      'GET /matches/today': emptyToday,
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
      'GET /matches/job-seekers': { page: 1, pageSize: 50, total: 1, rows: [{ ...seeker('s1', 'JS-00010', 'Ravi', 'ready', 'Ready', 'Book interview'), fitCount: 3, readyCount: 1, bookableCount: 1 }] },
    });
    signInAs('ceo');
    renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
    fireEvent.click(await screen.findByRole('tab', { name: 'By job seeker' }));
    expect(await screen.findByRole('heading', { name: 'Ravi, 28' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See jobs (3)' })).toBeInTheDocument();
  });

  describe("Today's matches (owner, 20 Dec 2026)", () => {
    const fit = { why: ['Same trade', 'Salary fits', '2 km'], missing: [], salaryNearMiss: false, distanceKm: 2 };
    const today = {
      ...emptyToday,
      summary: { jobs: 1, people: 2, paid: 1, notPaid: 1, bookable: 1, jobsWithNobody: 1 },
      total: 1,
      rows: [{
        ...vacancy, people: [
          { ...seeker('s1', 'JS-00010', 'Ravi', 'ready', 'Ready', 'Book interview'), fit, paid: true, bookable: true },
          { ...seeker('s2', 'JS-00011', 'Mahesh', 'pay_and_id_left', 'Pay ₹499 + ID check left', 'Send payment link'), fit, paid: false, bookable: false },
        ], total: 2, bookableCount: 1, notPaidCount: 1, moreCount: 0,
      }],
      noneFit: [{ id: 'v9', code: 'VC-00009', trade: 'Cook', roleTitle: null, business: { id: 'b9', code: 'BZ-00009', name: 'Annapoorna' }, area: 'Mysuru' }],
    };

    it('a call agent sees every ready job with the people who fit, Paid / Not paid, Call, Book for the ready one and Send payment link for the unpaid one', async () => {
      const api = mockApi({
        'GET /matches/today': today,
        'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
        'POST /consent/links': { success: true, expiresAt: '2026-12-22T05:00:00Z', sentBy: 'whatsapp' },
        'GET /job-seekers/s2/pay-links': jobSeekerLinks({ consent: off }),
      });
      signInAs('call_agent');
      renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
      expect(await screen.findByTestId('today-summary')).toHaveTextContent('1 job · 2 people · 1 paid · 1 not paid');
      const people = screen.getAllByTestId('today-person');
      expect(people).toHaveLength(2);
      expect(people[0]).toHaveTextContent('Paid');
      expect(people[1]).toHaveTextContent('Not paid');
      expect(screen.getAllByRole('button', { name: '☎ Call' })).toHaveLength(2);
      expect(screen.getByRole('link', { name: 'Book interview' })).toHaveAttribute('href', '/call-agent/interviews/book?person=JS-00010&vacancy=v1');
      fireEvent.click(screen.getByRole('button', { name: 'Send payment link' }));
      fireEvent.click(await within(await screen.findByTestId('pay-link-first')).findByRole('button', { name: 'Send by SMS' }));
      await waitFor(() => expect(api.calls('POST /consent/links')[0]?.body).toEqual({ jobSeekerId: 's2', channel: 'sms', kind: 'first_payment', to: 'main' }));
      fireEvent.click(screen.getByRole('button', { name: /1 ready job has nobody who fits yet/ }));
      expect(screen.getByText(/Annapoorna/)).toBeInTheDocument();
    });

    it('the CEO sees the same list: no Call, a Book interview button for the ready person and Open for everyone (owner, 21 Dec 2026)', async () => {
      mockApi({ 'GET /matches/today': today, 'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] } });
      signInAs('ceo');
      renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
      expect(await screen.findAllByTestId('today-person')).toHaveLength(2);
      expect(screen.queryByRole('button', { name: '☎ Call' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Book interview' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Book interview' })).toHaveLength(1);
      expect(screen.getAllByRole('link', { name: 'Open' })).toHaveLength(2);
    });

    it('a call agent is sent to the booking screen, except at a shop that is not field-checked (warning and tick live in the box)', async () => {
      const unchecked = { ...today, rows: [{ ...today.rows[0], notFieldChecked: true }] };
      mockApi({
        'GET /matches/today': unchecked,
        'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] },
        'GET /matches/book-options/v1/JS-00010': bookOptions({ warning: { code: 'NOT_FIELD_CHECKED', message: 'Field visit not done' }, canPickAgent: false }),
      });
      signInAs('call_agent');
      renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
      expect(await screen.findAllByText('Not field-checked yet')).not.toHaveLength(0);
      expect(screen.queryByRole('link', { name: 'Book interview' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Book interview' }));
      expect(await screen.findByTestId('book-warning')).toHaveTextContent('Field visit not done');
    });
  });

  describe('Paid, needs action tab (owner, 21 Dec 2026)', () => {
    const needs = {
      summary: { businesses: 1, jobSeekers: 1 },
      businesses: [{ id: 'b5', code: 'BZ-00050', name: 'Paid Tiffins', area: 'BTM', needs: ['No vacancy yet'], nextStep: 'Add vacancy' }],
      jobSeekers: [{ id: 's5', code: 'JS-00050', firstName: 'Suresh', trade: 'Cook', area: null, needs: ['Location', 'Shift'], nextStep: 'Fill missing details' }],
    };
    const base = { 'GET /matches/today': emptyToday, 'GET /matches/vacancies': { page: 1, pageSize: 50, total: 0, rows: [] }, 'GET /matches/needs-action': needs };

    it('shows the count on the tab, what is missing, and where each row goes (agent: add vacancy; CEO: open the business)', async () => {
      mockApi(base);
      signInAs('call_agent');
      renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
      fireEvent.click(await screen.findByRole('tab', { name: 'Paid, needs action (2)' }));
      expect(await screen.findByTestId('needs-business')).toHaveTextContent('Paid Tiffins');
      expect(screen.getByTestId('needs-business')).toHaveTextContent('No vacancy yet');
      expect(screen.getByRole('link', { name: 'Add vacancy' })).toHaveAttribute('href', '/call-agent/vacancies/new?business=BZ-00050');
      expect(screen.getByTestId('needs-seeker')).toHaveTextContent('Missing: Location');
      expect(screen.getByTestId('needs-seeker')).toHaveTextContent('Missing: Shift');
      expect(screen.getByRole('link', { name: 'Fill missing details' })).toHaveAttribute('href', '/call-agent/people/JS-00050');
    });

    it('the CEO opens the business and job seeker records', async () => {
      mockApi(base);
      signInAs('ceo');
      renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
      fireEvent.click(await screen.findByRole('tab', { name: 'Paid, needs action (2)' }));
      expect(await screen.findByRole('link', { name: 'Open business' })).toHaveAttribute('href', '/ceo/businesses/BZ-00050');
      expect(screen.getByRole('link', { name: 'Fill missing details' })).toHaveAttribute('href', '/ceo/person/JS-00050');
    });

    it('says so when nothing is waiting', async () => {
      mockApi({ ...base, 'GET /matches/needs-action': { summary: { businesses: 0, jobSeekers: 0 }, businesses: [], jobSeekers: [] } });
      signInAs('ceo');
      renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
      fireEvent.click(await screen.findByRole('tab', { name: 'Paid, needs action' }));
      expect(await screen.findByText(/Nothing waiting/)).toBeInTheDocument();
    });
  });

  it('owner, 22 Dec 2026: related work and gaps come under their own heading with the question to ask, and are not bookable', async () => {
    const fit = (over: Record<string, unknown>) => ({ why: ['Same work', 'Salary fits'], missing: [], salaryNearMiss: false, distanceKm: 2, tier: 'same', ask: [], farAway: false, salaryGap: false, ...over });
    mockApi({
      'GET /matches/today': emptyToday,
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 2, rows: [{ ...vacancy, fitCount: 2, relatedCount: 1, readyCount: 0, bookableCount: 0 }, { ...vacancy, id: 'v2', code: 'VC-00009', fitCount: 0, relatedCount: 0, readyCount: 0, bookableCount: 0, nobody: ['Live too far 3', 'Want much more salary 1'] }] },
      'GET /matches/vacancies/v1/job-seekers': {
        vacancy, total: 2,
        people: [
          { ...seeker('s1', 'JS-00063', 'Hema', 'ready', 'Ready', 'Book interview'), group: 'related', bookable: false, fit: fit({ tier: 'related', why: ['Related work, ask first', 'Salary fits'], ask: ['Do you have experience caring for patients or elders?'] }) },
          { ...seeker('s2', 'JS-00088', 'Yash', 'ready', 'Ready', 'Book interview'), group: 'short', bookable: false, fit: fit({ salaryGap: true, ask: ['Salary gap ₹1,000'] }) },
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<Matches />, { portal: 'call-agent', path: '/call-agent/matches' });
    expect(await screen.findByText('1 related work, ask first')).toBeInTheDocument();
    expect(screen.getAllByTestId('match-card')[1]).toHaveTextContent('Nobody yet · Live too far 3 · Want much more salary 1');
    fireEvent.click(screen.getByRole('button', { name: 'See people (2)' }));
    expect(await screen.findByRole('region', { name: 'Related work: ask first' })).toHaveTextContent('Ask: Do you have experience caring for patients or elders?');
    expect(screen.getByRole('region', { name: 'Close but something is short' })).toHaveTextContent('Salary gap ₹1,000');
    expect(screen.getByRole('region', { name: 'Close but something is short' })).toHaveTextContent('Ask the business to raise the pay');
    expect(screen.queryByRole('button', { name: /Book/ })).toBeNull();
  });
});
