import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import TeamLeadHome from '../T-Home';
import TeamLeadRequests from '../T-Requests';
import RequestDetailScreen from '../T-Req-Sneha';
import TeamLeadFlags from '../T-Flags';
import TeamLeadQuality from '../T-Quality';
import TeamLeadAttendance from '../T-Attendance';
import TeamLeadVerify from '../T-Verify';
import TeamLeadDecided from '../T-Decided';
import TeamLeadAgents from '../T-Agents';
import TeamLeadWork from '../T-Work';
import TeamLeadNotifications from '../T-Notifications';
import type { RequestView } from './api';

const NOW = new Date('2026-11-11T06:30:00Z');
const QUALITY_KEYS: Array<[string, string, number, boolean]> = [['A1', 'A', 4, true], ['A2', 'A', 3, false], ['A3', 'A', 3, true], ['B1', 'B', 5, true], ['B2', 'B', 8, true], ['B3', 'B', 7, true], ['C1', 'C', 10, false], ['C2', 'C', 8, true], ['C3', 'C', 7, true], ['D1', 'D', 7, true], ['D2', 'D', 8, true], ['D3', 'D', 5, true], ['E1', 'E', 8, true], ['E2', 'E', 4, true], ['E3', 'E', 6, false], ['E4', 'E', 7, true]];
const QUALITY_FORM = {
  version: 2,
  passMark: 80,
  weeklyTarget: 3,
  groups: [{ key: 'A', label: 'Opening', points: 10 }, { key: 'B', label: 'Understanding the person', points: 20 }, { key: 'C', label: 'Correct information', points: 25 }, { key: 'D', label: 'Manner', points: 20 }, { key: 'E', label: 'Close and record', points: 25 }],
  questions: QUALITY_KEYS.map(([key, group, points, partlyAllowed]) => ({ key, group, points, partlyAllowed, label: `Question ${key}`, help: '' })),
  criticalItems: [{ key: 'X1', label: 'No recording notice on an outgoing call', help: '' }, { key: 'X2', label: 'Promise beyond the terms', help: '' }],
  coachingActions: ['none', 'one_to_one'],
};
const ravi = { id: 'staff-tl', code: 'TL-0003', name: 'Ravi Shankar', role: 'team_lead' };
const priya = { id: 'mg-1', code: 'MGR-0002', name: 'Priya Sharma', role: 'manager' };
const sneha = { id: 'ca-3', code: 'CA-0009', name: 'Sneha K', role: 'call_agent' };
const suresh = { id: 'fa-2', code: 'FA-0012', name: 'Suresh B', role: 'field_agent' };
const team = { lead: ravi, teamName: 'Team South', manager: priya, members: [sneha, suresh] };
const common = {
  'GET /team-lead/team': team,
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /requests/waiting': [],
  'GET /team-lead/quality': { form: QUALITY_FORM, range: { from: '2026-11-09', to: '2026-11-11' }, summary: { auditsLeft: 0, auditsTarget: 0, auditsDone: 0, auditsByMe: 0, perAgentTarget: 3, agents: 0, calls: 0, in: 0, out: 0, audited: 0, teamScore: null, criticalFails: 0 }, agents: [], criticalFailList: [] },
  'GET /team-lead/registrations': { summary: { toCheck: 0, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 }, rows: [] },
  'GET /team-lead/visits': { date: '2026-11-11', summary: { visits: 0, toCheck: 0, signedUp: 0 }, rows: [] },
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [] },
};

function request(over: Partial<RequestView>): RequestView {
  return {
    ref: 'leave.l1',
    kind: 'leave',
    id: 'l1',
    title: 'Emergency leave',
    summary: 'Wed 11 Nov · 1 day',
    about: null,
    person: sneha,
    requestedBy: sneha,
    reason: 'fever',
    status: 'pending',
    where: 'with_team_lead',
    withTeamLead: true,
    withManager: false,
    withCeo: false,
    decider: 'team_lead',
    deciderStaff: ravi,
    routeReason: 'team_lead',
    routeReasonText: 'Sent to the Team Lead',
    whyWithYou: 'team_lead',
    whyWithYouText: 'Sent to the Team Lead',
    alert: null,
    createdAt: '2026-11-10T04:30:00Z',
    dueAt: null,
    forwarded: null,
    decided: null,
    overturned: null,
    canDecide: true,
    canForward: true,
    canOverturn: false,
    details: { leaveKind: 'emergency', fromDate: '2026-11-11', toDate: '2026-11-11', days: 1 },
    ...over,
  };
}

const pace = (target: number | null, done: number, projection: number, verdict: string | null, onTrack: boolean | null) => ({
  target,
  done,
  stillToDo: target === null ? null : target - done,
  needPerDay: target === null ? null : 0.9,
  doingPerDay: 0.8,
  daysLeft: 21,
  projection,
  verdict,
  onTrack,
});

