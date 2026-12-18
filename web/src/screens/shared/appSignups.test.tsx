import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import TeamLeadAppSignups from '../team-lead/T-AppSignups';
import ManagerAppSignups from '../manager/MG-AppSignups';
import CeoAppSignups from '../ceo/C-AppSignups';
import TeamLeadVisits from '../team-lead/T-Visits';
import { AppSignupBadgeFor } from './AppSignupBadge';
import { stageFilterLabel, type SignupRow } from './appSignups';

const NOW = new Date('2026-12-02T05:30:00Z');
const funnel = {
  job_seeker: { A: 1, B: 2, C: 0, D: 0, E: 1, done: 0 },
  business: { A: 0, B: 1, C: 0, D: 0, E: 0, done: 0 },
  referral: { A: 0, B: 0, C: 0, D: 0, E: 0, done: 0 },
};
const counts = {
  now: NOW.toISOString(),
  started: 9,
  finished: 4,
  finishedWithoutHelpPercent: 75,
  medianMinutesToFinish: 95,
  openByStage: funnel,
  reachedStage: funnel,
  outcomes: {
    job_seeker: { open: 4, self: 3, assisted: 1, no_response: 0, gave_up: 0 },
    business: { open: 1, self: 0, assisted: 0, no_response: 0, gave_up: 0 },
    referral: { open: 0, self: 0, assisted: 0, no_response: 0, gave_up: 0 },
  },
  bySource: { store: 7, referral_link: 2 },
};

function row(over: Partial<SignupRow> = {}): SignupRow {
  return {
    id: 'su-1',
    kind: 'job_seeker',
    code: 'JS-01234',
    name: 'Ravi Kumar',
    maskedPhone: '******3210',
    area: 'Jayanagar',
    stage: 'D',
    stageReachedAt: '2026-12-01T09:30:00Z',
    step: 'payment_failed',
    missing: ['payment'],
    stuckReason: 'UPI failed 2 times',
    scriptHint: 'job_seeker.payment_failed',
    source: 'store',
    contactConsent: true,
    assignedTo: { id: 'ca-1', code: 'CA-0001', name: 'Sneha K' },
    assignmentReason: 'language',
    callTries: 1,
    remindersSent: 2,
    nextActionAt: null,
    openTask: { id: 't1', dueAt: '2026-12-02T04:00:00Z', overdue: true },
    outcome: 'open',
    startedAt: '2026-12-01T08:00:00Z',
    finishedAt: null,
    ...over,
  };
}

describe('Team Lead · App sign-ups', () => {
  it('lists the team’s sign-ups with stage, what is missing and overdue calls, and moves one to a teammate', async () => {
    signInAs('team_lead');
    const api = mockApi({
      'GET /signup-tracker/team-lead': {
        now: NOW.toISOString(),
        team: [
          { id: 'ca-1', code: 'CA-0001', name: 'Sneha K', spokenLanguages: ['Kannada'] },
          { id: 'ca-2', code: 'CA-0002', name: 'Imran P', spokenLanguages: ['Hindi'] },
        ],
        summary: { open: 1, overdue: 1, unassigned: 0, finished: 4, finishedWithoutHelpPercent: 75 },
        funnel,
        rows: [row()],
        unassigned: [],
        reengage: [row({ id: 'su-9', name: 'Old Lead', outcome: 'no_response', openTask: null, nextActionAt: '2027-01-01T03:30:00Z' })],
        seekerVisitRequests: [],
        areaTasks: [{ area: 'Jayanagar', count: 3, stages: { D: 3 } }],
      },
      'POST /signup-tracker/su-1/reassign': { id: 'su-1', assignedStaffId: 'ca-2' },
    });
    renderScreen(<TeamLeadAppSignups />, { now: NOW, portal: 'team-lead', path: '/team-lead/app-signups' });
    const table = await screen.findByRole('table', { name: "Your team's app sign-ups" });
    expect(await within(table).findByText('Ravi Kumar')).toBeInTheDocument();
    expect(within(table).getByText('Selfie done, payment pending')).toBeInTheDocument();
    expect(within(table).getByText(/Still to do: Payment/)).toBeInTheDocument();
    expect(within(table).getByText('UPI failed 2 times')).toBeInTheDocument();
    expect(within(table).getByText(/Call overdue since/)).toBeInTheDocument();
    expect(screen.getByText('Jayanagar', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('No answer after 3 tries')).toBeInTheDocument();

    await userEvent.selectOptions(within(table).getByRole('combobox', { name: 'Move Ravi Kumar to' }), 'ca-2');
    await userEvent.click(within(table).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.calls('POST /signup-tracker/su-1/reassign')).toHaveLength(1));
    expect(api.calls('POST /signup-tracker/su-1/reassign')[0].body).toEqual({ staffId: 'ca-2' });
  });
});