describe('Team Lead home (T-Home)', () => {
  it("shows the team's month, the live board, today's counts, what is waiting and N2", async () => {
    mockApi({
      ...common,
      'GET /team-lead/targets': {
        year: 2026,
        month: 11,
        dayOfMonth: 9,
        daysInMonth: 30,
        daysLeft: 21,
        team: [
          { key: 'placed', label: 'People placed in jobs', hint: 'Each one earns a placement fee', ...pace(25, 7, 23, 'Short by 2', false) },
          { key: 'paid', label: 'Paid the ₹499 registration fee', hint: 'Job seekers who paid on their own phone', ...pace(180, 58, 193, 'Yes · 13 extra', true) },
        ],
        agents: [{ staff: suresh, mainLabel: 'People placed', second: { label: 'Repeat businesses', done: 0, target: null }, ...pace(8, 2, 7, 'Short by 1', false) }],
      },
      'GET /attendance/live': { asOf: NOW.toISOString(), counts: {}, people: [{ staff: sneha, status: 'available', since: null, loginAt: '2026-11-11T04:00:00Z', lateMinutes: 0, productionSeconds: 3600, breakSeconds: 0, breakOverSeconds: 0, overBreak: false, idle: false }] },
      'GET /team-lead/today': { asOf: NOW.toISOString(), totals: { calls: 153, registered: 13, paid: 6, visits: 10, businesses: 3, interviews: 4 }, agents: [{ staff: sneha, calls: 44, registered: 3, paid: 1, visits: 0, businesses: 0, interviews: 0 }] },
      'GET /requests/waiting': [request({})],
      'GET /growth/days-to-first-interview': { total: 1, rows: [{ jobSeekerId: 'j1', code: 'JS-00190', firstName: 'Prakash', trade: 'Driver', daysSincePaid: 12, daysLeftOnGuarantee: 18, registeredBy: sneha }] },
      'GET /growth/shortage-tasks': [],
      'GET /team-lead/work': { summary: { stuck: 0, followUpsOverdue: 0, interviewsToday: 0, resultsOverdue: 0 }, stuck: [] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    expect(await screen.findByText("At today's speed the team reaches 1 of 2 targets")).toBeInTheDocument();
    // Command Center colours: the headline is a gradient hero card.
    expect(screen.getByText("At today's speed the team reaches 1 of 2 targets").closest('.panel')).toHaveClass('lb-hero-panel');
    expect(screen.getByText(/Furthest behind: Suresh B/)).toBeInTheDocument();
    expect(screen.getByText('153')).toBeInTheDocument();
    expect(await screen.findByText('44 calls · 3 registered · 1 paid')).toBeInTheDocument();
    expect(screen.getByText('Short by 2')).toBeInTheDocument();
    expect(screen.getByText('Emergency leave')).toBeInTheDocument();
    expect(await screen.findByText('JS-00190 · Prakash')).toBeInTheDocument();
    expect(screen.getByText(/1 job seekers with no interview booked 10\+ days into their 30 days/)).toBeInTheDocument();
  });

  it("18 Dec 2026: today's tiles open their lists; the no-interview list opens each job seeker and shows past the first 10", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ jobSeekerId: `j${i}`, code: `JS-${String(200 + i).padStart(5, '0')}`, firstName: `Name${i}`, trade: 'Driver', daysSincePaid: 12, daysLeftOnGuarantee: 18, registeredBy: sneha }));
    mockApi({
      ...homeRoutes,
      'GET /team-lead/today': { asOf: NOW.toISOString(), totals: { calls: 153, registered: 13, paid: 6, visits: 10, businesses: 3, interviews: 4 }, agents: [] },
      'GET /growth/days-to-first-interview': { total: 12, rows },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    expect(await screen.findByRole('link', { name: /Calls today/ })).toHaveAttribute('href', '/team-lead/reports');
    expect(screen.getByRole('link', { name: /Shop visits today/ })).toHaveAttribute('href', '/team-lead/visits');
    expect(screen.getByRole('link', { name: /Interviews today/ })).toHaveAttribute('href', '/team-lead/interviews');
    expect(await screen.findByRole('link', { name: 'JS-00200 · Name0' })).toHaveAttribute('href', '/team-lead/job-seekers/j0');
    expect(screen.getByRole('columnheader', { name: 'Days into the 30' })).toBeInTheDocument();
    expect(screen.queryByText('JS-00211 · Name11')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getByText('JS-00211 · Name11')).toBeInTheDocument();
  });

  const homeRoutes = {
    ...common,
    'GET /team-lead/targets': { year: 2026, month: 11, dayOfMonth: 9, daysInMonth: 30, daysLeft: 21, team: [], agents: [] },
    'GET /attendance/live': { asOf: NOW.toISOString(), counts: {}, people: [] },
    'GET /team-lead/today': { totals: {}, agents: [] },
    'GET /growth/days-to-first-interview': { total: 0, rows: [] },
    'GET /growth/shortage-tasks': [],
    'GET /team-lead/work': { summary: { stuck: 0, followUpsOverdue: 0, interviewsToday: 0, resultsOverdue: 0 }, stuck: [] },
  };

  it('12 Dec (T-1): "Needs your attention" and "Waiting for you" sit right under "Right now"', async () => {
    mockApi(homeRoutes);
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    const titles = (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent ?? '');
    const at = (text: string) => titles.findIndex((t) => t.includes(text));
    expect(at('Right now')).toBeGreaterThan(-1);
    expect(at('Needs your attention')).toBe(at('Right now') + 1);
    expect(at('Waiting for you')).toBe(at('Right now') + 2);
    expect(at('Team targets')).toBeGreaterThan(at('Waiting for you'));
  });

  it('12 Dec (T-2): shows login codes, registrations and visit proof waiting, each opening its screen', async () => {
    const api = mockApi({
      ...homeRoutes,
      'GET /login-codes/pending': [{ id: 'l1' }, { id: 'l2' }],
      'GET /password-resets/pending': [{ id: 'p1' }],
      'GET /team-lead/registrations': { summary: { toCheck: 1, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 }, rows: [] },
      'GET /team-lead/visits': { date: '2026-11-11', summary: { visits: 4, toCheck: 2, toCheckAllDays: 5, signedUp: 0 }, rows: [] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    expect(await screen.findByText('3 people are waiting for a login code or password reset')).toBeInTheDocument();
    expect(screen.getByText('1 registration to check')).toBeInTheDocument();
    expect(screen.getByText('5 shop visits to check for proof')).toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'Needs your attention' }).closest('section') as HTMLElement;
    expect(within(card).getByRole('link', { name: 'Login codes' })).toHaveAttribute('href', '/team-lead/login-codes');
    expect(within(card).getByRole('link', { name: 'Check registrations' })).toHaveAttribute('href', '/team-lead/verify');
    expect(within(card).getByRole('link', { name: 'Visit proof' })).toHaveAttribute('href', '/team-lead/visits');
    // The menu badges and the home share one request each.
    expect(api.calls('GET /login-codes/pending')).toHaveLength(1);
    expect(api.calls('GET /team-lead/registrations')).toHaveLength(1);
    // Visits: the page's own request plus the menu badge's, as before; the new row adds none.
    expect(api.calls('GET /team-lead/visits')).toHaveLength(2);
  });

  it('12 Dec (T-2): hides each row when its count is 0 or its request fails', async () => {
    mockApi({
      ...homeRoutes,
      'GET /login-codes/pending': apiError(500, 'Internal server error'),
      'GET /team-lead/registrations': { summary: { toCheck: 0, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 }, rows: [] },
      'GET /team-lead/visits': apiError(500, 'Internal server error'),
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.queryByText(/waiting for a login code/)).not.toBeInTheDocument();
    expect(screen.queryByText(/registrations? to check|visits? to check for proof/)).not.toBeInTheDocument();
  });

  it('shows an error with retry when the targets fail', async () => {
    const api = mockApi({ ...common, 'GET /team-lead/targets': apiError(500, 'Internal server error'), 'GET /attendance/live': { people: [] }, 'GET /team-lead/today': { totals: {}, agents: [] }, 'GET /growth/days-to-first-interview': { total: 0, rows: [] }, 'GET /growth/shortage-tasks': [], 'GET /team-lead/work': { summary: { stuck: 0, resultsOverdue: 0 }, stuck: [] } });
    signInAs('team_lead');
    renderScreen(<TeamLeadHome />, { portal: 'team-lead', path: '/team-lead', now: NOW });
    const retry = (await screen.findAllByRole('button', { name: /try again/i }))[0];
    await userEvent.click(retry);
    await waitFor(() => expect(api.calls('GET /team-lead/targets').length).toBeGreaterThan(1));
  });
});

describe('Requests (T-Requests)', () => {
  it('approves, rejects with a reason and sends to the Manager with a note', async () => {
    const api = mockApi({
      ...common,
      'GET /requests/open': [
        request({}),
        request({ ref: 'hit_removal.h1', kind: 'hit_removal', id: 'h1', title: 'Remove a hit', summary: '"no pickup" — at an interview', about: { type: 'job_seeker', id: 'j', code: 'JS-00205', name: 'Manjula' }, canForward: false, alert: '1st hit on them', details: { hitRecordedBy: 'Sneha K' } }),
        request({ ref: 'leave.l3', id: 'l3', person: ravi, title: 'Planned leave', canDecide: false, withTeamLead: false, withManager: true, where: 'with_manager', routeReasonText: "Team Lead's own request" }),
      ],
      'GET /requests/decided': [],
      'GET /requests/leave.l1': { ...request({}), history: [], followUps: null },
      'POST /requests/leave.l1/decide': ({ body }: { body: unknown }) => ({ ...request({}), status: (body as { decision: string }).decision }),
      'POST /requests/hit_removal.h1/decide': {},
      'POST /requests/leave.l1/forward': {},
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadRequests />, { portal: 'team-lead', path: '/team-lead/requests', now: NOW });
    expect(await screen.findByText('JS-00205 · Manjula')).toBeInTheDocument();
    expect(screen.getByText(/Team Lead's own request/)).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' })[0]);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.calls('POST /requests/leave.l1/decide')[0].body).toEqual({ decision: 'approved' }));

    await userEvent.click(screen.getAllByRole('button', { name: 'Reject' })[1]);
    const reject = await screen.findByRole('dialog');
    expect(within(reject).getByRole('button', { name: 'Reject' })).toBeDisabled();
    await userEvent.type(within(reject).getByRole('textbox'), 'The hit stands');
    await userEvent.click(within(reject).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.calls('POST /requests/hit_removal.h1/decide')[0].body).toEqual({ decision: 'rejected', reason: 'The hit stands' }));

    await userEvent.click(screen.getByRole('button', { name: 'Send to Manager' }));
    const fwd = await screen.findByRole('dialog');
    await userEvent.type(within(fwd).getByRole('textbox'), 'Busy week');
    await userEvent.click(within(fwd).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /requests/leave.l1/forward')[0].body).toEqual({ note: 'Busy week' }));
  });

  it('shows the empty state when nothing is waiting', async () => {
    mockApi({ ...common, 'GET /requests/open': [], 'GET /requests/decided': [] });
    signInAs('team_lead');
    renderScreen(<TeamLeadRequests />, { portal: 'team-lead', path: '/team-lead/requests', now: NOW });
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
  });
});

describe('One request (T-Req-Sneha) and Decided this week (T-Decided)', () => {
  it('needs a note to reject, and approves with the decide endpoint', async () => {
    const api = mockApi({
      ...common,
      'GET /requests/leave.l1': { ...request({ withManager: true }), history: [{ at: '2026-11-10T04:30:00Z', text: 'Sneha K asked: emergency leave' }] },
      'GET /attendance/leave/balance': { casual: { left: 3 }, emergency: { left: 2 } },
      'GET /team-lead/leave': { schedule: [] },
      'GET /team-lead/agents': { rows: [{ staff: { id: 'ca-3' }, attendance: { present: 7, workingDays: 7 }, lateLogins: { count: 1 } }] },
      'POST /requests/leave.l1/decide': {},
    });
    signInAs('team_lead');
    renderScreen(<RequestDetailScreen />, { portal: 'team-lead', path: '/team-lead/requests/leave.l1', route: '/team-lead/requests/:id', now: NOW });
    expect(await screen.findByText(/Priya \(Manager\) can now decide it too/)).toBeInTheDocument();
    expect(await screen.findByText('Planned 3 · emergency 2')).toBeInTheDocument();
    expect(await screen.findByText('7 of 7 days · 1 late login')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Approve leave' }));
    await waitFor(() => expect(api.calls('POST /requests/leave.l1/decide')[0].body).toEqual({ decision: 'approved' }));
  });

  it('hands her follow-ups on the leave day to the picked teammate when approving', async () => {
    const deepa = { id: 'ca-4', code: 'CA-0010', name: 'Deepa Nair' };
    const rahul = { id: 'ca-5', code: 'CA-0011', name: 'Rahul M' };
    const api = mockApi({
      ...common,
      'GET /requests/leave.l1': {
        ...request({}),
        history: [],
        followUps: { planned: 38, teammates: [deepa, rahul], handedOver: { count: 0, returned: 0, to: [] } },
      },
      'GET /attendance/leave/balance': { casual: { left: 3 }, emergency: { left: 2 } },
      'GET /team-lead/leave': { schedule: [] },
      'GET /team-lead/agents': { rows: [] },
      'POST /requests/leave.l1/decide': {},
      'GET /requests/decided': [],
    });
    signInAs('team_lead');
    renderScreen(<RequestDetailScreen />, { portal: 'team-lead', path: '/team-lead/requests/leave.l1', route: '/team-lead/requests/:id', now: NOW });
    expect(await screen.findByText('38 follow-ups')).toBeInTheDocument();
    expect(screen.getByText('Calls planned for Sneha that day')).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: /Their work that day goes to/ });
    expect(within(select).getByRole('option', { name: 'Share between Deepa and Rahul' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Keep for their return' })).toBeInTheDocument();
    await userEvent.selectOptions(select, 'ca-4');
    await userEvent.click(screen.getByRole('button', { name: 'Approve leave' }));
    await waitFor(() =>
      expect(api.calls('POST /requests/leave.l1/decide')[0].body).toEqual({ decision: 'approved', followUps: { mode: 'teammate', staffId: 'ca-4' } }),
    );
  });

  it('5 Dec (M-5): approves only some of the days, sending the dates shown even when a picker is untouched', async () => {
    const api = mockApi({
      ...common,
      'GET /requests/leave.l1': {
        ...request({ canApprovePart: true, summary: 'Mon 16 – Wed 18 Nov · 3 days', details: { leaveKind: 'casual', fromDate: '2026-11-16', toDate: '2026-11-18', days: 3 } }),
        history: [],
      },
      'GET /attendance/leave/balance': { casual: { left: 3 }, emergency: { left: 2 } },
      'GET /team-lead/leave': { schedule: [] },
      'GET /team-lead/agents': { rows: [] },
      'POST /requests/leave.l1/decide': {},
    });
    signInAs('team_lead');
    renderScreen(<RequestDetailScreen />, { portal: 'team-lead', path: '/team-lead/requests/leave.l1', route: '/team-lead/requests/:id', now: NOW });
    await userEvent.click(await screen.findByRole('checkbox', { name: /Approve only some of the days/ }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'To' }), '2026-11-17');
    await userEvent.type(screen.getByRole('textbox', { name: /Note to Sneha/ }), 'Two others are off on Wednesday');
    await userEvent.click(screen.getByRole('button', { name: 'Approve Mon 16 Nov – Tue 17 Nov' }));
    await waitFor(() =>
      expect(api.calls('POST /requests/leave.l1/decide')[0].body).toEqual({ decision: 'approved', reason: 'Two others are off on Wednesday', fromDate: '2026-11-16', toDate: '2026-11-17' }),
    );
  });

  it('5 Dec (S-5): the quick Approve on the Requests list offers the same hand-over choice', async () => {
    const deepa = { id: 'ca-4', code: 'CA-0010', name: 'Deepa Nair' };
    const api = mockApi({
      ...common,
      'GET /requests/open': [request({})],
      'GET /requests/decided': [],
      'GET /requests/leave.l1': { ...request({}), history: [], followUps: { planned: 4, teammates: [deepa], handedOver: { count: 0, returned: 0, to: [] }, openWork: { callTasks: 0, missedCalls: 2, people: 0, signups: 0 } } },
      'POST /requests/leave.l1/decide': {},
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadRequests />, { portal: 'team-lead', path: '/team-lead/requests', now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    const select = await within(dialog).findByRole('combobox', { name: /Their work that day goes to/ });
    expect(within(dialog).getByText(/4 follow-ups, 2 missed calls/)).toBeInTheDocument();
    expect((select as HTMLSelectElement).value).toBe('ca-4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.calls('POST /requests/leave.l1/decide')[0].body).toEqual({ decision: 'approved', followUps: { mode: 'teammate', staffId: 'ca-4' } }));
  });

  it('5 Dec (M-6): Decided asks for the picked range and works out the average answer time on it', async () => {
    const api = mockApi({
      ...common,
      'GET /requests/decided': [request({ status: 'approved', where: 'decided', canDecide: false, createdAt: '2026-11-10T05:00:00Z', decided: { at: '2026-11-10T09:00:00Z', by: ravi, role: 'team_lead', reason: 'Approved' } })],
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadDecided />, { portal: 'team-lead', path: '/team-lead/requests/decided', now: NOW });
    expect(await screen.findByText('4 h')).toBeInTheDocument();
    // Monday 9 Nov to today (Wed 11 Nov), then an earlier start.
    expect(api.calls('GET /requests/decided')[0].query.get('since')).toBe('2026-11-09');
    expect(api.calls('GET /requests/decided')[0].query.get('until')).toBe('2026-11-11');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(api.calls('GET /requests/decided').some((c) => c.query.get('since') === '2026-10-01')).toBe(true));
  });

  it('lists who decided what this week, "You" for the Team Lead', async () => {
    mockApi({
      ...common,
      'GET /requests/decided': [
        request({ status: 'approved', where: 'decided', canDecide: false, decided: { at: '2026-11-11T05:00:00Z', by: ravi, role: 'team_lead', reason: 'Approved' } }),
        request({ ref: 'target_change.t1', kind: 'target_change', id: 't1', title: 'Target change', summary: 'People placed 12 → 15', status: 'rejected', where: 'decided', canDecide: false, decided: { at: '2026-11-06T05:00:00Z', by: priya, role: 'manager', reason: 'Keep 12 this month' } }),
      ],
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadDecided />, { portal: 'team-lead', path: '/team-lead/requests/decided', now: NOW });
    expect((await screen.findAllByText('You')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Priya (Manager)').length).toBeGreaterThan(0);
    expect(screen.getByText('"Keep 12 this month"')).toBeInTheDocument();
  });

  it('opens a decided request when its row is clicked (B19, 5 Dec)', async () => {
    mockApi({
      ...common,
      'GET /requests/decided': [request({ status: 'approved', where: 'decided', canDecide: false, decided: { at: '2026-11-11T05:00:00Z', by: ravi, role: 'team_lead', reason: 'Approved' } })],
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadDecided />, { portal: 'team-lead', path: '/team-lead/requests/decided', now: NOW });
    await screen.findAllByText('You');
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('Emergency leave'))!;
    await userEvent.click(row);
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });
});

describe('Flags (T-Flags)', () => {
  it('resolves a team flag and sends one to the Manager; a bypass shows "Goes to the CEO"', async () => {
    const flag = (id: string, kind: string, ownerRole: string, extra = {}) => ({ id, code: id, kind, title: kind === 'visit_short' ? 'Very short shop visit' : 'Possible bypass', subjectType: 'x', raisedFor: suresh, details: {}, status: 'open', raisedAt: NOW.toISOString(), ownerRole, owner: null, ceoDecides: kind === 'bypass_suspected', escalated: null, canResolve: ownerRole === 'team_lead', canEscalate: ownerRole === 'team_lead', ...extra });
    const api = mockApi({ ...common, 'GET /requests/flags': [flag('f1', 'visit_short', 'team_lead'), flag('f2', 'bypass_suspected', 'ceo')], 'POST /requests/flags/f1/escalate': {} });
    signInAs('team_lead');
    renderScreen(<TeamLeadFlags />, { portal: 'team-lead', path: '/team-lead/flags', now: NOW });
    expect(await screen.findByText('Goes to the CEO')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send to Manager' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Second short visit');
    await userEvent.click(within(dialog).getByRole('button', { name: /Send to Priya/ }));
    await waitFor(() => expect(api.calls('POST /requests/flags/f1/escalate')[0].body).toEqual({ note: 'Second short visit' }));
  });
});

describe('Call quality (T-Quality)', () => {
  const row = (staff: typeof sneha, over: Record<string, unknown> = {}) => ({ staff, teamLead: null, calls: 12, in: 2, out: 10, notAnswered: 3, unanswered: 3, answered: 9, dead: 1, short: 2, medium: 4, long: 2, avgTalkSec: 150, audited: 1, auditsDone: 1, auditsTarget: 3, auditsLeft: 2, score: 84, criticalFails: 0, openFlags: 0, dialpad: null, ...over });
  const board = (agents: unknown[], criticalFailList: unknown[] = []) => ({ form: QUALITY_FORM, range: { from: '2026-11-09', to: '2026-11-11' }, summary: { auditsLeft: 4, auditsTarget: 6, auditsDone: 2, auditsByMe: 1, perAgentTarget: 3, agents: agents.length, calls: 12, in: 2, out: 10, audited: 1, teamScore: 84, criticalFails: 0 }, agents, criticalFailList });
  const callRow = { id: 'c1', code: 'CR-1', at: NOW.toISOString(), direction: 'outbound', with: 'JS-00251 · Shivakumar', phoneLast4: '6789', durationSec: 192, answered: true, outcome: 'interested', hasRecording: true, noRecordingReason: null, audit: null, audits: [], auditedByMe: false };
  const detail = (over: Record<string, unknown> = {}) => ({
    form: QUALITY_FORM,
    call: { id: 'c1', code: 'CR-1', agent: sneha, at: NOW.toISOString(), direction: 'outbound', purpose: null, callType: 'job_seeker', with: 'JS-00251 · Shivakumar', phoneLast4: '6789', durationSec: 192, outcome: 'interested', agentNote: 'Will pay today', hasRecording: true, noticePlayedByPhone: false, agentMustSayNotice: true },
    canAudit: true, cannotAuditReason: null, audit: null, audits: [], ...over,
  });

  it('shows one row per agent with the counts, then the call list of an agent', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/quality': board([row(sneha), row(suresh, { calls: 0, in: 0, out: 0, notAnswered: 0, avgTalkSec: null, audited: 0, auditsDone: 0, auditsLeft: 3, score: null, dialpad: { total: 4, made: 3, notMade: 1 } })]),
      'GET /team-lead/quality/agents/ca-3/calls': { staff: sneha, total: 2, page: 1, pageSize: 50, dialpad: null, rows: [callRow, { ...callRow, id: 'c2', code: 'CR-2', direction: 'inbound', hasRecording: false, noRecordingReason: 'Incoming calls are not recorded', outcome: null }] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadQuality />, { portal: 'team-lead', path: '/team-lead/quality', now: NOW });
    expect(await screen.findByText('Sneha K')).toBeInTheDocument();
    expect(screen.getByText('1/3')).toBeInTheDocument(); // audits this month against the monthly target
    expect(screen.getByText('2 of 6')).toBeInTheDocument();
    expect(screen.getByText(/Suresh B: 3 made, 1 not made/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open calls' })[0]);
    expect((await screen.findAllByText('••6789')).length).toBeGreaterThan(0);
    expect(screen.getByText('Incoming calls are not recorded')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Direction' }), 'outbound');
    await waitFor(() => expect(api.calls('GET /team-lead/quality/agents/ca-3/calls').some((c) => c.query.get('direction') === 'outbound')).toBe(true));
    // The length filter uses the new bands (dead under 10 s, short, medium, long); there is no random pick.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Length' }), 'dead');
    await waitFor(() => expect(api.calls('GET /team-lead/quality/agents/ca-3/calls').some((c) => c.query.get('len') === 'dead')).toBe(true));
    expect(screen.queryByText('Picked for you today')).not.toBeInTheDocument();
  });

  it('shows the Audited badge for every audit of a call (who, kind, date), and lets a second auditor add his own', async () => {
    const badge = (id: string, by: string, auditType: string, auditLabel: string, byMe: boolean, score: number) => ({ id, score, criticalFail: false, by, byRole: auditType, auditType, auditLabel, at: NOW.toISOString(), byMe, isRecheck: false });
    mockApi({
      ...common,
      'GET /team-lead/quality': board([row(sneha)]),
      'GET /team-lead/quality/agents/ca-3/calls': {
        staff: sneha, total: 1, page: 1, pageSize: 50, dialpad: null,
        rows: [{ ...callRow, audits: [badge('a1', 'Ravi', 'quality_auditor', 'Quality Auditor audit', false, 78), badge('a2', 'Priya', 'manager', 'Manager spot check', false, 90)], auditedByMe: false, audit: badge('a1', 'Ravi', 'quality_auditor', 'Quality Auditor audit', false, 78) }],
      },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadQuality />, { portal: 'team-lead', path: '/team-lead/quality', now: NOW });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open calls' }))[0]);
    expect(await screen.findByRole('button', { name: /Audited · Quality Auditor audit · .* · 78 \/ 100/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Audited · Manager spot check · .* · 90 \/ 100/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add my audit' })).toBeInTheDocument();
  });

  it('asks for the recording link only when play is pressed, and scores with the live total', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/quality': board([row(sneha)]),
      'GET /team-lead/quality/agents/ca-3/calls': { staff: sneha, total: 1, page: 1, pageSize: 50, dialpad: null, rows: [callRow] },
      'GET /team-lead/quality/calls/c1': detail(),
      'GET /calls/c1/recording': { url: 'https://example.invalid/rec.mp3', expiresInSeconds: 300 },
      'POST /team-lead/quality/calls/c1/audit': { score: 100, criticalFail: false },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadQuality />, { portal: 'team-lead', path: '/team-lead/quality', now: NOW });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open calls' }))[0]);
    await userEvent.click(await screen.findByRole('button', { name: 'Listen and audit' }));
    expect(await screen.findByText(/Audit this call · Sneha K/)).toBeInTheDocument();
    expect(screen.getByText(/The agent must say "This call is recorded" first/)).toBeInTheDocument();
    // Opening the panel logs no "listened": the link is not asked for yet.
    expect(api.calls('GET /calls/c1/recording')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: /Play the recording/ }));
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    // Save is blocked until every question is answered.
    expect(screen.getByRole('button', { name: 'Save audit' })).toBeDisabled();
    for (const q of QUALITY_FORM.questions) await userEvent.click(screen.getByRole('radio', { name: `${q.key} Yes` }));
    expect(screen.getByText('100 / 100 · Excellent')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'A1 Partly' }));
    expect(screen.getByText('98 / 100 · Excellent')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /X1 No recording notice/ }));
    expect(screen.getByText('FAIL (critical)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save audit' })).toBeDisabled(); // needs the comment and a note
    await userEvent.type(screen.getByRole('textbox', { name: 'What happened for X1' }), 'No notice');
    await userEvent.type(screen.getByRole('textbox', { name: /should do differently/ }), 'Say the notice first');
    await userEvent.click(screen.getByRole('button', { name: 'Save audit' }));
    await waitFor(() => expect(api.calls('POST /team-lead/quality/calls/c1/audit')).toHaveLength(1));
    const body = api.calls('POST /team-lead/quality/calls/c1/audit')[0].body as { answers: Record<string, string>; criticalFails: string[]; criticalNotes: Record<string, string> };
    expect(body.answers.A1).toBe('partly');
    expect(body.criticalFails).toEqual(['X1']);
    expect(body.criticalNotes).toEqual({ X1: 'No notice' });
  }, 40_000);
});

describe('Attendance (T-Attendance)', () => {
  it('changes a day with a reason through the requests backend', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/attendance': { date: '2026-11-11', isToday: false, summary: { atWork: 1, people: 1, late: 0, overBreak: 0, secondsLost: 0 }, rows: [{ staff: sneha, dayId: 'd1', dayType: 'half', loginAt: '2026-11-10T04:00:00Z', lateMinutes: 0, productionSeconds: 15000, breakSeconds: 1800, overBreak: false, status: null, changesThisMonth: 0 }] },
      'POST /requests': { status: 'approved' },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadAttendance />, { portal: 'team-lead', path: '/team-lead/attendance', now: NOW });
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: "Change Sneha K's day" }), 'full');
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'System down');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /requests')[0].body).toEqual({ kind: 'day_change', dayId: 'd1', dayType: 'full', reason: 'System down' }));
  });
});

describe('Check registrations (T-Verify) and Agents (T-Agents)', () => {
  it('flags a registration as fake with what looks wrong', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/registrations': { summary: { toCheck: 1, possibleDuplicates: 1, checkedThisMonth: 38, fakesThisMonth: 2 }, rows: [{ jobSeeker: { id: 'r2', code: 'JS-00243', name: 'Venkatesh' }, trade: 'Security guard', registeredBy: sneha, paid: true, hasSelfie: false, idCheck: null, duplicates: ['JS-00118'], signals: ['Possible duplicate'], verdict: 'Possible duplicate' }] },
      'POST /team-lead/registrations/r2/check': { verdict: 'fake' },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('Yes · JS-00118')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fake · flag it' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Same face as JS-00118');
    await userEvent.click(within(dialog).getByRole('button', { name: /Flag JS-00243 as fake/ }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/r2/check')[0].body).toEqual({ verdict: 'fake', note: 'Same face as JS-00118' }));
  });

  it('1 Dec: warns when the ID has the same type and last 4 characters as someone else', async () => {
    mockApi({
      ...common,
      'GET /team-lead/registrations': { summary: { toCheck: 1, possibleDuplicates: 1, checkedThisMonth: 0, fakesThisMonth: 0 }, rows: [{ jobSeeker: { id: 'r5', code: 'JS-00012', name: 'Manoj Kumar' }, trade: 'Electrician', registeredBy: sneha, paid: true, hasSelfie: false, idCheck: null, duplicates: [], sameIdAs: ['JS-00008'], sameIdOutside: 1, signals: ['Same ID as another person'], verdict: 'Same ID as another person' }] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('Same ID (type and last 4) as')).toBeInTheDocument();
    expect(screen.getByText('JS-00008 · compare the cards · 1 person outside your team · ask your Manager')).toBeInTheDocument();
    expect(screen.getAllByText('Same ID as another person').length).toBeGreaterThan(0);
  });

  it('shows the live selfie next to the Aadhaar QR photo, the UIDAI badge and the phone flag; approving completes the check', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/registrations': {
        summary: { toCheck: 1, possibleDuplicates: 0, checkedThisMonth: 3, fakesThisMonth: 0 },
        rows: [{
          jobSeeker: { id: 'r3', code: 'JS-00252', name: 'Lokesh R' }, trade: 'Driver', registeredBy: sneha, paid: true, hasSelfie: true,
          idCheck: { method: 'aadhaar_qr', status: 'verified', nameMatches: true, isAdult: true, verifiedByUidai: true, maskedReference: 'XXXX-XXXX-4321', phoneLinked: 'not_linked', qrPhotoKept: true },
          duplicates: [], signals: ['Phone not linked to the Aadhaar'], verdict: 'Phone not linked to the Aadhaar',
        }],
      },
      'GET /identity/job-seekers/r3/aadhaar-check': { check: null, qrPhotoUrl: 'https://signed/qr.jpg', selfieUrl: 'https://signed/selfie.jpg' },
      'POST /team-lead/registrations/r3/check': { verdict: 'ok', qrPhotoDeleted: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('Aadhaar verified by UIDAI')).toBeInTheDocument();
    expect(screen.getByText('XXXX-XXXX-4321')).toBeInTheDocument();
    expect(screen.getByText('No · flag')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show photos' }));
    expect(await screen.findByRole('img', { name: 'Photo from the Aadhaar QR of Lokesh R' })).toHaveAttribute('src', 'https://signed/qr.jpg');
    expect(screen.getByRole('img', { name: 'Selfie of Lokesh R' })).toHaveAttribute('src', 'https://signed/selfie.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/deletes the photo from the Aadhaar QR/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /looks right/i }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/r3/check')[0].body).toEqual({ verdict: 'ok' }));
  });

  // 3 Dec 2026 (Agastya): a genuine Aadhaar whose name differs waits for the Team Lead to approve or reject.
  it('Aadhaar genuine but the name differs: shows it to decide; approve after the photos; reject asks why', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/registrations': {
        summary: { toCheck: 1, idCardsToCheck: 1, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 },
        rows: [
          {
            subjectType: 'job_seeker', person: { id: 'r5', code: 'JS-00014', name: 'TEST Hire Agastya' }, jobSeeker: { id: 'r5', code: 'JS-00014', name: 'TEST Hire Agastya' },
            trade: 'Housekeeping', registeredBy: sneha, paid: true, hasSelfie: true,
            idCheck: { method: 'aadhaar_qr', status: 'pending', nameMatches: false, isAdult: true, verifiedByUidai: true, waitingForTeamLead: true, nameReview: true, maskedReference: 'XXXX-XXXX-3594', idNumberLast4: null, phoneLinked: 'not_linked', idPhotoKept: true, qrPhotoKept: true },
            duplicates: [], signals: ['Aadhaar genuine, name differs: compare and decide'], verdict: 'Aadhaar genuine, name differs: compare and decide',
          },
        ],
      },
      'GET /identity/job-seekers/r5/aadhaar-check': { check: null, idPhotoUrl: 'https://signed/qr.jpg', qrPhotoUrl: 'https://signed/qr.jpg', selfieUrl: 'https://signed/selfie.jpg' },
      'POST /team-lead/registrations/r5/check': { verdict: 'ok', otherIdDecided: 'verified', idPhotoDeleted: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('JS-00014 · TEST Hire Agastya')).toBeInTheDocument();
    expect(screen.getByText('Aadhaar partly verified · waiting for you')).toBeInTheDocument();
    expect(screen.getByText('No · you decide')).toBeInTheDocument();
    expect(screen.getByText(/Open the photos first: "Looks right" needs you to have compared the QR photo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not him · reject' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show photos' }));
    expect(await screen.findByRole('img', { name: 'Photo from the Aadhaar QR of TEST Hire Agastya' })).toHaveAttribute('src', 'https://signed/qr.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Approves his Aadhaar/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /looks right/i }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/r5/check')[0].body).toEqual({ verdict: 'ok' }));
  });

  // 4 Dec 2026 (design §4 and §5): "Aadhaar partly verified" side by side, and the decision rules.
  describe('Aadhaar partly verified (4 Dec 2026)', () => {
    const comparison = (over: Record<string, unknown> = {}) => ({
      name: { registered: 'Asha K', aadhaar: 'Asha Kumari', kind: 'order_or_missing_words', hint: 'Words in a different order, or some missing' },
      dateOfBirth: { registered: '1999-04-02', aadhaar: '1999-04-02', result: 'same', parts: [], yearOnly: false, firstOfJanuary: false },
      gender: { registered: 'female', aadhaar: 'F', result: 'same' },
      area: { registered: 'Jayanagar', aadhaar: 'Jayanagar 4th Block', registeredPincode: '560041', aadhaarPincode: '560011', result: 'near' },
      mobile: { last4: '4410', linkedToAadhaar: 'linked' },
      summary: '2 of 4 details match · name has words in another order or missing',
      decisionClass: 'A',
      needsCall: false,
      dateOfBirthChanges: false,
      ...over,
    });
    const row = (cmp: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
      subjectType: 'job_seeker', person: { id: 'p1', code: 'JS-00501', name: 'Asha K' }, jobSeeker: { id: 'p1', code: 'JS-00501', name: 'Asha K' },
      trade: 'Cook', registeredBy: sneha, paid: true, hasSelfie: true,
      idCheck: { method: 'aadhaar_qr', status: 'pending', nameMatches: false, isAdult: true, verifiedByUidai: true, waitingForTeamLead: true, nameReview: true, maskedReference: 'XXXX-XXXX-1111', idNumberLast4: null, phoneLinked: 'linked', idPhotoKept: true, qrPhotoKept: true },
      approval: { canDecide: true, needsAnotherTeamLead: false, fromAnotherTeam: false, reason: null },
      comparison: cmp, needsTeamLead: true,
      duplicates: [], signals: ['Aadhaar partly verified: compare and decide'], verdict: 'Aadhaar partly verified: compare and decide',
      ...extra,
    });
    const board = (rows: unknown[], automatic = 0) => ({ summary: { toCheck: rows.length, automatic, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 }, rows });
    const photos = { 'GET /identity/job-seekers/p1/aadhaar-check': { check: null, idPhotoUrl: 'https://signed/qr.jpg', qrPhotoUrl: 'https://signed/qr.jpg', selfieUrl: 'https://signed/selfie.jpg' } };

    it('shows the registered details next to the Aadhaar with the match marks and the summary; approve needs the photos and the tick', async () => {
      const api = mockApi({ ...common, ...photos, 'GET /team-lead/registrations': board([row(comparison())]), 'POST /team-lead/registrations/p1/check': { verdict: 'ok', otherIdDecided: 'verified' } });
      signInAs('team_lead');
      renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
      const table = await screen.findByTestId('aadhaar-comparison');
      expect(within(table).getByTestId('aadhaar-summary')).toHaveTextContent('2 of 4 details match · name has words in another order or missing');
      expect(within(table).getByText('Given at registration (by CA-0009 · Sneha K)')).toBeInTheDocument();
      expect(within(table).getByText('On the Aadhaar (signed by UIDAI)')).toBeInTheDocument();
      expect(within(table).getByText('Asha Kumari')).toBeInTheDocument();
      expect(within(table).getByText('Order / missing words')).toBeInTheDocument();
      expect(within(table).getByText('Near')).toBeInTheDocument();
      expect(within(table).getByText('…4410')).toBeInTheDocument();
      expect(within(table).getByText('Linked to this Aadhaar: Yes')).toBeInTheDocument();
      // The old one-tap buttons are gone for this row.
      expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull();
      const approve = screen.getByTestId('approve-aadhaar');
      expect(approve).toHaveTextContent('Approve · use Aadhaar name');
      expect(approve).toBeDisabled();
      await userEvent.click(screen.getByRole('button', { name: 'Show photos' }));
      expect(await screen.findByRole('img', { name: 'Photo from the Aadhaar QR of Asha K' })).toHaveAttribute('src', 'https://signed/qr.jpg');
      expect(approve).toBeDisabled();
      expect(screen.queryByTestId('spoke-to-him')).toBeNull();
      await userEvent.click(screen.getByTestId('same-person'));
      expect(approve).toBeEnabled();
      await userEvent.click(approve);
      await waitFor(() => expect(api.calls('POST /team-lead/registrations/p1/check')[0].body).toEqual({ verdict: 'ok', samePerson: true }));
    });

    it('a different date of birth (C): also "I spoke to them" and a reason; the Aadhaar date replaces the typed one', async () => {
      const api = mockApi({
        ...common,
        ...photos,
        'GET /team-lead/registrations': board([row(comparison({ decisionClass: 'C', needsCall: true, dateOfBirthChanges: true, dateOfBirth: { registered: '1999-04-02', aadhaar: '1999-01-01', result: 'differs', parts: ['day', 'month'], yearOnly: false, firstOfJanuary: true }, summary: '1 of 4 details match · name has words in another order or missing · date of birth differs' }))]),
        'POST /team-lead/registrations/p1/check': { verdict: 'ok', otherIdDecided: 'verified' },
      });
      signInAs('team_lead');
      renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
      expect(await screen.findByText('✗ day, month differ')).toBeInTheDocument();
      expect(screen.getByText(/1 January is often used/)).toBeInTheDocument();
      expect(screen.getByText(/The date of birth differs: call them first/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Show photos' }));
      await screen.findByRole('img', { name: 'Selfie of Asha K' });
      const approve = screen.getByTestId('approve-aadhaar');
      expect(approve).toHaveTextContent('Approve · use Aadhaar name and date of birth');
      await userEvent.click(screen.getByTestId('same-person'));
      expect(approve).toBeDisabled();
      await userEvent.click(screen.getByTestId('spoke-to-him'));
      expect(approve).toBeDisabled();
      await userEvent.type(screen.getByRole('textbox', { name: /Reason/ }), 'Typing slip, he confirmed');
      expect(approve).toBeEnabled();
      await userEvent.click(approve);
      await waitFor(() => expect(api.calls('POST /team-lead/registrations/p1/check')[0].body).toEqual({ verdict: 'ok', samePerson: true, spokeToHim: true, note: 'Typing slip, he confirmed' }));
    });

    it('"Not the same person" asks mistake or on purpose and why; "Ask for another ID" keeps it waiting', async () => {
      const api = mockApi({
        ...common,
        ...photos,
        'GET /team-lead/registrations': board([row(comparison())]),
        'POST /team-lead/registrations/p1/check': { verdict: 'not_verified', otherIdDecided: 'failed', flagId: null },
      });
      signInAs('team_lead');
      renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
      await userEvent.click(await screen.findByRole('button', { name: 'Not the same person' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('option', { name: 'Mistake / not sure' })).toBeInTheDocument();
      expect(within(dialog).getByRole('option', { name: "Someone else's ID on purpose" })).toBeInTheDocument();
      await userEvent.selectOptions(within(dialog).getByRole('combobox'), 'on_purpose');
      await userEvent.type(within(dialog).getByRole('textbox'), 'Different face');
      await userEvent.click(within(dialog).getAllByRole('button', { name: 'Not the same person' }).at(-1)!);
      await waitFor(() => expect(api.calls('POST /team-lead/registrations/p1/check')[0].body).toEqual({ verdict: 'not_same', rejectKind: 'on_purpose', note: 'Different face' }));
      await userEvent.click(screen.getByRole('button', { name: 'Ask for another ID' }));
      const ask = await screen.findByRole('dialog');
      expect(within(ask).getByText(/The Aadhaar keeps waiting/)).toBeInTheDocument();
      await userEvent.click(within(ask).getAllByRole('button', { name: 'Ask for another ID' }).at(-1)!);
      await waitFor(() => expect(api.calls('POST /team-lead/registrations/p1/check')[1].body).toEqual({ verdict: 'another_id' }));
    });

    it('§6: only what needs him by default; automatic passes are folded into "Verified automatically · no action needed (N)"', async () => {
      const passed = {
        subjectType: 'job_seeker', person: { id: 'ok1', code: 'JS-00600', name: 'Ramya P' }, jobSeeker: { id: 'ok1', code: 'JS-00600', name: 'Ramya P' },
        trade: 'Cook', registeredBy: sneha, paid: true, hasSelfie: true,
        idCheck: { method: 'aadhaar_qr', status: 'verified', nameMatches: true, isAdult: true, verifiedByUidai: true, waitingForTeamLead: false, maskedReference: 'XXXX-XXXX-2222', phoneLinked: 'linked', qrPhotoKept: true },
        needsTeamLead: false, duplicates: [], signals: [], verdict: 'Looks normal',
      };
      mockApi({ ...common, 'GET /team-lead/registrations': board([row(comparison()), passed], 1) });
      signInAs('team_lead');
      renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
      expect(await screen.findByText('JS-00501 · Asha K')).toBeVisible();
      const folded = screen.getByTestId('verified-automatically');
      expect(folded).not.toHaveAttribute('open');
      expect(within(folded).getByText('Verified automatically · no action needed (1)')).toBeInTheDocument();
      expect(within(folded).getByText('JS-00600 · Ramya P')).toBeInTheDocument();
    });

    it('a row he may only look at gets no Aadhaar details (the server sends none) and no decision', async () => {
      mockApi({ ...common, 'GET /team-lead/registrations': board([row(null, { approval: { canDecide: false, needsAnotherTeamLead: true, fromAnotherTeam: false, reason: 'You registered this person, so another Team Lead checks the ID.' } })]) });
      signInAs('team_lead');
      renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
      expect(await screen.findByText('You registered this person, so another Team Lead checks the ID.')).toBeInTheDocument();
      expect(screen.queryByTestId('aadhaar-comparison')).toBeNull();
      expect(screen.queryByTestId('aadhaar-decision')).toBeNull();
    });
  });

  it('another ID (rev 154): the live card photo next to the selfie, the type and last 4; "Looks right" approves it; partner rows too', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/registrations': {
        summary: { toCheck: 2, idCardsToCheck: 2, possibleDuplicates: 0, checkedThisMonth: 3, fakesThisMonth: 0 },
        rows: [
          {
            subjectType: 'job_seeker', person: { id: 'r4', code: 'JS-00260', name: 'Manju K' }, jobSeeker: { id: 'r4', code: 'JS-00260', name: 'Manju K' },
            trade: 'Helper', registeredBy: sneha, paid: false, hasSelfie: true,
            idCheck: { method: 'pan', status: 'pending', nameMatches: null, isAdult: null, verifiedByUidai: false, waitingForTeamLead: true, maskedReference: null, idNumberLast4: '234F', phoneLinked: null, idPhotoKept: true, qrPhotoKept: true },
            duplicates: [], signals: ['ID card photo to check'], verdict: 'ID card photo to check',
          },
          {
            subjectType: 'referral', person: { id: 'rf9', code: 'RF-00031', name: 'Shanthi P' }, jobSeeker: null,
            trade: null, registeredBy: sneha, paid: false, hasSelfie: true,
            idCheck: { method: 'voter_id', status: 'pending', nameMatches: null, isAdult: null, verifiedByUidai: false, waitingForTeamLead: true, maskedReference: null, idNumberLast4: '4567', phoneLinked: null, idPhotoKept: true, qrPhotoKept: true },
            duplicates: [], signals: ['ID card photo to check'], verdict: 'ID card photo to check',
          },
        ],
      },
      'GET /identity/job-seekers/r4/aadhaar-check': { check: null, idPhotoUrl: 'https://signed/card.jpg', qrPhotoUrl: 'https://signed/card.jpg', selfieUrl: 'https://signed/selfie.jpg' },
      'POST /team-lead/registrations/r4/check': { verdict: 'ok', otherIdDecided: 'verified', idPhotoDeleted: true },
      'POST /team-lead/registrations/rf9/check': { verdict: 'fake', otherIdDecided: 'failed', idPhotoDeleted: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('JS-00260 · Manju K')).toBeInTheDocument();
    expect(screen.getAllByText('ID card to check')).toHaveLength(2);
    expect(screen.getByText('…234F')).toBeInTheDocument();
    expect(screen.getByText('PAN')).toBeInTheDocument();
    expect(screen.getByText(/Referral partner · Registered by/)).toBeInTheDocument();
    expect(screen.queryByText('Aadhaar verified by UIDAI')).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Show photos' })[0]!);
    expect(await screen.findByRole('img', { name: 'Photo of the PAN card of Manju K' })).toHaveAttribute('src', 'https://signed/card.jpg');
    // 22 Nov: after "Show photos" both pictures are there and open large (zoom) when clicked.
    expect(screen.getByRole('img', { name: 'Selfie of Manju K' })).toHaveAttribute('src', 'https://signed/selfie.jpg');
    await userEvent.click(screen.getByRole('button', { name: 'Open large: Photo of the PAN card of Manju K' }));
    const large = screen.getByTestId('photo-lightbox');
    expect(within(large).getByRole('img', { name: 'Photo of the PAN card of Manju K' })).toHaveAttribute('src', 'https://signed/card.jpg');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('photo-lightbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open large: Selfie of Manju K' }));
    await userEvent.click(within(screen.getByTestId('photo-lightbox')).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Looks right' })[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Approves the PAN .* deletes the photo of the card/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /looks right/i }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/r4/check')[0].body).toEqual({ verdict: 'ok' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Fake · flag it' })[1]!);
    const fake = await screen.findByRole('dialog');
    await userEvent.type(within(fake).getByRole('textbox'), 'Photo of a photocopy');
    await userEvent.click(within(fake).getByRole('button', { name: /Flag RF-00031 as fake/ }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/rf9/check')[0].body).toEqual({ verdict: 'fake', note: 'Photo of a photocopy', subjectType: 'referral' }));
  });

  it('rev 169: his own registration says another Team Lead checks it (no buttons); a row from another team of the city can be checked', async () => {
    const pendingPan = { method: 'pan', status: 'pending', nameMatches: null, isAdult: null, verifiedByUidai: false, waitingForTeamLead: true, maskedReference: null, idNumberLast4: '234F', phoneLinked: null, idPhotoKept: true, qrPhotoKept: true };
    const api = mockApi({
      ...common,
      'GET /team-lead/registrations': {
        summary: { toCheck: 2, idCardsToCheck: 1, needsAnotherTeamLead: 1, possibleDuplicates: 0, checkedThisMonth: 0, fakesThisMonth: 0 },
        rows: [
          {
            subjectType: 'job_seeker', person: { id: 'x1', code: 'JS-00301', name: 'Raju B' }, jobSeeker: { id: 'x1', code: 'JS-00301', name: 'Raju B' },
            trade: 'Helper', registeredBy: { id: 'tl-other', code: 'TL-009', name: 'Kiran', role: 'team_lead' }, paid: false, hasSelfie: true, idCheck: pendingPan,
            approval: { canDecide: true, needsAnotherTeamLead: true, fromAnotherTeam: true, reason: null },
            duplicates: [], signals: ['ID card photo to check'], verdict: 'ID card photo to check',
          },
          {
            subjectType: 'job_seeker', person: { id: 'x2', code: 'JS-00302', name: 'Lakshmi N' }, jobSeeker: { id: 'x2', code: 'JS-00302', name: 'Lakshmi N' },
            trade: 'Cook', registeredBy: null, paid: false, hasSelfie: true, idCheck: pendingPan,
            approval: { canDecide: false, needsAnotherTeamLead: true, fromAnotherTeam: false, reason: 'You registered this person, so another Team Lead checks the ID.' },
            duplicates: [], signals: ['ID card photo to check'], verdict: 'ID card photo to check',
          },
        ],
      },
      'POST /team-lead/registrations/x1/check': { verdict: 'ok', otherIdDecided: 'verified', idPhotoDeleted: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadVerify />, { portal: 'team-lead', path: '/team-lead/verify', now: NOW });
    expect(await screen.findByText('JS-00301 · Raju B')).toBeInTheDocument();
    expect(screen.getByText('Needs another Team Lead · you can check it')).toBeInTheDocument();
    expect(screen.getByText(/From another team in your city/)).toBeInTheDocument();
    expect(screen.getByText('Needs another Team Lead')).toBeInTheDocument();
    expect(screen.getByText('You registered this person, so another Team Lead checks the ID.')).toBeInTheDocument();
    // Buttons only on the row he may decide.
    expect(screen.getAllByRole('button', { name: 'Looks right' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Fake · flag it' })).toHaveLength(1);
    expect(screen.getByText(/Open the photos first/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /looks right/i }));
    await waitFor(() => expect(api.calls('POST /team-lead/registrations/x1/check')).toHaveLength(1));
    expect(api.calls('POST /team-lead/registrations/x2/check')).toHaveLength(0);
  });

  it('filters agents by role and shows "No rows match" when none fit', async () => {
    mockApi({
      ...common,
      'GET /team-lead/agents': { rows: [{ staff: sneha, main: { label: 'Paid the ₹499 fee', target: 45, done: 17, projection: 57, verdict: 'Yes · 12 extra', onTrack: true }, attendance: { present: 7, workingDays: 7 }, lateLogins: { count: 1, minutes: 4 }, leaveLeft: 5, callQuality: 85 }] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadAgents />, { portal: 'team-lead', path: '/team-lead/agents', now: NOW });
    expect(await screen.findByText('17 of 45')).toBeInTheDocument();
    expect(screen.getByText('85 / 100')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'field_agent');
    expect(await screen.findByText('No rows match these filters. Change a filter to see more.')).toBeInTheDocument();
  });
});

describe('Work list (T-Work), 22 Nov', () => {
  it("lists every stuck person, business and partner of the team with the agent each belongs to and the right buttons", async () => {
    const row = (over: Record<string, unknown>) => ({ owner: { name: 'Sneha K', code: 'CA-0009' }, ownerId: 'ca-3', state: 'not_started', reason: null, waitingForTeamLead: false, since: '2026-11-11T05:00:00Z', ...over });
    const api = mockApi({
      ...common,
      'GET /team-lead/work': { summary: { stuck: 1, followUpsOverdue: 0, interviewsToday: 0, resultsOverdue: 0 }, stuck: [], interviews: [], businesses: [], fieldAgents: [] },
      'GET /close-to-refund': { rows: [] },
      'GET /growth/days-to-first-interview': { total: 0, rows: [] },
      'GET /growth/shortage-tasks': [],
      'GET /profile-stuck/list': {
        rows: [
          row({ kind: 'job_seeker', id: 'j1', code: 'JS-00003', name: 'Anthony', step: 'id_check', state: 'in_progress', waitingForTeamLead: true, actions: [] }),
          row({ kind: 'job_seeker', id: 'j2', code: 'JS-00001', name: 'avinash', step: 'payment', actions: ['payment_link', 'someone_else_pays'] }),
          row({ kind: 'business', id: 'b5', code: 'BZ-00005', name: 'Zoom food court', step: 'agreement', actions: ['agreement_link'] }),
          row({ kind: 'referral', id: 'r4', code: 'RF-00044', name: 'Antony G', step: 'upi', actions: ['partner_terms_link'] }),
        ],
      },
      'POST /team-lead/remind': { ok: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadWork />, { portal: 'team-lead', path: '/team-lead/work', now: NOW });
    expect(await screen.findByText('Stuck registrations (4)')).toBeInTheDocument();
    const rows = screen.getAllByTestId('stuck-row');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("Waiting for the Team Lead's ID check · Agent: Sneha K");
    expect(within(rows[0]!).queryByRole('button', { name: /Send|Resend/ })).toBeNull();
    expect(within(rows[1]!).getByRole('button', { name: 'Send payment link' })).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('agreement not signed');
    expect(within(rows[3]!).getByRole('button', { name: 'Send partner link' })).toBeInTheDocument();
    await userEvent.click(within(rows[2]!).getByRole('button', { name: 'Remind the agent' }));
    await waitFor(() => expect(api.calls('POST /team-lead/remind')).toHaveLength(1));
    expect(api.calls('POST /team-lead/remind')[0]!.body).toMatchObject({ staffId: 'ca-3', text: expect.stringContaining('BZ-00005') });
  });
});

describe('Work list (T-Work): 18 Dec 2026', () => {
  it('opens each job seeker from the refund and no-interview lists; the days are counted into his 30 days', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/work': { summary: { stuck: 0, followUpsOverdue: 0, interviewsToday: 0, resultsOverdue: 0 }, stuck: [], interviews: [], businesses: [], fieldAgents: [] },
      'GET /close-to-refund': { rows: [{ kind: 'job_seeker', id: 'j7', code: 'JS-00007', name: 'Harish Kumar', trade: 'Cook', daysLeft: 4, agent: { id: 'ca-3', name: 'Sneha K' } }] },
      'GET /growth/days-to-first-interview': { total: 1, rows: [{ jobSeekerId: 'j8', code: 'JS-00008', firstName: 'Prakash', trade: 'Driver', daysSincePaid: 12, daysLeftOnGuarantee: 18, registeredBy: { id: 'ca-3', name: 'Sneha K' } }] },
      'GET /growth/shortage-tasks': [],
      'GET /profile-stuck/list': { rows: [] },
      'POST /team-lead/remind': { ok: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadWork />, { portal: 'team-lead', path: '/team-lead/work', now: NOW });
    expect(await screen.findByRole('link', { name: 'JS-00007 · Harish' })).toHaveAttribute('href', '/team-lead/job-seekers/j7');
    expect(await screen.findByRole('link', { name: 'JS-00008 · Prakash' })).toHaveAttribute('href', '/team-lead/job-seekers/j8');
    expect(screen.getByText('No interview 10+ days into the 30 days')).toBeInTheDocument();
    const n2Row = screen.getByRole('link', { name: 'JS-00008 · Prakash' }).closest('tr')!;
    await userEvent.click(within(n2Row).getByRole('button', { name: 'Remind the agent' }));
    await waitFor(() => expect(api.calls('POST /team-lead/remind')).toHaveLength(1));
    expect(api.calls('POST /team-lead/remind')[0]!.body).toMatchObject({ staffId: 'ca-3', jobSeekerId: 'j8', text: '10+ days into the 30 days, no interview booked yet — find a match today' });
  });
});

describe('Work list (T-Work): 5 Dec', () => {
  it('the stuck tile counts the same list as the card, and "Follow-ups overdue" opens the list behind it', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/work': {
        summary: { stuck: 9, followUpsOverdue: 2, interviewsToday: 0, resultsOverdue: 0 },
        stuck: [],
        interviews: [],
        businesses: [],
        fieldAgents: [],
        followUpsOverdueList: [
          { id: 'f1', code: 'FU-00001', kind: 'refund_check', dueAt: '2026-11-09T05:00:00Z', daysLate: 2, agent: sneha, subject: { type: 'job_seeker', id: 'j1', code: 'JS-00003', name: 'Anthony' } },
          { id: 'f2', code: 'FU-00002', kind: 'exit_call', dueAt: '2026-11-10T05:00:00Z', daysLate: 1, agent: sneha, subject: { type: 'business', id: 'b1', code: 'BZ-00005', name: 'Zoom food court' } },
        ],
      },
      'GET /close-to-refund': { rows: [] },
      'GET /growth/days-to-first-interview': { total: 0, rows: [] },
      'GET /growth/shortage-tasks': [],
      'GET /profile-stuck/list': { rows: [{ kind: 'business', id: 'b5', code: 'BZ-00005', name: 'Zoom food court', step: 'agreement', actions: [], owner: null, ownerId: null, state: 'not_started', reason: null, waitingForTeamLead: false, since: '2026-11-11T05:00:00Z' }] },
      'POST /team-lead/remind': { ok: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadWork />, { portal: 'team-lead', path: '/team-lead/work', now: NOW });
    expect(await screen.findByText('Stuck registrations (1)')).toBeInTheDocument();
    const stuckTile = screen.getByRole('button', { name: /Stuck registrations/ });
    expect(stuckTile).toHaveTextContent('1');
    await userEvent.click(screen.getByRole('button', { name: /Follow-ups overdue/ }));
    expect(await screen.findByRole('link', { name: 'JS-00003 · Anthony' })).toHaveAttribute('href', '/team-lead/job-seekers/j1');
    expect(screen.getByRole('link', { name: 'BZ-00005 · Zoom food court' })).toHaveAttribute('href', '/team-lead/businesses/b1');
    expect(screen.getAllByText('Refund-check call').length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: 'Remind the agent' })[0]!);
    await waitFor(() => expect(api.calls('POST /team-lead/remind')[0]!.body).toMatchObject({ staffId: 'ca-3', jobSeekerId: 'j1' }));
  });
});

describe('Work list (T-Work): change or cancel an interview, 4 Dec 2026', () => {
  it("today's interviews that can still change have Change time and Cancel; an overdue one has neither", async () => {
    const iv = (over: Record<string, unknown>) => ({ at: '2026-11-11T09:00:00Z', jobSeeker: { code: 'JS-00010', firstName: 'Ravi' }, trade: 'Cook', business: 'Metro Mart', fieldAgent: suresh, status: 'Booked', ...over });
    const api = mockApi({
      ...common,
      'GET /team-lead/work': {
        summary: { stuck: 0, followUpsOverdue: 0, interviewsToday: 1, resultsOverdue: 1 },
        stuck: [],
        interviews: [iv({ id: 'iv-today', canChange: true }), iv({ id: 'iv-late', status: 'Owner result overdue', canChange: false })],
        businesses: [],
        fieldAgents: [],
      },
      'GET /close-to-refund': { rows: [] },
      'GET /growth/days-to-first-interview': { total: 0, rows: [] },
      'GET /growth/shortage-tasks': [],
      'GET /profile-stuck/list': { rows: [] },
      'GET /interviews/iv-today/change-options': {
        interviewId: 'iv-today', code: 'INT-00010', canChange: true, blockedReason: null, rescheduleCount: 2, agentLimit: 2, needsSenior: false,
        types: ['walk_in', 'at_shop', 'laboura_office'], askedBy: ['business_owner', 'job_seeker', 'laboura'],
        cancelReasons: ['business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want'],
        walkInStart: '10:30', walkInEnd: '18:00', currentType: 'at_shop', slotStartsAt: '2026-11-11T09:00:00Z', needsNewTime: false,
      },
      'POST /interviews/iv-today/cancel': { status: 'cancelled', hit: false, callJobSeeker: true, callOwner: true },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadWork />, { portal: 'team-lead', path: '/team-lead/work', now: NOW });
    expect(await screen.findByTestId('iv-change-iv-today')).toBeInTheDocument();
    expect(screen.queryByTestId('iv-change-iv-late')).toBeNull();
    // A Team Lead is past the agents' 2-change limit: the form opens for him.
    await userEvent.click(screen.getByTestId('iv-change-iv-today'));
    expect(await screen.findByTestId('iv-change-date')).toBeInTheDocument();
    expect(screen.queryByTestId('iv-change-senior')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // Cancel "booked by mistake": no message goes to him, so the screen says who to call.
    await userEvent.click(screen.getByTestId('iv-cancel-iv-today'));
    await userEvent.click(await screen.findByTestId('iv-reason-booked_by_mistake'));
    expect(screen.getByText(/No message goes to the job seeker for this reason/)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('iv-cancel-save'));
    await waitFor(() => expect(api.calls('POST /interviews/iv-today/cancel')[0]!.body).toEqual({ reason: 'booked_by_mistake' }));
    expect(await screen.findByText(/Interview cancelled\. No hit\. No message went to the job seeker: call him and tell him\. Call the owner and tell him\./)).toBeInTheDocument();
  });
});

describe('Notifications (T-Notifications)', () => {
  it('types flag bells as "Flags", not "Visits" (B10, 5 Dec)', async () => {
    const note = (id: string, kind: string, title: string) => ({ id, kind, title, body: null, link: null, subjectType: 'x', subjectId: id, status: 'open', seen: true, createdAt: NOW.toISOString(), seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null });
    mockApi({
      ...common,
      'GET /notifications': { openCount: 2, unseenCount: 0, items: [note('n1', 'review_flag', 'Name check needed'), note('n2', 'signup_visit_request', 'Visit request from Sri Sai')] },
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadNotifications />, { portal: 'team-lead', path: '/team-lead/notifications', now: NOW });
    expect(await screen.findByText('Name check needed')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Visits');
    expect(screen.queryByText('Name check needed')).not.toBeInTheDocument();
    expect(screen.getByText('Visit request from Sri Sai')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Flags');
    expect(screen.getByText('Name check needed')).toBeInTheDocument();
  });
});