describe('Manager · App sign-ups', () => {
  it('shows counts and funnels only: no names, no phone numbers, no rupees', async () => {
    signInAs('manager');
    mockApi({ 'GET /signup-tracker/manager': counts });
    const { container } = renderScreen(<ManagerAppSignups />, { now: NOW, portal: 'manager', path: '/manager/app-signups' });
    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(screen.getByText('2 h')).toBeInTheDocument();
    const funnel = screen.getByRole('table', { name: 'Open sign-ups by stage' });
    // B14 (5 Dec): stages are named, not only "A B C D E".
    expect(within(funnel).getByRole('columnheader', { name: 'Stage A' })).toBeInTheDocument();
    expect(within(funnel).getAllByText('Phone verified').length).toBe(3);
    expect(within(funnel).getByText('Agreement signed')).toBeInTheDocument();
    expect(screen.getByText('App store')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/₹|\*{6}/);
  });
});

describe('CEO · App sign-ups', () => {
  it('shows funnels, areas, the list with filters and the timing rules in force', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /signup-tracker/ceo': {
        ...counts,
        byArea: [{ area: 'Jayanagar', started: 5, finished: 2 }],
        areaTasks: [],
        seekerVisitRequests: [],
        rows: [row()],
        settings: {
          firstReminderMinutes: 30,
          secondReminderMinutes: 240,
          businessCallMinutes: 240,
          paymentStopWorkingMinutes: 120,
          maxCallTries: 3,
          callTryDays: 3,
          reengageDays: 30,
          areaClusterMin: 3,
          workdayStart: '09:30',
          workdayEnd: '18:30',
          notYetInSettings: ['signupFirstReminderMinutes'],
        },
      },
    });
    renderScreen(<CeoAppSignups />, { now: NOW, portal: 'ceo', path: '/ceo/app-signups' });
    expect(await screen.findByRole('table', { name: 'All app sign-ups' })).toBeInTheDocument();
    expect(await screen.findByText(/30 minutes and 4 h after they stop/)).toBeInTheDocument();
    expect(screen.getByText(/3 calls over 3 working days/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'business');
    await waitFor(() => expect(api.calls('GET /signup-tracker/ceo').some((c) => c.query.get('kind') === 'business')).toBe(true));
  });

  it('13 Dec: the stage filter shows stage names, not "Stage A to E"', async () => {
    signInAs('ceo');
    mockApi({
      'GET /signup-tracker/ceo': { ...counts, byArea: [], areaTasks: [], seekerVisitRequests: [], rows: [], settings: undefined },
    });
    renderScreen(<CeoAppSignups />, { now: NOW, portal: 'ceo', path: '/ceo/app-signups' });
    const stage = await screen.findByRole('combobox', { name: 'Stage' });
    const options = within(stage).getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('Phone verified');
    expect(options).toContain('Paid, waiting for ID / Visit done, approval / UPI added');
    expect(options.some((o) => /^Stage [A-E]$/.test(o ?? ''))).toBe(false);
    // With a kind picked, the name is that kind's own.
    expect(stageFilterLabel('C', 'business')).toBe('Agreement signed');
    expect(stageFilterLabel('done', '')).toBe('Done');
  });
});

describe('"Registered in the app" label', () => {
  it('shows for a record self-registered in the app and nothing for others', async () => {
    signInAs('ceo');
    mockApi({ 'GET /signup-tracker/app-labels': { 'js-1': { registeredInApp: true, hasApp: true, pushOn: true } } });
    renderScreen(
      <div>
        <AppSignupBadgeFor type="job_seeker" id="js-1" />
        <span data-testid="other">
          <AppSignupBadgeFor type="job_seeker" id="js-2" />
        </span>
      </div>,
    );
    expect(await screen.findByText(/Registered in the app/)).toBeInTheDocument();
    expect(screen.getByTestId('other')).toBeEmptyDOMElement();
  });
});

describe('Team Lead · Visit proof: a business that signed up in the app', () => {
  it('confirms the suggested field agent through the sign-up route', async () => {
    signInAs('team_lead');
    const api = mockApi({
      'GET /team-lead/team': {
        lead: { id: 'tl-1', code: 'TL-1', name: 'Ravi Shankar', role: 'team_lead' },
        teamName: 'Team South',
        manager: null,
        members: [{ id: 'fa-1', code: 'FA-1', name: 'Suresh B', role: 'field_agent' }],
      },
      'GET /team-lead/visits': { date: '2026-12-02', summary: { visits: 0, toCheck: 0, signedUp: 0 }, rows: [] },
      'GET /businesses/visit-assignments': [
        { id: 'va-1', purpose: 'business_signup', createdAt: '2026-12-02T04:00:00Z', business: { id: 'b-1', code: 'BZ-00456', name: 'Sri Sai Bakery', locality: 'Jayanagar' }, suggestedStaff: { id: 'fa-1', name: 'Suresh B' } },
      ],
      'POST /signup-tracker/visit-requests/va-1/assign': { id: 'va-1', status: 'assigned' },
    });
    renderScreen(<TeamLeadVisits />, { now: NOW, portal: 'team-lead', path: '/team-lead/visits' });
    expect(await screen.findByText('Signed up in the app · verification visit')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assign' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(api.calls('POST /signup-tracker/visit-requests/va-1/assign')).toHaveLength(1));
    expect(api.calls('POST /signup-tracker/visit-requests/va-1/assign')[0].body).toEqual({ assignedStaffId: 'fa-1' });
  });
});
